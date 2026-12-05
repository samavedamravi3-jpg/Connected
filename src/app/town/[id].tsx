import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { EventImage } from '@/components/EventImage';
import { TownSketch, townTint } from '@/components/TownCard';
import { Button, IconButton, Segmented } from '@/components/ui';
import { EVENT_STYLE } from '@/data/eventVisuals';
import { dataSource } from '@/data/source';
import { TOWN_COVERS } from '@/data/townCovers';
import { fieldLabel } from '@/data/options';
import { CHARLOTTE, TOWNS, nearCharlotte, townById, townOf } from '@/data/towns';
import type { CommunityEvent, EventCategory, LatLng } from '@/data/types';
import { DEMO_ALLOWED } from '@/lib/appConfig';
import { useClusters } from '@/lib/cluster';
import { bestMatch, isProfessional, scoreEvent } from '@/lib/eventMatch';
import { distanceMi } from '@/lib/geo';
import { notificationState, sendLocal } from '@/lib/nearbyAlerts';
import { fmtTime } from '@/lib/time';
import { GUIDE_STARTERS, askTownGuide, type GuideAnswer } from '@/lib/townGuide';
import { useApp } from '@/state/AppState';
import { C, F, IS_DARK, R, S, T, shadow } from '@/theme';

type Cat = 'all' | EventCategory;
type When = 'any' | 'week' | 'weekend';
type Price = 'any' | 'free';
type Msg = { id: number; from: 'me' | 'guide'; text: string; ids?: string[] };

const CATS: { id: Cat; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'networking', label: 'Networking' }, { id: 'career', label: 'Career' }, { id: 'hackathon', label: 'Hackathons' },
];
const WHEN: { id: When; label: string }[] = [{ id: 'any', label: 'Any time' }, { id: 'week', label: 'This week' }, { id: 'weekend', label: 'Weekend' }];
const PRICE: { id: Price; label: string }[] = [{ id: 'any', label: 'Any price' }, { id: 'free', label: 'Free' }];

const shortDay = (t: number) => new Date(t).toLocaleDateString([], { weekday: 'short' });
const isFree = (e: CommunityEvent) => e.cost.toLowerCase().startsWith('free');
const isWeekend = (t: number) => [0, 5, 6].includes(new Date(t).getDay());

type MapKind = 'standard' | 'satellite' | 'hybrid';
const MAP_KINDS: { id: MapKind; label: string; icon: ComponentProps<typeof Ionicons>['name'] }[] = [
  { id: 'standard', label: 'Map', icon: 'map-outline' },
  { id: 'satellite', label: 'Satellite', icon: 'earth-outline' },
  { id: 'hybrid', label: 'Hybrid', icon: 'layers-outline' },
];
/** Session memory: each picked-for-you event notifies once. */
const notified = new Set<string>();

/**
 * One town: a 3D map with a swipeable card for each event underneath. Swiping the cards flies the map to that
 * event; tapping a card (or its pin) opens the event. Nearby pins group into numbered bubbles so the map stays calm.
 * In the town closest to you, the professional event that best fits your career profile is picked out and you get
 * a notification about it.
 */
