/** Pure rules for finding real members: search terms, and why a list is empty or you aren't visible yet. */

export type PeopleAccess = 'signed_out' | 'unverified' | 'setup' | 'ok';

export function peopleAccess(s: { signedIn: boolean; onboarded: boolean; verified: boolean }): PeopleAccess {
  if (!s.signedIn) return 'signed_out';
  if (!s.verified) return 'unverified';
  return s.onboarded ? 'ok' : 'setup';
}

export type Empty = { title: string; detail: string; fix?: { label: string; href: '/auth' | '/verify-id' | '/onboarding' | '/search' } };

export function noPeople(access: PeopleAccess, failed: boolean): Empty {
  if (failed) return { title: 'Couldn’t load people', detail: 'We couldn’t reach Connected. Check your connection and try again.' };
  if (access === 'signed_out') return { title: 'Sign in to see real members', detail: 'Real people need an account and a government ID check.', fix: { label: 'Sign in', href: '/auth' } };
  if (access === 'unverified') return { title: 'Verify your ID to see real members', detail: 'Members only see each other after a live ID and selfie check.', fix: { label: 'Verify your ID', href: '/verify-id' } };
  if (access === 'setup') return { title: 'Finish setting up your account', detail: 'Complete your profile so people can find you and Connected can match you.', fix: { label: 'Finish profile', href: '/onboarding' } };
  return { title: 'No matching members', detail: 'No verified member you can see matches yet. Try a different name or skill.', fix: { label: 'Search people', href: '/search' } };
}

/** Whether other members can actually find you right now, not just what your switches say. */
export function visibility(s: { backend: boolean; signedIn: boolean; restricted: boolean; verified: boolean; profileSaved: boolean; discoverable: boolean; sharingArea: boolean; hasArea: boolean }): { onMap: boolean; label: string; why: string } {
  const off = (label: string, why: string) => ({ onMap: false, label, why });
  if (!s.backend) return off('On this phone only', 'This copy of Connected has no account server, so it can’t create accounts. Nobody can see this profile.');
  if (!s.signedIn) return off('On this phone only', 'No account is signed in, so nobody can see this profile.');
  if (s.restricted) return off('Not visible', 'Your account is hidden while reports are reviewed.');
  if (!s.discoverable) return off('Hidden', 'Nearby discovery is off.');
  if (!s.profileSaved) return off('Profile not saved yet', 'You’re signed in, but your profile hasn’t been saved to your account.');
  if (!s.verified) return off('Not visible: ID check needed', 'Members can only see you after your ID check.');
  if (!s.sharingArea) return off('Search only', 'You can be found by search, but not on the map.');
  if (!s.hasArea) return off('Search only', 'Turn on location or choose your area to appear on the map.');
  return { onMap: true, label: 'Visible nearby', why: 'People nearby see only your rough area (about 1 km).' };
}

/**
 * Words usable in a database name search: letters, digits, apostrophes and hyphens only, so nothing typed can change
 * the shape of the filter (commas, brackets, wildcards).
 */
export function nameTerms(query: string): string[] {
  return query.split(/[^\p{L}\p{N}'’-]+/u).filter((t) => t.length > 1).slice(0, 4).map((t) => t.slice(0, 40));
}
