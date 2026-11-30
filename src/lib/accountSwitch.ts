/** Private data kept on the phone, and when it must go. One list, so a new key cannot be forgotten at sign-out. */
export const STATE_KEY = 'opendoor.state.v1'; // profile, preferences, consent receipt, onboarding progress
export const AREA_KEY = 'connected.area.v1'; // the chosen city
export const NEARBY_POSTS_KEY = 'connected.nearby.v1'; // local posts board (demo builds)
export const PRIVATE_STORAGE_KEYS = [STATE_KEY, AREA_KEY, NEARBY_POSTS_KEY] as const;

/** Wipe when a known account signs out or is replaced by another. First sign-in (no previous account) keeps onboarding progress. */
export const shouldWipeLocal = (prev: string | null | undefined, next: string | null | undefined): boolean => !!prev && prev !== (next ?? null);
