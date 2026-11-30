/** Headers for the AI proxy: the signed-in user's own session token (verified server-side). No shared secret is bundled. */

/** null = not signed in, so callers skip the AI call (the proxy would answer 401 anyway). */
export async function aiHeaders(): Promise<Record<string, string> | null> {
  const { supabase } = await import('./supabase'); // lazy: keeps this module free of react-native for the node tests
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : null;
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : null;
}
