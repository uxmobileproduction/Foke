import { loadDb, saveDb, setSessionUserId, getSessionUserId, newId, LocalUser } from './localStore';

type Message = {
  id: string;
  session_id: string;
  sender_uid: string;
  type: 'text' | 'image' | 'audio';
  text?: string | null;
  media_path?: string | null;
  created_at: string;
  expires_at?: string | null;
};

type Foke = {
  id: string;
  sender_uid: string;
  receiver_uid?: string | null;
  receiver_phone_e164?: string | null;
  created_at: string;
  expires_at: string;
  status: 'pending' | 'accepted' | 'expired' | 'rejected' | 'cancelled';
};

const listeners = new Set<(user: LocalUser | null) => void>();
const messageListeners = new Map<string, Set<(message: Message) => void>>();

function emitAuth(user: LocalUser | null) {
  listeners.forEach((cb) => cb(user));
}

function emitMessage(sessionId: string, message: Message) {
  const set = messageListeners.get(sessionId);
  if (!set) return;
  set.forEach((cb) => cb(message));
}

function hashString(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function devPhoneFromEmail(email: string) {
  const num = hashString(email) % 100000000;
  return `+1999${num.toString().padStart(8, '0')}`;
}

async function findUserByEmail(email: string) {
  const db = await loadDb();
  return db.users.find((u) => u.email === email) ?? null;
}

async function findUserByPhone(phone: string) {
  const db = await loadDb();
  return db.users.find((u) => u.phone === phone) ?? null;
}

async function getCurrentUser() {
  const uid = await getSessionUserId();
  if (!uid) return null;
  const db = await loadDb();
  return db.users.find((u) => u.id === uid) ?? null;
}

export const localAuth = {
  async getSession() {
    const user = await getCurrentUser();
    return { user };
  },
  onAuthStateChange(cb: (user: LocalUser | null) => void) {
    listeners.add(cb);
    return { unsubscribe: () => listeners.delete(cb) };
  },
  async signUp(email: string, password: string) {
    const db = await loadDb();
    if (db.auth.find((a) => a.email === email)) {
      throw new Error('Email deja utilise');
    }
    const id = newId('user');
    const user: LocalUser = {
      id,
      email,
      phone: devPhoneFromEmail(email),
      display_name: email,
      created_at: new Date().toISOString(),
    };
    db.users.push(user);
    db.auth.push({ id, email, password });
    await saveDb(db);
    await setSessionUserId(id);
    emitAuth(user);
    return { user };
  },
  async signInWithPassword(email: string, password: string) {
    const db = await loadDb();
    const auth = db.auth.find((a) => a.email === email && a.password === password);
    if (!auth) throw new Error('Identifiants invalides');
    const user = db.users.find((u) => u.id === auth.id) ?? null;
    await setSessionUserId(auth.id);
    emitAuth(user);
    return { user };
  },
  async signOut() {
    await setSessionUserId(null);
    emitAuth(null);
  },
};

export const localData = {
  async getProfile(uid: string) {
    const db = await loadDb();
    return db.users.find((u) => u.id === uid) ?? null;
  },
  async updateProfile(uid: string, data: Partial<LocalUser>) {
    const db = await loadDb();
    const user = db.users.find((u) => u.id === uid);
    if (!user) return;
    Object.assign(user, data);
    await saveDb(db);
  },
  async getFoke(id: string) {
    const db = await loadDb();
    return db.fokes.find((f) => f.id === id) ?? null;
  },
  async sendFoke(receiverPhoneE164: string) {
    const sender = await getCurrentUser();
    if (!sender) throw new Error('Not authenticated');
    const db = await loadDb();
    const receiver = db.users.find((u) => u.phone === receiverPhoneE164 || u.email === receiverPhoneE164) ?? null;
    if (receiver && receiver.id === sender.id) throw new Error('Cannot foke yourself');

    const expiresAt = new Date(Date.now() + 15000).toISOString();
    const foke: Foke = {
      id: newId('foke'),
      sender_uid: sender.id,
      receiver_uid: receiver?.id ?? null,
      receiver_phone_e164: receiverPhoneE164,
      created_at: new Date().toISOString(),
      expires_at: expiresAt,
      status: 'pending',
    };
    db.fokes.push(foke);
    await saveDb(db);
    return { status: receiver ? 'sent' : 'invited', fokeId: foke.id };
  },
  async acceptFoke(fokeId: string) {
    const receiver = await getCurrentUser();
    if (!receiver) throw new Error('Not authenticated');
    const db = await loadDb();
    const foke = db.fokes.find((f) => f.id === fokeId);
    if (!foke) throw new Error('Foke not found');
    if (foke.receiver_uid !== receiver.id) throw new Error('Not authorized');
    if (foke.status !== 'pending') throw new Error('Foke not pending');
    if (new Date(foke.expires_at).getTime() < Date.now()) {
      foke.status = 'expired';
      await saveDb(db);
      throw new Error('Foke expired');
    }
    foke.status = 'accepted';
    const sessionId = newId('session');
    db.sessions.push({
      id: sessionId,
      foke_id: foke.id,
      participants: [foke.sender_uid, foke.receiver_uid],
      created_at: new Date().toISOString(),
      closed_by: {},
    });
    await saveDb(db);
    return { status: 'accepted', sessionId };
  },
  async closeSession(sessionId: string) {
    const user = await getCurrentUser();
    if (!user) throw new Error('Not authenticated');
    const db = await loadDb();
    const session = db.sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error('Session not found');
    if (!session.participants.includes(user.id)) throw new Error('Not authorized');
    session.closed_by = session.closed_by || {};
    session.closed_by[user.id] = true;
    session.ended_at = new Date().toISOString();
    db.messages.forEach((m) => {
      if (m.session_id === sessionId && !m.expires_at) {
        m.expires_at = new Date(Date.now() + 60000).toISOString();
      }
    });
    await saveDb(db);
    return { status: 'ok', ended: true };
  },
  async keepContact(sessionId: string, meUid: string, otherUid: string) {
    const db = await loadDb();
    const already = db.contact_consents.find((c) => c.session_id === sessionId && c.uid === meUid);
    if (!already) {
      db.contact_consents.push({ id: newId('consent'), session_id: sessionId, uid: meUid, created_at: new Date().toISOString() });
    }
    const other = db.contact_consents.find((c) => c.session_id === sessionId && c.uid === otherUid);
    let created = false;
    if (other) {
      const [a, b] = meUid < otherUid ? [meUid, otherUid] : [otherUid, meUid];
      const exists = db.contacts.find((c) => c.user_a === a && c.user_b === b);
      if (!exists) {
        db.contacts.push({ id: newId('contact'), user_a: a, user_b: b, created_at: new Date().toISOString() });
      }
      created = true;
    }
    await saveDb(db);
    return { created };
  },
  async blockUser(blocker_uid: string, blocked_uid: string) {
    const db = await loadDb();
    const exists = db.blocks.find((b) => b.blocker_uid === blocker_uid && b.blocked_uid === blocked_uid);
    if (!exists) {
      db.blocks.push({ blocker_uid, blocked_uid, created_at: new Date().toISOString() });
      await saveDb(db);
    }
  },
  async reportUser(reporter_uid: string, reported_uid: string, reason: string) {
    const db = await loadDb();
    db.reports.push({ id: newId('report'), reporter_uid, reported_uid, reason, created_at: new Date().toISOString() });
    await saveDb(db);
  },
  async getSession(sessionId: string) {
    const db = await loadDb();
    return db.sessions.find((s) => s.id === sessionId) ?? null;
  },
  async listMessages(sessionId: string) {
    const db = await loadDb();
    return db.messages.filter((m) => m.session_id === sessionId);
  },
  async insertMessage(message: Omit<Message, 'id' | 'created_at'>) {
    const db = await loadDb();
    const msg: Message = {
      id: newId('msg'),
      created_at: new Date().toISOString(),
      ...message,
    };
    db.messages.push(msg);
    await saveDb(db);
    emitMessage(message.session_id, msg);
    return msg;
  },
  subscribeMessages(sessionId: string, cb: (message: Message) => void) {
    const set = messageListeners.get(sessionId) ?? new Set();
    set.add(cb);
    messageListeners.set(sessionId, set);
    return () => {
      const current = messageListeners.get(sessionId);
      if (current) {
        current.delete(cb);
        if (current.size === 0) messageListeners.delete(sessionId);
      }
    };
  },
  async createSignedUrl(path: string) {
    return { signedUrl: path };
  },
  async uploadMedia(_sessionId: string, uri: string) {
    return uri;
  },
  async getUser() {
    return getCurrentUser();
  },
};

export const localSession = {
  getSessionUserId,
  setSessionUserId,
};

export const localDbHelpers = { findUserByEmail, findUserByPhone };
