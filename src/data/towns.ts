import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';
import type { CommunityEvent, LatLng } from './types';
import { distanceMi } from '../lib/geo';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** A town hub in the Charlotte area. `radiusMi` is how far events can be from its center and still belong to it. */
export type Town = {
  id: string;
  name: string;
  /** A few neighborhoods or landmarks, so people recognize the area. */
  known: string;
  center: LatLng;
  radiusMi: number;
  icon: IconName;
  /** Index into the hub palette (see townTint in the Events UI). */
  hue: number;
};

export const CHARLOTTE: LatLng = { latitude: 35.2271, longitude: -80.8431 };
/** Hubs show when your area is within this distance of Charlotte. */
export const HUB_RANGE_MI = 45;

export const TOWNS: Town[] = [
  { id: 'uptown', name: 'Uptown Charlotte', known: 'South End · NoDa · Dilworth', center: CHARLOTTE, radiusMi: 7, icon: 'business-outline', hue: 0 },
  { id: 'university', name: 'University City', known: 'UNC Charlotte · Research Park', center: { latitude: 35.3076, longitude: -80.7339 }, radiusMi: 5, icon: 'school-outline', hue: 1 },
  { id: 'matthews', name: 'Matthews', known: 'Downtown Matthews · Sycamore', center: { latitude: 35.1168, longitude: -80.7237 }, radiusMi: 5, icon: 'leaf-outline', hue: 2 },
  { id: 'concord', name: 'Concord', known: 'Speedway · Afton Village', center: { latitude: 35.4088, longitude: -80.5795 }, radiusMi: 7, icon: 'speedometer-outline', hue: 3 },
  { id: 'huntersville', name: 'Huntersville', known: 'Birkdale · Lake Norman', center: { latitude: 35.4107, longitude: -80.8429 }, radiusMi: 6, icon: 'boat-outline', hue: 4 },
  { id: 'minthill', name: 'Mint Hill', known: 'Downtown Mint Hill', center: { latitude: 35.1796, longitude: -80.6473 }, radiusMi: 4, icon: 'cafe-outline', hue: 5 },
  { id: 'pineville', name: 'Pineville', known: 'Ballantyne · Carolina Place', center: { latitude: 35.0833, longitude: -80.8873 }, radiusMi: 6, icon: 'storefront-outline', hue: 6 },
  { id: 'online', name: 'Online', known: 'Join from anywhere', center: CHARLOTTE, radiusMi: 0, icon: 'globe-outline', hue: 7 },
];

export const townById = (id: string | undefined) => TOWNS.find((t) => t.id === id);

/** Whether the hubs apply where you are (Charlotte and its suburbs). */
export const nearCharlotte = (c: LatLng | null | undefined) => !!c && distanceMi(c, CHARLOTTE) <= HUB_RANGE_MI;

/** Which hub an event belongs to: Online for online events, else the nearest town whose radius covers it. */
export function townOf(e: Pick<CommunityEvent, 'online' | 'coord' | 'coordKnown'>): string | null {
  if (e.online) return 'online';
  if (e.coordKnown === false) return null;
  let best: { id: string; d: number } | null = null;
  for (const t of TOWNS) {
    if (t.id === 'online') continue;
    const d = distanceMi(e.coord, t.center);
    if (d <= t.radiusMi && (!best || d < best.d)) best = { id: t.id, d };
  }
  return best?.id ?? null;
}
