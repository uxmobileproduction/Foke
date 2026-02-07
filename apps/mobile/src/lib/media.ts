import { supabase } from './supabase';

export async function uploadMedia(sessionId: string, uri: string, contentType: string) {
  const response = await fetch(uri);
  const blob = await response.blob();

  const filename = uri.split('/').pop() || `media-${Date.now()}`;
  const path = `sessions/${sessionId}/${Date.now()}-${filename}`;

  const { error } = await supabase.storage.from('media').upload(path, blob, {
    contentType,
    upsert: false,
  });

  if (error) {
    throw new Error(error.message);
  }

  return path;
}
