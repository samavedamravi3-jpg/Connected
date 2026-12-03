/**
 * Demo fixtures (sample people, events, posts, circles, simulated replies) appear only when:
 * - the build sets EXPO_PUBLIC_ALLOW_DEMO=1, or
 * - someone on this phone chose "Preview the full demo" in onboarding (DEMO_PREVIEW, see demoPreview.ts). That choice
 *   is stored on this phone only, unlocks every screen with sample content, and is undone from Profile.
 * A development server alone is not enough: testers run the live experience through it, and sample people must never
 * pass for members. Without either switch nothing demo is read, shown or kept from an old saved state.
 *
 * DEMO_ALLOWED and DEMO_PREVIEW are live bindings, set once at startup before the app renders. Kept free of
 * React Native imports so node tests can read them.
 */
const BUILD_DEMO = process.env.EXPO_PUBLIC_ALLOW_DEMO === '1';

export let DEMO_ALLOWED: boolean = BUILD_DEMO;
/** The full-demo preview chosen on this phone (not a demo build). Unlocks every feature with sample content. */
export let DEMO_PREVIEW = false;

/** Applies the stored preview choice. Called by demoPreview.ts at startup. */
export function applyDemoPreview(on: boolean) {
  DEMO_PREVIEW = on;
  DEMO_ALLOWED = BUILD_DEMO || on;
}
