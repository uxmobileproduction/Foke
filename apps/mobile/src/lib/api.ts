import { getFunctionsUrl, getSupabaseUrl } from './supabase';
import { backendMode } from './backend';
import { localData } from './localBackend';

async function callFunction<T>(name: string, body: Record<string, unknown> = {}): Promise<T> {
  const { supabase, getSupabaseAnonKey } = await import('./supabase');
  const anonKey = typeof getSupabaseAnonKey === 'function'
    ? getSupabaseAnonKey()
    : (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '');
  const supaUrl = typeof getSupabaseUrl === 'function' ? getSupabaseUrl() : '';

  const base = getFunctionsUrl();
  if (!base) {
    throw new Error('Missing functions URL');
  }

  const getToken = async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    return { token: sessionData.session?.access_token ?? '', userId: sessionData.session?.user?.id ?? '' };
  };

  const tokenData = await getToken();
  let token = tokenData.token;
  if (!token) {
    throw new Error('Not authenticated');
  }

  let userToken = token;
  let gatewayToken = userToken;

  const doFetch = async () => {
    console.log('[api] callFunction', name, 'tokenLength', userToken.length, 'base', base);
    if (supaUrl) {
      try {
        const host = new URL(supaUrl).host;
        console.log('[api] supabaseHost', host, 'userId', tokenData.userId || 'none');
      } catch {
        console.log('[api] supabaseUrl', supaUrl, 'userId', tokenData.userId || 'none');
      }
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${gatewayToken}`,
    };
    if (anonKey) headers.apikey = anonKey;

    return fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  };

  // Prefer supabase.functions.invoke (sets headers correctly)
  // Use manual fetch to ensure headers + query apikey are sent
  const url = anonKey ? `${base}/${name}?apikey=${encodeURIComponent(anonKey)}` : `${base}/${name}`;

  let res = await doFetch();

  if (res.status === 401) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    token = refreshed.session?.access_token ?? token;
    userToken = token;
    gatewayToken = userToken;
    res = await doFetch();
  }

  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text };
  }
  if (!res.ok) {
    const message = json?.error || `Function ${name} failed`;
    console.error('[api] function error', name, 'status', res.status, 'body', text);
    throw new Error(`${message} (status ${res.status})`);
  }

  return json as T;
}

const supabaseApi = {
  sendFoke: (receiverPhoneE164: string) =>
    callFunction<{ status: string; fokeId: string }>('sendFoke', { receiverPhoneE164 }),
  acceptFoke: (fokeId: string) =>
    callFunction<{ status: string; sessionId: string }>('acceptFoke', { fokeId }),
  closeSession: (sessionId: string) =>
    callFunction<{ status: string; ended: boolean }>('closeSession', { sessionId }),
};

const localApi = {
  sendFoke: (receiverPhoneE164: string) => localData.sendFoke(receiverPhoneE164),
  acceptFoke: (fokeId: string) => localData.acceptFoke(fokeId),
  closeSession: (sessionId: string) => localData.closeSession(sessionId),
};

export const api = backendMode === 'local' ? localApi : supabaseApi;
