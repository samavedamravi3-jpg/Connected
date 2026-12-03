import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { Button } from '@/components/ui';
import type { IdStatus } from '@/lib/idStatus';
import { useApp } from '@/state/AppState';
import { C, F, S, T } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** True while a real-member feature should stay locked: a real build, and no live ID check yet. */
export function useFeatureLocked(): boolean {
  const app = useApp();
  return app.memberLocked && app.idStatus !== 'verified';
}

const NEXT: Record<Exclude<IdStatus, 'verified'>, { line: string; button: string }> = {
  unverified: { line: 'Verify your ID with a government photo ID and a selfie to unlock it.', button: 'Verify your ID' },
  canceled: { line: 'Verify your ID with a government photo ID and a selfie to unlock it.', button: 'Verify your ID' },
  started: { line: 'You started your ID check. Finish it to unlock this.', button: 'Continue verification' },
  pending: { line: 'Stripe is checking your ID. This usually takes a few minutes.', button: 'Check status' },
  rejected: { line: 'Your last ID check didn’t go through. Try again to unlock this.', button: 'Try again' },
  test_verified: { line: 'A test result doesn’t unlock Connected. Only a live ID check does.', button: 'See details' },
};

/**
 * A whole feature, shown but locked until you're a verified member. The database enforces the same rule;
 * this says what the feature is and the one step to unlock it.
 */
export function FeatureLock({ icon, title, blurb }: { icon: IconName; title: string; blurb: string }) {
  const app = useApp();
  const reduced = useReducedMotion();
  const guest = !app.session;
  const next = guest
    ? { line: 'Create an account and verify your ID to unlock it.', button: 'Create an account' }
    : NEXT[app.idStatus === 'verified' ? 'unverified' : app.idStatus];
  return (
    <Animated.View entering={reduced ? undefined : FadeInDown.duration(320)} style={styles.wrap} accessibilityRole="summary">
      <View style={styles.badge}>
        <Ionicons name={icon} size={34} color={C.accent} />
        <View style={styles.lock}><Ionicons name="lock-closed" size={14} color={C.white} /></View>
      </View>
      <Text style={styles.title}>Verify to unlock {title}</Text>
      <Text style={[T.body, styles.center, { color: C.ink2 }]}>{blurb}</Text>
      <Text style={[T.small, styles.center]}>{next.line}</Text>
      <Button
        label={next.button}
        icon={guest ? 'person-add-outline' : 'shield-checkmark-outline'}
        onPress={() => (guest ? router.push({ pathname: '/onboarding', params: { edit: 'account' } }) : router.push('/verify-id'))}
        style={{ alignSelf: 'stretch', marginTop: S.sm }}
      />
      <Text style={[T.small, styles.center]}>Only verified members can see or join, which keeps it safe for everyone.</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: S.sm, paddingHorizontal: S.xl, paddingVertical: S.xxl },
  badge: { width: 84, height: 84, borderRadius: 42, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: S.sm },
  lock: { position: 'absolute', right: 0, bottom: 0, width: 28, height: 28, borderRadius: 14, backgroundColor: C.accent, borderWidth: 3, borderColor: C.surface, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: F.display, fontSize: 24, lineHeight: 30, color: C.ink, textAlign: 'center' },
  center: { textAlign: 'center' },
});
