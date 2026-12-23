import { supabase } from "@/integrations/supabase/client";

// Firebase signs the user in, but Supabase owns the data and needs its own user for row
// level security. An anonymous Supabase user, kept on this device, fills that role.
let pendingSignIn: Promise<string> | null = null;

async function signIn(): Promise<string> {
  const { data: existing } = await supabase.auth.getSession();
  if (existing.session) return existing.session.user.id;

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) throw new Error(error?.message ?? "Could not reach the server");
  return data.user.id;
}

export function ensureDbUser(): Promise<string> {
  pendingSignIn ??= signIn().finally(() => {
    pendingSignIn = null;
  });
  return pendingSignIn;
}