export default function TownScreen() {
  const params = useLocalSearchParams<{ id: string; cat?: string; when?: string }>();
  const town = townById(params.id);
  const app = useApp();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const map = useRef<MapView>(null);
  const cards = useRef<FlatList<CommunityEvent>>(null);
  const [all, setAll] = useState<CommunityEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [cat, setCat] = useState<Cat>(CATS.some((c) => c.id === params.cat) ? (params.cat as Cat) : 'all');
  const [when, setWhen] = useState<When>(params.when === 'week' ? 'week' : 'any');
  const [price, setPrice] = useState<Price>('any');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [mapKind, setMapKind] = useState<MapKind>('standard');
  const [threeD, setThreeD] = useState(true);
  const [sel, setSel] = useState<string | null>(null);
  const [tipClosed, setTipClosed] = useState(false);
  const [region, setRegion] = useState<Region | null>(null);
  const filterCount = Number(cat !== 'all') + Number(when !== 'any') + Number(price !== 'any');
  const withDemo = app.showDemoEvents;
  const locked = app.memberLocked;
  const { eventHidden, prefs } = app;

  // Same pool as the Events tab (centered on your area when you're near Charlotte), so the list is usually cached.
  const center = nearCharlotte(app.here?.coord) ? app.here!.coord : CHARLOTTE;
  const key = `${center.latitude.toFixed(2)},${center.longitude.toFixed(2)}`;
  useEffect(() => {
    let alive = true;
    const [la, lo] = key.split(',').map(Number);
    dataSource.listEvents({ withDemo, where: { center: { latitude: la, longitude: lo }, radiusMi: 50 } }).then(
      (r) => { if (alive) { setAll(r.events); setFailed(false); } },
      () => { if (alive) setFailed(true); },
    );
    return () => { alive = false; };
  }, [key, withDemo]);

  // Professional events only, in this town, that you're allowed to see.
  const mine = useMemo(
    () => (all ?? []).filter((e) => e.end > app.now && !eventHidden(e) && (e.isDemo || !locked) && isProfessional(e) && townOf(e) === town?.id),
    [all, app.now, eventHidden, locked, town?.id],
  );
  const list = useMemo(() => {
    const week = app.now + 7 * 864e5;
    return mine.filter((e) =>
      (cat === 'all' || e.category === cat)
      && (when === 'any' || (when === 'week' ? e.start <= week : isWeekend(e.start) && e.start <= week))
      && (price === 'any' || isFree(e)),
    );
  }, [mine, cat, when, price, app.now]);
  const placed = useMemo(() => spread(list.filter((e) => !e.online && e.coordKnown !== false)), [list]);
  const placedKey = placed.map((p) => p.e.id).join(',');
  const fieldName = prefs.field ? fieldLabel(prefs.field) : undefined;
  const matches = useMemo(() => new Map(list.map((e) => [e.id, scoreEvent(e, prefs, app.now, fieldName)])), [list, prefs, app.now, fieldName]);

  // Is this the town closest to you? Then pick the best professional fit and tell you about it.
  const closest = useMemo(() => {
    if (!app.here || !nearCharlotte(app.here.coord)) return null;
    return [...TOWNS].filter((t) => t.id !== 'online').sort((a, b) => distanceMi(app.here!.coord, a.center) - distanceMi(app.here!.coord, b.center))[0]?.id ?? null;
  }, [app.here]);
  const pick = useMemo(() => (town && closest === town.id ? bestMatch(mine, prefs, app.now, fieldName) : null), [town, closest, mine, prefs, app.now, fieldName]);
  useEffect(() => {
    if (!pick || notified.has(pick.event.id)) return;
    notified.add(pick.event.id);
    const e = pick.event;
    void notificationState().then((st) => st === 'granted' && sendLocal(
      `${e.isDemo ? 'Demo · ' : ''}Picked for you in ${town?.name ?? 'your area'}`,
      `${e.title}, ${shortDay(e.start)} ${fmtTime(e.start)}. ${pick.match.reasons.slice(0, 2).join(' · ')}`,
      { eventId: e.id },
    ));
  }, [pick, town?.name]);

  // Camera: 3D by default, pitched and slightly turned. Everything framed, or one event up close.
  const camFor = (c: LatLng, spanMi: number) => {
    const meters = Math.max(0.6, spanMi) * 1609;
    return {
      center: c,
      pitch: threeD ? 58 : 0,
      heading: threeD ? 28 : 0,
      altitude: meters * 2.4,
      zoom: Math.max(10, Math.min(17, Math.log2(40075000 / (meters * 3.2)))),
    };
  };
  const frameAll = (animated = true) => {
    const cs = placed.map((p) => p.at);
    if (!cs.length || !town) return;
    const lat = cs.map((c) => c.latitude);
    const lng = cs.map((c) => c.longitude);
    const mid = { latitude: (Math.min(...lat) + Math.max(...lat)) / 2, longitude: (Math.min(...lng) + Math.max(...lng)) / 2 };
    const span = Math.max((Math.max(...lat) - Math.min(...lat)) * 69, (Math.max(...lng) - Math.min(...lng)) * 56, 1);
    map.current?.animateCamera(camFor(mid, span), { duration: animated ? 700 : 0 });
  };
  const flyTo = (e: CommunityEvent) => {
    const p = placed.find((x) => x.e.id === e.id);
    if (p) map.current?.animateCamera(camFor(p.at, 0.3), { duration: 600 });
  };
  const select = (e: CommunityEvent, from: 'pin' | 'card') => {
    setSel(e.id);
    flyTo(e);
    Haptics.selectionAsync().catch(() => {});
    if (from === 'pin') {
      const i = list.findIndex((x) => x.id === e.id);
      if (i >= 0) cards.current?.scrollToIndex({ index: i, animated: true });
    }
  };

  // New set of pins (filters changed): frame them all, start on the pick if there is one.
  useEffect(() => {
    if (!placedKey) return;
    const t = setTimeout(() => frameAll(), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placedKey, threeD]);

  const items = useMemo(() => placed.map((p) => ({ id: p.e.id, coord: p.at, e: p.e })), [placed]);
  const { clusters, expansionZoom } = useClusters(items, region, sel ? [sel] : []);

  if (!town) {
    return (
      <View style={[styles.missing, { paddingTop: insets.top + S.xl }]}>
        <Text style={T.h2}>Town not found</Text>
        <Button label="Back to events" onPress={() => router.back()} />
      </View>
    );
  }
  const tint = townTint(town.hue);
  const online = town.id === 'online';
  const cover = TOWN_COVERS[town.id];
  const open = (e: CommunityEvent) => router.push({ pathname: '/event/[id]', params: { id: e.id } });
  const cardW = Math.min(360, width - 56);
  const empty = !all ? null
    : failed ? { icon: 'cloud-offline-outline' as const, title: 'Couldn’t load events', body: 'Check your connection and open the town again.' }
    : !mine.length && locked && !withDemo ? { icon: 'lock-closed-outline' as const, title: 'Live events are locked', body: `Verify your ID to see real events${DEMO_ALLOWED ? ', or turn on demo events in Filters on the Events tab' : ''}.` }
    : !mine.length ? { icon: 'calendar-clear-outline' as const, title: `Quiet in ${town.name} for now`, body: 'New listings come in through the week. Try a nearby town meanwhile.' }
    : !list.length ? { icon: 'funnel-outline' as const, title: 'Nothing matches', body: 'Loosen a filter to see more.' }
    : null;
  const showTip = !!pick && !tipClosed && list.some((e) => e.id === pick.event.id);

  return (
    <View style={{ flex: 1, backgroundColor: online ? tint.soft : C.bg }}>
      {online ? (
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 190, paddingHorizontal: S.lg, paddingBottom: insets.bottom + S.xxl, gap: S.md }}>
          <View style={{ alignItems: 'center' }}><TownSketch town={town} events={mine} size={{ w: 220, h: 150 }} tint={tint.ink} /></View>
          {list.map((e, i) => (
            <Animated.View key={e.id} entering={FadeInDown.delay(Math.min(i, 8) * 50).duration(300)}>
              <OnlineCard e={e} reason={(matches.get(e.id)?.score ?? 0) >= 3 ? matches.get(e.id)!.reasons[0] : undefined} onPress={() => open(e)} />
            </Animated.View>
          ))}
        </ScrollView>
      ) : (
        <MapView
          ref={map}
          style={StyleSheet.absoluteFill}
          initialCamera={camFor(town.center, town.radiusMi)}
          mapType={mapKind}
          showsBuildings
          pitchEnabled
          userInterfaceStyle={IS_DARK ? 'dark' : 'light'}
          showsPointsOfInterests={false}
          toolbarEnabled={false}
          onRegionChangeComplete={setRegion}
          onPress={() => setLayersOpen(false)}
        >
          {clusters.map((c) => {
            if (c.kind === 'cluster') {
              return (
                <Marker
                  key={`c${c.id}`}
                  coordinate={c.coord}
                  tracksViewChanges={false}
                  onPress={() => map.current?.animateCamera({ center: c.coord, zoom: expansionZoom(c.id) + 0.5, altitude: 40075000 / 2 ** (expansionZoom(c.id) + 1.6) }, { duration: 500 })}
                  accessibilityLabel={`${c.count} events here. Zoom in`}
                >
                  <View style={[styles.cluster, { backgroundColor: tint.ink }]}><Text style={styles.clusterText}>{c.count}</Text></View>
                </Marker>
              );
            }
            const e = c.item.e;
            const st = EVENT_STYLE[e.category];
            const on = e.id === sel;
            const forYou = pick?.event.id === e.id;
            return (
              <Marker key={e.id} coordinate={c.item.coord} onPress={() => select(e, 'pin')} tracksViewChanges={on} anchor={{ x: 0.5, y: 0.5 }} zIndex={on ? 10 : forYou ? 5 : 1} accessibilityLabel={`${e.title}, ${shortDay(e.start)}`}>
                {on ? (
                  <View style={[styles.pinOn, { borderColor: st.solid }]}>
                    <View style={[styles.pinDate, { backgroundColor: st.solid }]}><Text style={styles.pinDay}>{new Date(e.start).getDate()}</Text></View>
                    <Text style={styles.pinTitle} numberOfLines={1}>{e.title}</Text>
                  </View>
                ) : (
                  <View style={[styles.dot, { backgroundColor: st.solid }, forYou && styles.dotForYou]}>
                    {forYou ? <Ionicons name="star" size={11} color="#FFFFFF" /> : <Text style={styles.dotDay}>{new Date(e.start).getDate()}</Text>}
                  </View>
                )}
              </Marker>
            );
          })}
        </MapView>
      )}

      {/* Floating header: back, the town, map type, the guide, and filters. */}
      <View style={[styles.top, { paddingTop: insets.top + S.sm }]} pointerEvents="box-none">
        <View style={styles.topRow}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" style={styles.round}>
            <Ionicons name="chevron-back" size={22} color={C.ink} />
          </Pressable>
          <View style={styles.titleCard}>
            {cover ? <Image source={cover.src} style={styles.titleThumb} contentFit="cover" accessible={false} /> : <View style={[styles.titleThumb, { backgroundColor: tint.ink, alignItems: 'center', justifyContent: 'center' }]}><Ionicons name={town.icon} size={18} color={C.white} /></View>}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={1}>{town.name}</Text>
              <Text style={styles.sub} numberOfLines={1}>{!all ? 'Loading…' : `${list.length} professional event${list.length === 1 ? '' : 's'}`}</Text>
            </View>
          </View>
          {!online ? (
            <Pressable onPress={() => setLayersOpen((v) => !v)} accessibilityRole="button" accessibilityLabel="Map type" style={[styles.round, layersOpen && { backgroundColor: C.ink }]}>
              <Ionicons name="layers-outline" size={20} color={layersOpen ? C.bg : C.ink} />
            </Pressable>
          ) : null}
          <Pressable onPress={() => setGuideOpen(true)} accessibilityRole="button" accessibilityLabel={`Ask the ${town.name} guide`} style={[styles.round, { backgroundColor: tint.ink }]}>
            <Ionicons name="sparkles" size={19} color={C.white} />
          </Pressable>
        </View>
        {layersOpen ? (
          <Animated.View entering={FadeInUp.duration(180)} style={styles.layers}>
            <View style={{ flexDirection: 'row', gap: S.sm }}>
              {MAP_KINDS.map((k) => {
                const on = mapKind === k.id;
                return (
                  <Pressable key={k.id} onPress={() => setMapKind(k.id)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[styles.layer, on && { borderColor: tint.ink, backgroundColor: tint.soft }]}>
                    <Ionicons name={k.icon} size={20} color={on ? tint.ink : C.ink2} />
                    <Text style={[styles.layerText, on && { color: tint.ink }]}>{k.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.layerRow}>
              <Ionicons name="cube-outline" size={18} color={C.ink2} />
              <Text style={[T.label, { flex: 1 }]}>3D view</Text>
              <Switch value={threeD} onValueChange={setThreeD} trackColor={{ true: tint.ink, false: C.line2 }} accessibilityLabel="3D view" />
            </View>
          </Animated.View>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: S.lg, gap: S.sm, paddingVertical: 4 }}>
          <Pressable onPress={() => setFiltersOpen(true)} accessibilityRole="button" accessibilityLabel={`Filters${filterCount ? `, ${filterCount} on` : ''}`} style={[styles.chip, filterCount ? { backgroundColor: tint.ink } : null]}>
            <Ionicons name="options-outline" size={16} color={filterCount ? C.white : C.ink} />
            <Text style={[styles.chipText, filterCount ? { color: C.white } : null]}>Filters{filterCount ? ` · ${filterCount}` : ''}</Text>
          </Pressable>
          {CATS.map((c) => {
            const on = cat === c.id;
            return (
              <Pressable key={c.id} onPress={() => setCat(c.id)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, on && { backgroundColor: C.ink }]}>
                <Text style={[styles.chipText, on && { color: C.bg }]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {showTip && pick ? (
          <Animated.View entering={FadeInUp.delay(400).duration(300)} style={[styles.tip, { borderLeftColor: C.warm }]}>
            <Ionicons name="star" size={18} color={C.warm} />
            <Pressable onPress={() => (online ? open(pick.event) : select(pick.event, 'pin'))} accessibilityRole="button" accessibilityLabel={`Picked for you: ${pick.event.title}. Show it`} style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.tipKicker}>PICKED FOR YOU NEARBY</Text>
              <Text style={styles.tipTitle} numberOfLines={1}>{pick.event.title}</Text>
              <Text style={styles.sub} numberOfLines={1}>{pick.match.reasons.slice(0, 2).join(' · ')}</Text>
            </Pressable>
            <Pressable onPress={() => setTipClosed(true)} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={10}>
              <Ionicons name="close" size={18} color={C.ink3} />
            </Pressable>
          </Animated.View>
        ) : null}
      </View>

      {!all && !failed ? <ActivityIndicator color={tint.ink} style={styles.loading} accessibilityLabel="Loading events" /> : null}
      {empty ? (
        <Animated.View entering={FadeInUp.duration(260)} style={[styles.emptyCard, { bottom: insets.bottom + S.lg }]}>
          <Ionicons name={empty.icon} size={24} color={C.ink3} />
          <View style={{ flex: 1 }}>
            <Text style={T.label}>{empty.title}</Text>
            <Text style={T.small}>{empty.body}</Text>
          </View>
        </Animated.View>
      ) : null}

      {/* One card per event, swipe to move around the map, tap to open. */}
      {!online && list.length ? (
        <View style={[styles.deck, { bottom: insets.bottom + S.md }]} pointerEvents="box-none">
          <FlatList
            ref={cards}
            data={list}
            keyExtractor={(e) => e.id}
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={cardW + S.sm}
            decelerationRate="fast"
            contentContainerStyle={{ paddingHorizontal: (width - cardW) / 2, gap: S.sm }}
            getItemLayout={(_, index) => ({ length: cardW + S.sm, offset: (cardW + S.sm) * index, index })}
            onMomentumScrollEnd={(ev) => {
              const i = Math.round(ev.nativeEvent.contentOffset.x / (cardW + S.sm));
              const e = list[Math.max(0, Math.min(list.length - 1, i))];
              if (e && e.id !== sel) select(e, 'card');
            }}
            renderItem={({ item: e, index }) => {
              const st = EVENT_STYLE[e.category];
              const m = matches.get(e.id);
              const forYou = pick?.event.id === e.id || (m?.score ?? 0) >= 4;
              return (
                <Pressable onPress={() => open(e)} accessibilityRole="button" accessibilityLabel={`${e.title}, ${shortDay(e.start)} ${fmtTime(e.start)}. Opens the event`} style={({ pressed }) => [styles.card, { width: cardW }, e.id === sel && { borderColor: st.solid }, pressed && { transform: [{ scale: 0.98 }] }]}>
                  <EventImage e={e} size="small" style={styles.cardImg} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[styles.kind, { color: st.solid }]}>{st.label.toUpperCase()}</Text>
                      {forYou ? <Text style={[styles.kind, { color: C.warm }]}>★ FOR YOU</Text> : null}
                      <View style={{ flex: 1 }} />
                      <Text style={styles.count}>{index + 1}/{list.length}</Text>
                    </View>
                    <Text style={styles.cardTitle} numberOfLines={2}>{e.title}</Text>
                    <Text style={styles.meta} numberOfLines={1}>{shortDay(e.start)} {fmtTime(e.start)} · {isFree(e) ? 'Free' : e.cost}{e.isDemo ? ' · Demo' : ''}</Text>
                    {forYou && m?.reasons[0] ? <Text style={[styles.meta, { color: C.warm }]} numberOfLines={1}>{m.reasons[0]}</Text> : <Text style={styles.meta} numberOfLines={1}>{e.venue || e.areaName}</Text>}
                  </View>
                </Pressable>
              );
            }}
          />
        </View>
      ) : null}

      <FiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        cat={cat} setCat={setCat} when={when} setWhen={setWhen} price={price} setPrice={setPrice}
        count={list.length}
        bottom={insets.bottom}
      />
      <GuideSheet
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        townName={town.name}
        tint={tint.ink}
        events={mine}
        onPick={(e) => { setGuideOpen(false); open(e); }}
        bottom={insets.bottom}
      />
    </View>
  );
}

/** Events at the same spot would hide each other: fan duplicates out in a small circle around the venue. */
function spread(es: CommunityEvent[]): { e: CommunityEvent; at: { latitude: number; longitude: number } }[] {
  const seen = new Map<string, number>();
  return es.map((e) => {
    const k = `${e.coord.latitude.toFixed(3)},${e.coord.longitude.toFixed(3)}`;
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    if (!n) return { e, at: e.coord };
    const a = n * 2.1;
    return { e, at: { latitude: e.coord.latitude + Math.sin(a) * 0.0012 * Math.ceil(n / 3), longitude: e.coord.longitude + Math.cos(a) * 0.0015 * Math.ceil(n / 3) } };
  });
}

function OnlineCard({ e, reason, onPress }: { e: CommunityEvent; reason?: string; onPress: () => void }) {
  const st = EVENT_STYLE[e.category];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${e.title}, ${shortDay(e.start)} ${fmtTime(e.start)}`} style={({ pressed }) => [styles.onlineCard, pressed && { transform: [{ scale: 0.98 }] }]}>
      <EventImage e={e} size="small" style={styles.onlineImg} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[styles.kind, { color: st.solid }]}>{st.label.toUpperCase()}{e.isDemo ? ' · DEMO' : ''}</Text>
        <Text style={styles.onlineTitle} numberOfLines={2}>{e.title}</Text>
        <Text style={styles.meta} numberOfLines={1}>{shortDay(e.start)} {fmtTime(e.start)} · {isFree(e) ? 'Free' : e.cost}</Text>
        {reason ? <Text style={[styles.meta, { color: C.warm }]} numberOfLines={1}>★ {reason}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={C.ink3} />
    </Pressable>
  );
}

function FiltersSheet(p: {
  open: boolean; onClose: () => void; count: number; bottom: number;
  cat: Cat; setCat: (c: Cat) => void; when: When; setWhen: (w: When) => void; price: Price; setPrice: (p: Price) => void;
}) {
  return (
    <Modal visible={p.open} transparent animationType="slide" onRequestClose={p.onClose}>
      <Pressable style={styles.scrim} onPress={p.onClose} accessibilityLabel="Close filters" />
      <View style={[styles.sheet, { paddingBottom: p.bottom + S.md }]}>
        <View style={styles.sheetHead}>
          <Text style={T.h2} accessibilityRole="header">Filters</Text>
          <IconButton icon="close" label="Close filters" onPress={p.onClose} />
        </View>
        <View style={{ gap: S.xl, paddingBottom: S.lg }}>
          <View style={{ gap: S.sm }}><Text style={styles.sheetLabel}>Type</Text><Segmented wrap label="Event type" options={CATS} value={p.cat} onChange={p.setCat} /></View>
          <View style={{ gap: S.sm }}><Text style={styles.sheetLabel}>When</Text><Segmented label="When" options={WHEN} value={p.when} onChange={p.setWhen} /></View>
          <View style={{ gap: S.sm }}><Text style={styles.sheetLabel}>Price</Text><Segmented label="Price" options={PRICE} value={p.price} onChange={p.setPrice} /></View>
        </View>
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          <Button label="Reset" variant="secondary" onPress={() => { p.setCat('all'); p.setWhen('any'); p.setPrice('any'); }} style={{ flex: 1 }} />
          <Button label={`Show ${p.count} event${p.count === 1 ? '' : 's'}`} onPress={p.onClose} style={{ flex: 2 }} />
        </View>
      </View>
    </Modal>
  );
}

/** A small chat with the town guide. Answers come with event cards; tapping one shows it on the map. */
function GuideSheet({ open, onClose, townName, tint, events, onPick, bottom }: {
  open: boolean; onClose: () => void; townName: string; tint: string; events: CommunityEvent[]; onPick: (e: CommunityEvent) => void; bottom: number;
}) {
  const app = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const next = useRef(0);
  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setText('');
    setMsgs((m) => [...m, { id: next.current++, from: 'me', text: question }]);
    setBusy(true);
    let a: GuideAnswer;
    try {
      a = await askTownGuide(question, { town: townName, events, now: app.now, here: app.here?.coord ?? null, field: app.prefs.field || null });
    } catch {
      a = { text: 'Sorry, I couldn’t answer that just now. Try one of the suggestions.', ids: [], source: 'built-in' };
    }
    setMsgs((m) => [...m, { id: next.current++, from: 'guide', text: a.text, ids: a.ids }]);
    setBusy(false);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
  };
  const byId = (id: string) => events.find((e) => e.id === id);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close the guide" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, styles.guide, { paddingBottom: bottom + S.md }]}>
          <View style={styles.sheetHead}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flex: 1 }}>
              <View style={[styles.guideIcon, { backgroundColor: tint }]}><Ionicons name="sparkles" size={16} color={C.white} /></View>
              <View style={{ flex: 1 }}>
                <Text style={T.h3} accessibilityRole="header">{townName} guide</Text>
                <Text style={T.small}>Ask what’s on, what’s free, what’s close</Text>
              </View>
            </View>
            <IconButton icon="close" label="Close the guide" onPress={onClose} />
          </View>
          <ScrollView ref={scroll} style={{ maxHeight: 360 }} contentContainerStyle={{ gap: S.md, paddingBottom: S.sm }} keyboardShouldPersistTaps="handled">
            {!msgs.length ? (
              <Text style={[T.muted, { marginTop: S.xs }]}>Hi! I know every event listed in {townName}. Where should we start?</Text>
            ) : null}
            {msgs.map((m) => (
              <Animated.View key={m.id} entering={FadeInDown.duration(220)} style={m.from === 'me' ? styles.me : styles.them}>
                <View style={[styles.bubble, m.from === 'me' ? { backgroundColor: tint, alignSelf: 'flex-end' } : { backgroundColor: C.bg }]}>
                  <Text style={[styles.bubbleText, m.from === 'me' && { color: C.white }]}>{m.text}</Text>
                </View>
                {m.ids?.map((id) => {
                  const e = byId(id);
                  if (!e) return null;
                  const st = EVENT_STYLE[e.category];
                  return (
                    <Pressable key={id} onPress={() => onPick(e)} accessibilityRole="button" accessibilityLabel={`${e.title}. Show it`} style={({ pressed }) => [styles.pick, pressed && { opacity: 0.7 }]}>
                      <View style={[styles.pickDot, { backgroundColor: st.solid }]} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.pickTitle} numberOfLines={1}>{e.title}</Text>
                        <Text style={styles.meta} numberOfLines={1}>{shortDay(e.start)} {fmtTime(e.start)} · {isFree(e) ? 'Free' : e.cost}</Text>
                      </View>
                      <Ionicons name={e.online ? 'open-outline' : 'location-outline'} size={18} color={st.solid} />
                    </Pressable>
                  );
                })}
              </Animated.View>
            ))}
            {busy ? <ActivityIndicator color={tint} style={{ alignSelf: 'flex-start' }} accessibilityLabel="Thinking" /> : null}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: S.sm, paddingVertical: S.sm }}>
            {GUIDE_STARTERS.map((q) => (
              <Pressable key={q} onPress={() => ask(q)} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.chip, pressed && { opacity: 0.7 }]}>
                <Text style={styles.chipText}>{q}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={`Ask about ${townName}…`}
              placeholderTextColor={C.ink3}
              style={styles.input}
              onSubmitEditing={() => ask(text)}
              returnKeyType="send"
              maxLength={300}
              accessibilityLabel="Your question"
            />
            <Pressable onPress={() => ask(text)} disabled={!text.trim() || busy} accessibilityRole="button" accessibilityLabel="Ask" style={[styles.send, { backgroundColor: text.trim() ? tint : C.bg2 }]}>
              <Ionicons name="arrow-up" size={20} color={text.trim() ? C.white : C.ink3} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, alignItems: 'center', gap: S.md, backgroundColor: C.bg },
  top: { position: 'absolute', left: 0, right: 0, top: 0, gap: S.sm },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm, paddingHorizontal: S.lg },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', ...shadow },
  titleCard: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: S.sm, padding: 6, paddingRight: S.md, borderRadius: 22, backgroundColor: C.surface, ...shadow },
  titleThumb: { width: 36, height: 36, borderRadius: 18 },
  title: { fontFamily: F.displaySemi, fontSize: 17, lineHeight: 21, color: C.ink },
  sub: { fontSize: 12, color: C.ink3 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: C.surface, ...shadow },
  chipText: { fontSize: 14, fontWeight: '600', color: C.ink },
  dot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2.5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...shadow },
  dotForYou: { width: 30, height: 30, borderRadius: 15, borderColor: '#F2A570' },
  dotDay: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  pinOn: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 200, paddingLeft: 3, paddingRight: 12, height: 36, borderRadius: 18, borderWidth: 2.5, backgroundColor: C.surface, ...shadow },
  pinDate: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  pinDay: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  pinTitle: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: C.ink },
  cluster: { minWidth: 38, height: 38, borderRadius: 19, paddingHorizontal: 8, borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...shadow },
  clusterText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  layers: { marginHorizontal: S.lg, padding: S.md, gap: S.md, borderRadius: R.lg + 4, backgroundColor: C.surface, ...shadow },
  layer: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: S.sm, borderRadius: R.lg, borderWidth: 1.5, borderColor: C.line },
  layerText: { fontSize: 13, fontWeight: '600', color: C.ink2 },
  layerRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
  tip: { flexDirection: 'row', alignItems: 'center', gap: S.sm, marginHorizontal: S.lg, padding: S.md, borderRadius: R.lg + 2, borderLeftWidth: 4, backgroundColor: C.surface, ...shadow },
  tipKicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1, color: C.warm },
  tipTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  deck: { position: 'absolute', left: 0, right: 0 },
  card: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.sm, paddingRight: S.md, borderRadius: R.lg + 6, borderWidth: 2, borderColor: 'transparent', backgroundColor: C.surface, ...shadow },
  cardImg: { width: 76, height: 76, borderRadius: 16 },
  cardTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: C.ink },
  count: { fontSize: 11, color: C.ink3, fontWeight: '600' },
  loading: { position: 'absolute', alignSelf: 'center', top: '50%' },
  emptyCard: { position: 'absolute', left: S.lg, right: S.lg, flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: R.lg + 2, backgroundColor: C.surface, ...shadow },
  onlineCard: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.sm, paddingRight: S.md, borderRadius: R.lg + 4, backgroundColor: C.surface },
  onlineImg: { width: 64, height: 64, borderRadius: 14 },
  onlineTitle: { fontSize: 16, lineHeight: 21, fontWeight: '600', color: C.ink },
  kind: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  meta: { fontSize: 13, lineHeight: 18, color: C.ink3 },
  fabWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  fab: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, height: 52, borderRadius: 26, ...shadow },
  fabText: { color: C.white, fontSize: 16, fontWeight: '700' },
  scrim: { flex: 1, backgroundColor: C.scrim },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: S.lg, gap: S.md },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: C.ink3, textTransform: 'uppercase' },
  guide: { gap: S.sm },
  guideIcon: { width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  me: { alignItems: 'flex-end' },
  them: { alignItems: 'stretch', gap: 6 },
  bubble: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, alignSelf: 'flex-start' },
  bubbleText: { fontSize: 15, lineHeight: 21, color: C.ink },
  pick: { flexDirection: 'row', alignItems: 'center', gap: S.sm, paddingVertical: 10, paddingHorizontal: S.md, borderRadius: R.lg, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: C.line },
  pickDot: { width: 8, height: 8, borderRadius: 4 },
  pickTitle: { fontSize: 15, fontWeight: '600', color: C.ink },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
  input: { flex: 1, minHeight: 46, borderRadius: 23, paddingHorizontal: S.md, fontSize: 16, color: C.ink, backgroundColor: C.bg },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
});
