/**
 * Demo fixtures (sample people, events, posts, simulated replies) exist only in a build that explicitly sets
 * EXPO_PUBLIC_ALLOW_DEMO=1. A development server is not enough: testers run the live experience through it, and sample
 * people must never pass for members. Without the flag nothing demo is read, shown or kept from an old saved state.
 */
export const DEMO_ALLOWED: boolean = process.env.EXPO_PUBLIC_ALLOW_DEMO === '1';
