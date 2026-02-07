import { createClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';

const extra = Constants.expoConfig?.extra ?? {};
const sanitize = (value?: string) => (value && value.includes('${') ? undefined : value);
const envMode = (process.env.EXPO_PUBLIC_BACKEND_MODE || '').toLowerCase();
const hasSupabaseEnv = !!process.env.EXPO_PUBLIC_SUPABASE_URL && !!process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const backendMode = (envMode || (hasSupabaseEnv ? 'supabase' : 'local')).toLowerCase();
const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL || sanitize(extra.supabaseUrl)) as string;
const supabaseAnonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || sanitize(extra.supabaseAnonKey)) as string;

if (backendMode === 'supabase' && (!supabaseUrl || !supabaseAnonKey)) {
  console.warn('Missing Supabase env vars');
}

export const supabase = backendMode === 'supabase'
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: AsyncStorage,
      },
    })
  : ({} as any);

export function getSupabaseAnonKey() {
  return supabaseAnonKey || '';
}

export function getSupabaseUrl() {
  return supabaseUrl || '';
}

export function getFunctionsUrl() {
  const url = (process.env.EXPO_PUBLIC_FUNCTIONS_URL || sanitize(extra.functionsUrl)) as string;
  return url?.replace(/\/$/, '') ?? '';
}
