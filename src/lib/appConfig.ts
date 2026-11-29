/**
 * Demo fixtures (sample people, sample events, simulated replies) exist only in development builds, or when a build
 * explicitly sets EXPO_PUBLIC_ALLOW_DEMO=1. Production builds never read, show or persist them, whatever an old
 * saved state or a stray toggle says.
 */
declare const __DEV__: boolean | undefined;
export const DEMO_ALLOWED: boolean =
  (typeof __DEV__ !== 'undefined' && __DEV__ === true) || process.env.EXPO_PUBLIC_ALLOW_DEMO === '1';
