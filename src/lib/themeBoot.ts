/**
 * Picks light or dark before any screen builds its styles. Import this FIRST in the root layout.
 * The choice (system / light / dark) is read synchronously from expo-sqlite's key-value store, so the very first
 * frame is already in the right scheme. Changing it reloads the app, because styles are created once.
 */
import * as Updates from 'expo-updates';
import Storage from 'expo-sqlite/kv-store';
import { Appearance, DevSettings } from 'react-native';
import { EVENT_STYLE } from '@/data/eventVisuals';
import { applyScheme } from '@/theme';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'connected.theme.v1';

function readPref(): ThemePref {
  try {
    const v = Storage.getItemSync(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export const THEME_PREF: ThemePref = readPref();
/** The scheme in use for this run of the app. */
export const BOOT_DARK = THEME_PREF === 'dark' || (THEME_PREF === 'system' && Appearance.getColorScheme() === 'dark');

applyScheme(BOOT_DARK);
if (BOOT_DARK) {
  // Event category tiles: deep tints with lighter marks instead of pale pastels.
  EVENT_STYLE.networking.soft = '#1B2833';
  EVENT_STYLE.networking.solid = '#8DBFE6';
  EVENT_STYLE.career.soft = '#33231B';
  EVENT_STYLE.career.solid = '#F0A578';
  EVENT_STYLE.hackathon.soft = '#262A18';
  EVENT_STYLE.hackathon.solid = '#C3CF86';
}

async function reload() {
  try {
    await Updates.reloadAsync();
  } catch {
    DevSettings.reload();
  }
}

/** Saves the choice and restarts so every screen redraws in it. */
export function setThemePref(pref: ThemePref) {
  try {
    if (pref === 'system') Storage.removeItemSync(KEY);
    else Storage.setItemSync(KEY, pref);
  } catch {
    /* keep the current scheme */
  }
  void reload();
}

/** With "system", follow the phone if it switches between light and dark while the app is open. */
export function followSystemScheme(): () => void {
  if (THEME_PREF !== 'system') return () => {};
  const sub = Appearance.addChangeListener(({ colorScheme }) => {
    if ((colorScheme === 'dark') !== BOOT_DARK) void reload();
  });
  return () => sub.remove();
}
