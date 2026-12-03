/**
 * Connected. palette. Light: warm, paper-like neutrals (not a sterile all-white), one rich purple accent (the app
 * icon's purple) for actions, selection and the active tab, and a warm orange (`warm`) for small highlights such as
 * dates, counts and "your turn", so screens have more than one note. Dark: deep plum-black surfaces with a lighter
 * purple; on dark, the `white` token becomes the dark "on-accent" ink, so text on purple stays readable.
 * Semantic ok/warn/bad and the map hotspot colors (src/data/hotspots.ts) stay distinct from the accent.
 * No react-native imports here so node tests can check contrast (src/lib/__tests__/theme.test.ts); the scheme is
 * chosen at startup by src/lib/themeBoot.ts, before any screen builds its styles.
 */
export const LIGHT = {
  bg: '#F3EFE8',
  surface: '#FFFDF9',
  bg2: '#E8E1D5',
  line: '#DCD3C5',
  line2: '#BDB3A3',
  ink: '#1E1A17',
  ink2: '#47403A',
  ink3: '#625A52',
  /** White on accent 7.5:1; accent on accentSoft passes AA. Same purple as splash and adaptive icon in app.json. */
  accent: '#5B35C9',
  accentPressed: '#4A28A8',
  accentSoft: '#ECE5FA',
  /** The icon's lavender dot: pressed state of accentSoft surfaces and marks drawn on solid purple. */
  accentLine: '#D9CCFF',
  /** Warm highlight for dates, counts and small "now" cues. Never for actions. */
  warm: '#A8461A',
  warmSoft: '#F7E4D6',
  blue: '#2F5D7C',
  blueSoft: '#E2EAF0',
  ok: '#1E6B3E',
  okSoft: '#E3F0E5',
  warn: '#86580A',
  warnSoft: '#F6EBD3',
  bad: '#B42318',
  badSoft: '#F9E8E4',
  /** Text and marks drawn on the accent (white in light mode). */
  white: '#FFFFFF',
  /** Dimmed backdrop behind sheets. */
  scrim: 'rgba(30,26,23,0.35)',
};

export type Palette = typeof LIGHT;

export const DARK: Palette = {
  bg: '#141218',
  surface: '#1C1921',
  bg2: '#27232D',
  line: '#322D39',
  line2: '#4A4453',
  ink: '#F3EFF7',
  ink2: '#CEC7D9',
  ink3: '#A79FB4',
  accent: '#A98CFF',
  accentPressed: '#9677F5',
  accentSoft: '#2B2342',
  accentLine: '#362C58',
  warm: '#F2A570',
  warmSoft: '#33221A',
  blue: '#8DBFE6',
  blueSoft: '#182733',
  ok: '#63CF93',
  okSoft: '#15291D',
  warn: '#E8B562',
  warnSoft: '#2E2410',
  bad: '#F4917F',
  badSoft: '#351A17',
  white: '#15121B',
  scrim: 'rgba(0,0,0,0.55)',
};

/** The live palette. Starts light; applyScheme() switches it in place before screens create their styles. */
export const C: Palette = { ...LIGHT };
export let IS_DARK = false;

/** `#RRGGBB` plus alpha as rgba(), for map overlays, scrims and translucent panels. */
export const alpha = (hex: string, a: number) =>
  `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

/** Display face for titles and names only (loaded in the root layout). If loading fails, platforms fall back to the system font. */
export const F = {
  display: 'BricolageGrotesque_700Bold',
  displaySemi: 'BricolageGrotesque_600SemiBold',
} as const;

export const R = { sm: 6, md: 10, lg: 14, pill: 999 } as const;
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const T = {
  title: { fontFamily: F.display, fontSize: 28, lineHeight: 34, color: C.ink, letterSpacing: -0.4 },
  h2: { fontFamily: F.displaySemi, fontSize: 20, lineHeight: 26, color: C.ink, letterSpacing: -0.2 },
  h3: { fontSize: 17, lineHeight: 22, fontWeight: '600' as const, color: C.ink },
  body: { fontSize: 16, lineHeight: 24, color: C.ink },
  muted: { fontSize: 15, lineHeight: 22, color: C.ink2 },
  small: { fontSize: 13, lineHeight: 18, color: C.ink3 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600' as const, color: C.ink },
};

/** Initials backgrounds: quiet tints, one lavender; ink2 initials stay >= 4.5:1 on each. */
const AVATAR_LIGHT = ['#E4E1EE', '#DDE5EC', '#EADFD3', '#DFE6E1', '#E9E0E8', '#E2E4E9', '#E8E1CF'];
const AVATAR_DARK = ['#2E2A3A', '#243039', '#3A2F27', '#25322A', '#352A34', '#2A2D35', '#34301F'];
export const AVATAR_COLORS = [...AVATAR_LIGHT];

/** Subtle neutral lift, for floating map controls and sheets only. iOS reads the shadow* keys, Android the elevation. */
export const shadow = { shadowColor: '#1E1A17', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3 };

/**
 * Switches the whole palette in place. Must run before screens call StyleSheet.create (themeBoot does this at
 * startup); changing it later needs an app reload, which the theme setting does.
 */
export function applyScheme(dark: boolean) {
  IS_DARK = dark;
  Object.assign(C, dark ? DARK : LIGHT);
  AVATAR_COLORS.splice(0, AVATAR_COLORS.length, ...(dark ? AVATAR_DARK : AVATAR_LIGHT));
  for (const k of Object.keys(T) as (keyof typeof T)[]) {
    const role = k === 'muted' ? 'ink2' : k === 'small' ? 'ink3' : 'ink';
    (T[k] as { color: string }).color = C[role];
  }
  shadow.shadowColor = dark ? '#000000' : '#1E1A17';
  shadow.shadowOpacity = dark ? 0.35 : 0.08;
}
