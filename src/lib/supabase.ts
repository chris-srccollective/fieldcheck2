// Supabase client for Brushline groups (docs/GROUPS.md, supabase/README.md).
// Null-safe by design: until EXPO_PUBLIC_SUPABASE_URL and
// EXPO_PUBLIC_SUPABASE_ANON_KEY are set (EAS env vars / local .env), the app
// runs exactly as before and the Groups tab shows a "coming soon" state.
// The anon/publishable key is safe to ship in the app; row-level security in
// supabase/migrations/0001_groups.sql is what protects the data. The
// service_role key must never appear here.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

export const supabaseConfigured = url.length > 0 && anonKey.length > 0;

/** Session persistence in the device keychain/keystore (native only). */
const secureStoreAdapter = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        // Web preview falls back to supabase-js' default localStorage adapter.
        ...(Platform.OS === 'web' ? {} : { storage: secureStoreAdapter }),
        autoRefreshToken: true,
        persistSession: true,
        // PKCE: magic links and OAuth return a one-time `code` to
        // brushline://auth-callback, exchanged for a session in
        // completeAuthFromUrl() (src/lib/groups.ts). The code verifier is
        // kept in the same SecureStore adapter, so the link must be opened
        // on the device that requested it. That exact redirect URL must be
        // allow-listed in Supabase: Authentication → URL Configuration.
        flowType: 'pkce',
        // Native magic links return via the brushline:// scheme and are
        // exchanged explicitly; there is no URL bar to detect a session in.
        detectSessionInUrl: Platform.OS === 'web',
      },
    })
  : null;

/** Throws a clear, user-presentable error when groups aren't configured yet. */
export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error('Groups are not set up yet. Check back soon.');
  }
  return supabase;
}
