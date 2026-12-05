import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { TOWN_COVERS } from '@/data/townCovers';
import type { CommunityEvent, LatLng } from '@/data/types';
import type { Town } from '@/data/towns';
import { distanceMi } from '@/lib/geo';
import { C, F, S } from '@/theme';

/** Each hub gets its own color pair, read at render time so it follows light/dark. */
export function townTint(hue: number): { ink: string; soft: string } {
  const pairs = [
    { ink: C.accent, soft: C.accentSoft },
    { ink: C.ok, soft: C.okSoft },
    { ink: C.warm, soft: C.warmSoft },
    { ink: C.blue, soft: C.blueSoft },
    { ink: C.blue, soft: C.okSoft },
    { ink: C.warn, soft: C.warnSoft },
    { ink: C.accent, soft: C.warmSoft },
    { ink: C.ink2, soft: C.bg2 },
  ];
  return pairs[hue % pairs.length];
}

/**
 * A tiny sketch of the town: faint rings around its center and one dot per event, placed where it really is.
 * Online gets a globe with dots orbiting it.
 */
export function TownSketch({ town, events, size, tint }: { town: Town; events: Pick<CommunityEvent, 'id' | 'coord'>[]; size: { w: number; h: number }; tint: string }) {
  const cx = size.w / 2;
  const cy = size.h / 2;
  const span = Math.min(size.w, size.h) / 2 - 10;
  if (town.id === 'online') {
    return (
      <View style={{ width: size.w, height: size.h, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
        <View style={[styles.ring, { width: span * 1.7, height: span * 1.7, borderRadius: span, borderColor: tint }]} />
        <Ionicons name="globe-outline" size={Math.round(span * 0.9)} color={tint} />
        {events.slice(0, 6).map((e, i) => {
          const a = (i / Math.max(1, Math.min(6, events.length))) * Math.PI * 2 - Math.PI / 2;
          return <View key={e.id} style={[styles.dot, { backgroundColor: tint, left: cx + Math.cos(a) * span * 0.85 - 4, top: cy + Math.sin(a) * span * 0.85 - 4 }]} />;
        })}
      </View>
    );
  }
  // Miles to pixels: the town's radius fills the sketch.
  const k = span / Math.max(1, town.radiusMi);
  const milesLat = 69;
  const milesLng = 69 * Math.cos((town.center.latitude * Math.PI) / 180);
  return (
    <View style={{ width: size.w, height: size.h }} accessible={false}>
      {[1, 0.62, 0.28].map((r) => (
        <View key={r} style={[styles.ring, { width: span * 2 * r, height: span * 2 * r, borderRadius: span * r, left: cx - span * r, top: cy - span * r, borderColor: tint }]} />
      ))}
      <View style={[styles.road, { top: cy, backgroundColor: tint }]} />
      <View style={[styles.roadV, { left: cx, backgroundColor: tint }]} />
      {events.slice(0, 14).map((e) => {
        const x = cx + (e.coord.longitude - town.center.longitude) * milesLng * k;
        const y = cy - (e.coord.latitude - town.center.latitude) * milesLat * k;
        return <View key={e.id} style={[styles.dot, { backgroundColor: tint, left: Math.max(4, Math.min(size.w - 12, x - 4)), top: Math.max(4, Math.min(size.h - 12, y - 4)) }]} />;
      })}
      <View style={[styles.center, { left: cx - 3, top: cy - 3, borderColor: tint }]} />
    </View>
  );
}

type Hub = { town: Town; events: CommunityEvent[] };
const nextLabel = (es: CommunityEvent[]) => (es[0] ? new Date(es[0].start).toLocaleDateString([], { weekday: 'short' }) : '');
const countLabel = (n: number) => (n ? `${n} event${n === 1 ? '' : 's'}` : 'Quiet for now');

/**
 * The Events home for the Charlotte area: one big photo card for the town closest to you, a grid of the other towns,
 * and Online. Each card opens that town's map; no event lists here.
 */
export function TownsHub({ hubs, here, onOpen }: { hubs: Hub[]; here: LatLng | null; onOpen: (id: string) => void }) {
  const reduced = useReducedMotion();
  const local = hubs.filter((h) => h.town.id !== 'online');
  const online = hubs.find((h) => h.town.id === 'online');
  const first = here ? [...local].sort((a, b) => distanceMi(here, a.town.center) - distanceMi(here, b.town.center))[0] : local[0];
  const rest = local.filter((h) => h !== first);
  const enter = (i: number) => (reduced ? undefined : FadeInDown.delay(Math.min(i, 8) * 55).duration(320));
  return (
    <View style={{ paddingHorizontal: S.lg, gap: S.md }}>
      {first ? (
        <Animated.View entering={enter(0)}>
          <PhotoCard hub={first} big kicker={here ? 'CLOSEST TO YOU' : undefined} onPress={() => onOpen(first.town.id)} />
        </Animated.View>
      ) : null}
      <View style={styles.grid}>
        {rest.map((h, i) => (
          <Animated.View key={h.town.id} entering={enter(i + 1)} style={styles.cell}>
            <PhotoCard hub={h} onPress={() => onOpen(h.town.id)} />
          </Animated.View>
        ))}
      </View>
      {online ? (
        <Animated.View entering={enter(rest.length + 1)}>
          <OnlineCard hub={online} onPress={() => onOpen('online')} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function PhotoCard({ hub, big, kicker, onPress }: { hub: Hub; big?: boolean; kicker?: string; onPress: () => void }) {
  const { town, events } = hub;
  const cover = TOWN_COVERS[town.id];
  const n = events.length;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${town.name}. ${countLabel(n)}. Opens the map`}
      style={({ pressed }) => [styles.photo, { height: big ? 250 : 210 }, pressed && { transform: [{ scale: 0.97 }] }]}
    >
      {cover ? <Image source={cover.src} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessible={false} /> : null}
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.15)', 'rgba(0,0,0,0.78)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
      {n ? (
        <View style={styles.countPill}>
          <View style={styles.liveDot} />
          <Text style={styles.countPillText}>{n}</Text>
        </View>
      ) : null}
      <View style={styles.photoBody}>
        {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
        <Text style={[styles.photoName, big && { fontSize: 30, lineHeight: 35 }]} numberOfLines={2}>{town.name}</Text>
        {big ? <Text style={styles.photoKnown} numberOfLines={1}>{town.known}</Text> : null}
        <View style={styles.photoFoot}>
          <Text style={styles.photoMeta} numberOfLines={1}>{countLabel(n)}{n ? ` · next ${nextLabel(events)}` : ''}</Text>
          {big ? <View style={styles.go}><Ionicons name="map-outline" size={16} color="#1E1A17" /><Text style={styles.goText}>Open map</Text></View> : null}
        </View>
      </View>
      {cover ? <Text style={styles.credit} numberOfLines={1}>{cover.credit}</Text> : null}
    </Pressable>
  );
}

function OnlineCard({ hub, onPress }: { hub: Hub; onPress: () => void }) {
  const t = townTint(hub.town.hue);
  const n = hub.events.length;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Online. ${countLabel(n)}`} style={({ pressed }) => [styles.online, { backgroundColor: t.soft }, pressed && { transform: [{ scale: 0.98 }] }]}>
      <TownSketch town={hub.town} events={hub.events} size={{ w: 96, h: 96 }} tint={t.ink} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.onlineName}>Online</Text>
        <Text style={styles.onlineKnown}>Join from anywhere</Text>
        <Text style={[styles.onlineMeta, { color: t.ink }]}>{countLabel(n)}{n ? ` · next ${nextLabel(hub.events)}` : ''}</Text>
      </View>
      <Ionicons name="arrow-forward" size={20} color={t.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: S.md },
  cell: { width: '48.2%' },
  photo: { borderRadius: 24, overflow: 'hidden', backgroundColor: C.bg2, justifyContent: 'flex-end' },
  photoBody: { padding: 14, gap: 2 },
  kicker: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  photoName: { fontFamily: F.display, fontSize: 21, lineHeight: 25, color: '#FFFFFF' },
  photoKnown: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  photoFoot: { flexDirection: 'row', alignItems: 'center', gap: S.sm, marginTop: 6 },
  photoMeta: { flex: 1, color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  go: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#FFFFFF', paddingHorizontal: 12, height: 34, borderRadius: 17 },
  goText: { color: '#1E1A17', fontSize: 13, fontWeight: '700' },
  countPill: { position: 'absolute', top: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.45)' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#7CE38B' },
  countPillText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  credit: { position: 'absolute', top: 6, left: 10, right: 50, color: 'rgba(255,255,255,0.7)', fontSize: 8 },
  online: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: 24 },
  onlineName: { fontFamily: F.display, fontSize: 22, lineHeight: 27, color: C.ink },
  onlineKnown: { fontSize: 13, color: C.ink3 },
  onlineMeta: { fontSize: 13, fontWeight: '700', marginTop: 4 },
  card: { padding: 12, borderRadius: 26, gap: 2 },
  badge: { position: 'absolute', top: 12, left: 12, width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: F.display, fontSize: 20, lineHeight: 25, color: C.ink, marginTop: 8 },
  known: { fontSize: 12, color: C.ink3 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
  count: { fontSize: 13, fontWeight: '700' },
  next: { fontSize: 12, color: C.ink3, flexShrink: 1 },
  ring: { position: 'absolute', borderWidth: 1, borderStyle: 'dashed', opacity: 0.35 },
  road: { position: 'absolute', left: 0, right: 0, height: 1, opacity: 0.18 },
  roadV: { position: 'absolute', top: 0, bottom: 0, width: 1, opacity: 0.18 },
  dot: { position: 'absolute', width: 8, height: 8, borderRadius: 4, opacity: 0.85 },
  center: { position: 'absolute', width: 6, height: 6, borderRadius: 3, borderWidth: 1.5 },
});
