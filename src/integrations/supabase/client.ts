import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const isServer = typeof window === 'undefined';
const isBrowser = !isServer && typeof document !== 'undefined';

// React Native has no localStorage. Without this the session is lost on app restart,
// and the user could no longer check in to a running journey.
const loadAsyncStorage = async () =>
  (await import('@react-native-async-storage/async-storage')).default;
const nativeStorage = {
  getItem: async (key: string) => (await loadAsyncStorage()).getItem(key),
  setItem: async (key: string, value: string) => (await loadAsyncStorage()).setItem(key, value),
  removeItem: async (key: string) => (await loadAsyncStorage()).removeItem(key),
};

function createSupabaseClient() {
  // Bundlers only inline env vars that are read by their full static name:
  // Vite fills the import.meta.env ones, Expo the process.env.EXPO_PUBLIC_ ones.
  const hasProcess = typeof process !== 'undefined'; // not defined in browsers
  let url =
    import.meta.env?.VITE_SUPABASE_URL ||
    (hasProcess ? process.env.EXPO_PUBLIC_SUPABASE_URL : undefined);
  let key =
    import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
    (hasProcess ? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY : undefined);

  if (!url || !key) {
    // Requests then fail like being offline, which every screen already handles.
    console.error('[Supabase] Not configured: automatic alerts are off. See supabase/README.md.');
    url = 'https://not-configured.invalid';
    key = 'not-configured';
  }

  return createClient<Database>(url, key, {
    auth: {
      storage: isBrowser ? window.localStorage : isServer ? undefined : nativeStorage,
      persistSession: !isServer,
      autoRefreshToken: false,
    },
  });
}

let _supabase: ReturnType<typeof createSupabaseClient> | undefined;

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";
export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (!_supabase) _supabase = createSupabaseClient();
    return Reflect.get(_supabase, prop, receiver);
  },
});

