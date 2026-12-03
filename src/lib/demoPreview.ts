/** Stores the on-phone "Preview the full demo" choice and restarts the app when it changes. See appConfig.ts. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';
import { applyDemoPreview } from './appConfig';

const PREVIEW_KEY = 'connected.demoPreview.v1';

/** Reads the preview choice. Call once before the app renders. */
export async function loadDemoPreview(): Promise<void> {
  try {
    applyDemoPreview((await AsyncStorage.getItem(PREVIEW_KEY)) === '1');
  } catch {
    applyDemoPreview(false);
  }
}

/** Turns the full-demo preview on or off, then reloads so every screen starts from the same answer. */
export async function setDemoPreview(on: boolean): Promise<void> {
  if (on) await AsyncStorage.setItem(PREVIEW_KEY, '1');
  else await AsyncStorage.removeItem(PREVIEW_KEY);
  try {
    await Updates.reloadAsync();
  } catch {
    DevSettings.reload();
  }
}
