import { supabase as sharedClient } from '../lib/supabase';

export const supabase = sharedClient;

export function isSupabaseConfigured() {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}
