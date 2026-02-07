import AsyncStorage from '@react-native-async-storage/async-storage';

export type LocalUser = {
  id: string;
  email?: string;
  phone?: string;
  display_name?: string;
  created_at: string;
};

export type LocalDB = {
  users: LocalUser[];
  auth: Array<{ id: string; email: string; password: string }>;
  fokes: any[];
  sessions: any[];
  messages: any[];
  blocks: any[];
  reports: any[];
  invites: any[];
  contact_consents: any[];
  contacts: any[];
};

const DB_KEY = 'local_db_v1';
const SESSION_KEY = 'local_session_v1';

const defaultDb: LocalDB = {
  users: [],
  auth: [],
  fokes: [],
  sessions: [],
  messages: [],
  blocks: [],
  reports: [],
  invites: [],
  contact_consents: [],
  contacts: [],
};

export async function loadDb(): Promise<LocalDB> {
  const raw = await AsyncStorage.getItem(DB_KEY);
  if (!raw) return { ...defaultDb };
  try {
    return JSON.parse(raw) as LocalDB;
  } catch {
    return { ...defaultDb };
  }
}

export async function saveDb(db: LocalDB) {
  await AsyncStorage.setItem(DB_KEY, JSON.stringify(db));
}

export async function getSessionUserId() {
  return AsyncStorage.getItem(SESSION_KEY);
}

export async function setSessionUserId(uid: string | null) {
  if (!uid) {
    await AsyncStorage.removeItem(SESSION_KEY);
  } else {
    await AsyncStorage.setItem(SESSION_KEY, uid);
  }
}

export function newId(prefix = 'loc') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
