import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, ZoomIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { C } from '@/theme';
import { Avatar } from './ui';

type Seat = { name: string; uri?: string | null; you?: boolean };

/** An open seat that gently breathes, inviting someone to sit. */
function OpenSeat({ size, tint, live }: { size: number; tint: string; live: boolean }) {
  const s = useSharedValue(1);
  useEffect(() => {
    if (live) s.value = withRepeat(withSequence(withTiming(1.08, { duration: 900 }), withTiming(1, { duration: 900 })), -1, false);
  }, [live, s]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View style={[styles.open, st, { width: size - 4, height: size - 4, borderRadius: (size - 4) / 2, borderColor: tint }]}>
      <Ionicons name="add" size={Math.round(size * 0.36)} color={tint} />
    </Animated.View>
  );
}

/**
 * People as portraits around a shared table; open seats are dashed, breathing circles. With `live`, a dashed ring
 * turns slowly around the table. Seats fill clockwise from the top. Motion stops when Reduce Motion is on.
 */
export function RoundTable({ seats, people, size = 220, icon = 'cafe-outline', animate = true, live = false, tint = C.accent, tableColor = C.accentSoft }: {
  seats: number;
  people: Seat[];
  size?: number;
  icon?: ComponentProps<typeof Ionicons>['name'];
  animate?: boolean;
  live?: boolean;
  tint?: string;
  tableColor?: string;
}) {
  const reduced = useReducedMotion();
  const moving = live && !reduced;
  const avatar = Math.round(size * 0.24);
  const table = size - avatar * 1.35;
  const r = size / 2 - avatar / 2;
  const spin = useSharedValue(0);
  useEffect(() => {
    if (moving) spin.value = withRepeat(withTiming(360, { duration: 24000, easing: Easing.linear }), -1, false);
  }, [moving, spin]);
  const ring = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  const ringSize = table + avatar * 0.55;
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      {live ? (
        <Animated.View style={[styles.ring, ring, { width: ringSize, height: ringSize, borderRadius: ringSize / 2, left: (size - ringSize) / 2, top: (size - ringSize) / 2, borderColor: tint }]} />
      ) : null}
      <View style={[styles.table, { width: table, height: table, borderRadius: table / 2, left: (size - table) / 2, top: (size - table) / 2, backgroundColor: tableColor }]}>
        <Ionicons name={icon} size={Math.round(table * 0.28)} color={tint} />
      </View>
      {Array.from({ length: seats }, (_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / seats;
        const left = size / 2 + r * Math.cos(a) - avatar / 2;
        const top = size / 2 + r * Math.sin(a) - avatar / 2;
        const person = people[i];
        return (
          <Animated.View
            key={i}
            entering={animate && !reduced ? ZoomIn.delay(80 + i * 70).duration(260) : undefined}
            style={[styles.seat, { left, top, width: avatar, height: avatar, borderRadius: avatar / 2 }]}
          >
            {person ? <Avatar name={person.name} uri={person.uri} size={avatar} ring={person.you} /> : <OpenSeat size={avatar} tint={tint} live={moving} />}
          </Animated.View>
        );
      })}
    </View>
  );
}

/** Filled and open seats as a row of dots. */
export function SeatDots({ seats, taken, tint = C.accent }: { seats: number; taken: number; tint?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`${taken} of ${seats} seats taken`}>
      {Array.from({ length: seats }, (_, i) => (
        <View key={i} style={[styles.dot, i < taken ? { backgroundColor: tint } : { borderColor: tint, borderWidth: 1.5 }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  table: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1.5, borderStyle: 'dashed', opacity: 0.5 },
  seat: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  open: { borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
});
