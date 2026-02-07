import { supabase } from './supabase';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { localAuth, localData } from './localBackend';

const envMode = (process.env.EXPO_PUBLIC_BACKEND_MODE || '').toLowerCase();
const hasSupabaseEnv = !!process.env.EXPO_PUBLIC_SUPABASE_URL && !!process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
export const backendMode = (envMode || (hasSupabaseEnv ? 'supabase' : 'local')).toLowerCase();
export const isLocal = backendMode === 'local';

export const backendAuth = {
  async getSession() {
    if (isLocal) return localAuth.getSession();
    const { data } = await supabase.auth.getSession();
    if (!data.session) return { user: null };
    const { data: userData, error } = await supabase.auth.getUser();
    if (error || !userData.user) {
      await supabase.auth.signOut();
      return { user: null };
    }
    return { user: userData.user };
  },
  onAuthStateChange(cb: (user: any | null) => void) {
    if (isLocal) return localAuth.onAuthStateChange(cb as any);
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      cb(session?.user ?? null);
    });
    return { unsubscribe: () => data.subscription.unsubscribe() };
  },
  async signInWithOtp(phone: string) {
    if (isLocal) throw new Error('OTP non disponible en mode local');
    const { error } = await supabase.auth.signInWithOtp({ phone });
    if (error) throw error;
  },
  async verifyOtp(phone: string, token: string) {
    if (isLocal) throw new Error('OTP non disponible en mode local');
    const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: 'sms' });
    if (error) throw error;
    return data.user;
  },
  async signInWithPassword(email: string, password: string) {
    if (isLocal) return localAuth.signInWithPassword(email, password);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return { user: data.user };
  },
  async signUp(email: string, password: string) {
    if (isLocal) return localAuth.signUp(email, password);
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return { user: data.user };
  },
  async signOut() {
    if (isLocal) return localAuth.signOut();
    await supabase.auth.signOut();
  },
  async getUser() {
    if (isLocal) return localData.getUser();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      await supabase.auth.signOut();
      return null;
    }
    return data.user;
  },
};

export const backendData = {
  async ensureProfile(user: any) {
    if (!user) return;
    if (isLocal) return;
    const { data: profile } = await supabase
      .from('users')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();

    const normalizePhone = (value: string) => {
      const cleaned = value.replace(/[^\d+]/g, '').trim();
      const parsed = parsePhoneNumberFromString(cleaned, 'FR');
      if (parsed) return parsed.number;
      if (/^0\d{9}$/.test(cleaned)) return `+33${cleaned.slice(1)}`;
      if (/^33\d{9}$/.test(cleaned)) return `+${cleaned}`;
      return value;
    };

    const rawPhone = typeof user.phone === 'string' ? user.phone : '';
    const candidate = rawPhone || '';
    const normalized = normalizePhone(candidate || '');
    const displayName = user.phone || user.email || '';
    const phoneE164 = normalized || candidate || user.email || '';

    if (!profile) {
      await supabase.from('users').insert({
        id: user.id,
        phone_e164: phoneE164,
        display_name: displayName,
      });
      return;
    }

    if (phoneE164) {
      await supabase.from('users').update({
        phone_e164: phoneE164,
      }).eq('id', user.id);
    }
  },
  async getProfile(uid: string) {
    if (isLocal) return localData.getProfile(uid);
    const { data } = await supabase
      .from('users')
      .select('display_name')
      .eq('id', uid)
      .maybeSingle();
    return data;
  },
  async updateProfile(uid: string, data: { display_name?: string }) {
    if (isLocal) return localData.updateProfile(uid, data);
    await supabase.from('users').update(data).eq('id', uid);
  },
  async getFoke(fokeId: string) {
    if (isLocal) return localData.getFoke(fokeId);
    const { data } = await supabase
      .from('fokes')
      .select('expires_at, sender_uid')
      .eq('id', fokeId)
      .maybeSingle();
    return data;
  },
  async getSession(sessionId: string) {
    if (isLocal) return localData.getSession(sessionId);
    const { data } = await supabase
      .from('sessions')
      .select('participants, foke_id, ended_at, closed_by')
      .eq('id', sessionId)
      .maybeSingle();
    return data;
  },
  async listMessages(sessionId: string) {
    if (isLocal) return localData.listMessages(sessionId);
    const { data } = await supabase
      .from('messages')
      .select('*')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true });
    return data ?? [];
  },
  async insertMessage(message: any) {
    if (isLocal) return localData.insertMessage(message);
    const { error } = await supabase.from('messages').insert(message);
    if (error) throw error;
  },
  subscribeMessages(sessionId: string, cb: (message: any) => void) {
    if (isLocal) return localData.subscribeMessages(sessionId, cb);
    const channel = supabase.channel(`messages:${sessionId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `session_id=eq.${sessionId}`,
      }, (payload) => {
        cb(payload.new);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  },
  async createSignedUrl(path: string) {
    if (isLocal) return localData.createSignedUrl(path);
    const { data } = await supabase.storage.from('media').createSignedUrl(path, 60 * 60);
    return { signedUrl: data?.signedUrl ?? '' };
  },
  async uploadMedia(sessionId: string, uri: string, contentType: string) {
    if (isLocal) return localData.uploadMedia(sessionId, uri);
    const response = await fetch(uri);
    const blob = await response.blob();
    const filename = uri.split('/').pop() || `media-${Date.now()}`;
    const path = `sessions/${sessionId}/${Date.now()}-${filename}`;
    const { error } = await supabase.storage.from('media').upload(path, blob, {
      contentType,
      upsert: false,
    });
    if (error) throw error;
    return path;
  },
  async blockUser(blockerUid: string, blockedUid: string) {
    if (isLocal) return localData.blockUser(blockerUid, blockedUid);
    await supabase.from('blocks').insert({ blocker_uid: blockerUid, blocked_uid: blockedUid });
  },
  async reportUser(reporterUid: string, reportedUid: string, reason: string) {
    if (isLocal) return localData.reportUser(reporterUid, reportedUid, reason);
    await supabase.from('reports').insert({ reporter_uid: reporterUid, reported_uid: reportedUid, reason });
  },
  async keepContact(sessionId: string, meUid: string, otherUid: string) {
    if (isLocal) return localData.keepContact(sessionId, meUid, otherUid);
    await supabase.from('contact_consents').insert({ session_id: sessionId, uid: meUid });
    const { data: consents } = await supabase
      .from('contact_consents')
      .select('uid')
      .eq('session_id', sessionId)
      .in('uid', [meUid, otherUid]);
    const hasBoth = (consents?.length ?? 0) >= 2;
    if (hasBoth) {
      const [a, b] = meUid < otherUid ? [meUid, otherUid] : [otherUid, meUid];
      await supabase.from('contacts').upsert({ user_a: a, user_b: b }, { onConflict: 'user_a,user_b' });
    }
    return { created: hasBoth };
  },
};
