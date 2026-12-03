import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { AVAILABILITY, CHALLENGES, DIETS, FIELDS, FOODS, GOALS, MEET_MODES, TRAITS } from '@/data/options';
import type { AvailabilityId } from '@/data/types';
import { useApp } from '@/state/AppState';
import { C, F, R, S, T } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
const AVAIL_ICON: Record<AvailabilityId, IconName> = { today: 'flash-outline', week: 'calendar-outline', evenings: 'moon-outline', weekends: 'sunny-outline' };

/** Your preferences as a picture of what you're after, not a list of fields. Edits go through onboarding's editor. */
export function PreferencesView() {
  const app = useApp();
  const { prefs } = app;
  const reduced = useReducedMotion();
  const field = FIELDS.find((f) => f.id === prefs.field);
  const from = FIELDS.find((f) => f.id === prefs.fromField);
  const enter = (i: number) => (reduced ? undefined : FadeInDown.delay(i * 60).duration(300));
  const edit = () => router.push({ pathname: '/onboarding', params: { edit: 'prefs' } });
  const toggleAvail = (id: AvailabilityId) =>
    app.setPrefs({ availability: prefs.availability.includes(id) ? prefs.availability.filter((x) => x !== id) : [...prefs.availability, id] });
  const meet = MEET_MODES.find((m) => m.id === prefs.meetMode);

  return (
    <View style={{ gap: S.xl }}>
      {/* Hero: the field you're growing in. */}
      <Animated.View entering={enter(0)} style={styles.hero}>
        <View style={styles.heroIcon}><Ionicons name={field?.icon ?? 'help-outline'} size={30} color={C.white} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.heroKicker}>GROWING IN</Text>
          <Text style={styles.heroTitle}>{field?.label ?? 'Pick a field'}</Text>
          {from ? <Text style={styles.heroFrom}>coming from {from.label}</Text> : null}
        </View>
        <Pressable onPress={edit} accessibilityRole="button" accessibilityLabel="Edit preferences" hitSlop={10} style={styles.editBtn}>
          <Ionicons name="create-outline" size={18} color={C.accent} />
        </Pressable>
      </Animated.View>

      <Group title="Looking for" i={1} enter={enter}>
        <View style={styles.tiles}>
          {GOALS.filter((g) => g.id !== 'other').map((g) => {
            const on = prefs.goals.includes(g.id);
            return (
              <View key={g.id} style={[styles.tile, on ? styles.tileOn : styles.tileOff]}>
                <Ionicons name={g.icon} size={22} color={on ? C.accent : C.ink3} />
                <Text style={[styles.tileText, !on && { color: C.ink3 }]} numberOfLines={2}>{g.label}</Text>
              </View>
            );
          })}
        </View>
        {prefs.goals.includes('other') && prefs.goalOther ? <Text style={T.small}>Also: {prefs.goalOther}</Text> : null}
      </Group>

      {prefs.challenges.length ? (
        <Group title="What’s in my way" i={2} enter={enter}>
          {CHALLENGES.filter((c) => prefs.challenges.includes(c.id)).map((c) => (
            <View key={c.id} style={styles.line}>
              <View style={[styles.dotIcon, { backgroundColor: C.warmSoft }]}><Ionicons name={c.icon} size={16} color={C.warm} /></View>
              <Text style={styles.lineText}>{c.label}</Text>
            </View>
          ))}
        </Group>
      ) : null}

      {prefs.wantTraits.length ? (
        <Group title="I click with" i={3} enter={enter}>
          <View style={styles.wrap}>
            {TRAITS.filter((t) => prefs.wantTraits.includes(t.id)).map((t) => (
              <View key={t.id} style={styles.pill}><Ionicons name={t.icon} size={14} color={C.accent} /><Text style={styles.pillText}>{t.label}</Text></View>
            ))}
          </View>
        </Group>
      ) : null}

      {prefs.interests.length || prefs.skills.length ? (
        <Group title="Interests and skills" i={4} enter={enter}>
          <View style={styles.wrap}>
            {prefs.interests.map((x) => <View key={`i-${x}`} style={styles.pill}><Text style={styles.pillText}>{x}</Text></View>)}
            {prefs.skills.map((x) => <View key={`s-${x}`} style={[styles.pill, styles.pillAlt]}><Text style={[styles.pillText, { color: C.ink2 }]}>{x}</Text></View>)}
          </View>
        </Group>
      ) : null}

      <Group title="When I’m free" i={5} enter={enter}>
        <View style={styles.tiles}>
          {AVAILABILITY.map((a) => {
            const on = prefs.availability.includes(a.id);
            return (
              <Pressable key={a.id} onPress={() => toggleAvail(a.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={({ pressed }) => [styles.tile, on ? styles.tileOn : styles.tileOff, pressed && { transform: [{ scale: 0.96 }] }]}>
                <Ionicons name={AVAIL_ICON[a.id] ?? 'time-outline'} size={22} color={on ? C.accent : C.ink3} />
                <Text style={[styles.tileText, !on && { color: C.ink3 }]}>{a.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Group>

      <Group title="Meeting up" i={6} enter={enter}>
        <View style={styles.meetRow}>
          <Stat icon={meet?.icon ?? 'people-outline'} big={meet?.label ?? 'Either'} small="how" />
          <Stat icon="navigate-outline" big={`${prefs.travelMi} mi`} small="how far" />
          <Stat icon="language-outline" big={`${prefs.languages.length}`} small={prefs.languages.slice(0, 2).join(', ') || 'languages'} />
        </View>
      </Group>

      {prefs.foods.length || prefs.diet.length ? (
        <Group title="Food & drink" i={7} enter={enter}>
          <View style={styles.wrap}>
            {FOODS.filter((f) => prefs.foods.includes(f.id)).map((f) => (
              <View key={f.id} style={styles.food}>
                <View style={[styles.dotIcon, { backgroundColor: C.warmSoft, width: 44, height: 44, borderRadius: 22 }]}><Ionicons name={f.icon} size={20} color={C.warm} /></View>
                <Text style={styles.foodText} numberOfLines={1}>{f.label}</Text>
              </View>
            ))}
          </View>
          {prefs.diet.length ? <Text style={T.small}>{DIETS.filter((d) => prefs.diet.includes(d.id)).map((d) => d.label).join(' · ')}</Text> : null}
        </Group>
      ) : null}

      <Pressable onPress={edit} accessibilityRole="button" style={({ pressed }) => [styles.editAll, pressed && { opacity: 0.6 }]}>
        <Text style={styles.editAllText}>Edit preferences</Text>
        <Ionicons name="arrow-forward" size={16} color={C.accent} />
      </Pressable>
    </View>
  );
}

function Group({ title, i, enter, children }: { title: string; i: number; enter: (i: number) => ReturnType<typeof FadeInDown.delay> | undefined; children: ReactNode }) {
  return (
    <Animated.View entering={enter(i)} style={{ gap: S.sm }}>
      <Text style={styles.groupTitle}>{title}</Text>
      {children}
    </Animated.View>
  );
}

function Stat({ icon, big, small }: { icon: IconName; big: string; small: string }) {
  return (
    <View style={styles.stat}>
      <Ionicons name={icon} size={20} color={C.accent} />
      <Text style={styles.statBig} numberOfLines={1}>{big}</Text>
      <Text style={styles.statSmall} numberOfLines={1}>{small}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.lg, borderRadius: R.lg + 4, backgroundColor: C.accentSoft },
  heroIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-4deg' }] },
  heroKicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: C.accent },
  heroTitle: { fontFamily: F.display, fontSize: 22, lineHeight: 27, color: C.ink },
  heroFrom: { fontSize: 13, color: C.ink2, fontStyle: 'italic' },
  editBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' },
  groupTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: C.ink3, textTransform: 'uppercase' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  tile: { width: '31.5%', minHeight: 84, padding: S.sm, borderRadius: R.lg, alignItems: 'center', justifyContent: 'center', gap: 6 },
  tileOn: { backgroundColor: C.accentSoft },
  tileOff: { backgroundColor: C.bg2, opacity: 0.75 },
  tileText: { fontSize: 13, lineHeight: 17, fontWeight: '600', color: C.ink, textAlign: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: S.md },
  lineText: { flex: 1, fontSize: 15, lineHeight: 21, color: C.ink },
  dotIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: C.accentSoft },
  pillAlt: { backgroundColor: C.bg2 },
  pillText: { fontSize: 14, fontWeight: '600', color: C.accent },
  meetRow: { flexDirection: 'row', gap: S.sm },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: S.md, borderRadius: R.lg, backgroundColor: C.bg },
  statBig: { fontFamily: F.displaySemi, fontSize: 17, color: C.ink },
  statSmall: { fontSize: 12, color: C.ink3 },
  food: { alignItems: 'center', gap: 4, width: 72 },
  foodText: { fontSize: 12, color: C.ink2, textAlign: 'center' },
  editAll: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', minHeight: 44 },
  editAllText: { fontSize: 15, fontWeight: '600', color: C.accent },
});
