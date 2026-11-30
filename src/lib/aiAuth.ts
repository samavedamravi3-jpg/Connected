/** Headers for the AI proxy: the signed-in user's own session token (verified server-side). No shared secret is bundled. */
import { supabase } from './supabase';

/** null = not signed in, so callers skip the AI call (the proxy would answer 401 anyway). */
export async function aiHeaders(): Promise<Record<string, string> | null> {
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : null;
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : null;
}
