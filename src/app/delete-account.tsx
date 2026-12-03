import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Note } from '@/components/ui';
import { useApp } from '@/state/AppState';
import { CONTACT_LINE } from '@/legal/config';
import { C, R, S, T } from '@/theme';

const MESSAGES: Record<string, string> = {
  wrong_password: 'That password isn’t right.',
  confirm: 'Type DELETE to confirm.',
  rate_limited: 'Too many tries. Wait a few minutes and try again.',
  stripe_failed: 'We couldn’t finish removing your ID check yet, so your account is still here. Some steps may already be done. Try again in a few minutes.',
  stripe_incomplete: 'We couldn’t confirm all of your ID checks yet, so your account is still here. Try again in a few minutes.',
  stripe_context: `We couldn’t safely confirm your ID check with our verification provider, so your account is still here. Email ${CONTACT_LINE} and we will finish this by hand.`,
  stripe_unredactable: `One of your ID checks can’t be removed automatically, so your account is still here. Email ${CONTACT_LINE} and we will sort it out with our verification provider.`,
  photos_failed: 'We couldn’t remove your photos yet, so your account is still here. Try again.',
  audit_failed: 'Something went wrong while removing your records, so your account is still here. Try again.',
  delete_failed: 'We couldn’t remove your sign-in yet, so your account is still here. Try again.',
  db_error: 'Something went wrong on our side, so your account is still here. Try again.',
};

/** Re-authenticates with the password, requires a typed confirmation, then deletes server-side. */
export default function DeleteAccount() {
  const app = useApp();
  const insets = useSafeAreaInsets();
  const [pw, setPw] = useState('');
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ready = pw.length > 0 && word.trim() === 'DELETE';

  const go = async () => {
    if (busy || !ready) return;
    setBusy(true);
    setErr('');
    try {
      await app.deleteAccount(pw);
      router.replace('/onboarding');
    } catch (e) {
      setErr(MESSAGES[e instanceof Error ? e.message : ''] ?? 'We couldn’t delete your account, so it is still here. Try again, or email us.');
      setBusy(false);
    }
  };

  const input = { minHeight: 50, borderWidth: 1, borderColor: C.line2, borderRadius: R.md, paddingHorizontal: S.md, fontSize: 16, color: C.ink, backgroundColor: C.surface } as const;
  return (
    <>
      <Stack.Screen options={{ title: 'Delete my account' }} />
      <ScrollView automaticallyAdjustKeyboardInsets style={{ backgroundColor: C.bg }} contentContainerStyle={{ padding: S.lg, paddingBottom: insets.bottom + S.xxl, gap: S.lg }} keyboardShouldPersistTaps="handled">
        <Text style={T.title} accessibilityRole="header">Delete your account</Text>
        <Text style={T.body}>This is permanent and can’t be undone. We will delete:</Text>
        <View style={{ gap: S.xs }}>
          {['Your profile, photo, experience and settings', 'Your connection requests and messages, including the ones the other person sees', 'Your blocks, mutes and reports you filed', 'Your location check-in and nearby-alert settings', 'Your sign-in. We also ask Stripe to redact your ID check (Stripe finishes that on its own schedule)'].map((t) => (
            <Text key={t} style={T.muted}>• {t}</Text>
          ))}
        </View>
        <Note icon="information-circle-outline">What can remain: backups until they expire, limited records we must keep for legal or safety reasons, and anything Stripe must retain under its own policy. Audit-log entries are kept without your ID.</Note>
        <View style={{ gap: 6 }}>
          <Text style={T.label}>Your password</Text>
          <TextInput value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" style={input} accessibilityLabel="Your password" />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={T.label}>Type DELETE to confirm</Text>
          <TextInput value={word} onChangeText={setWord} autoCapitalize="characters" autoCorrect={false} style={input} accessibilityLabel="Type DELETE to confirm" />
        </View>
        {err ? <Text style={{ color: C.bad, fontWeight: '600', fontSize: 15 }} accessibilityRole="alert">{err}</Text> : null}
        <Button label={busy ? 'Deleting…' : 'Permanently delete my account'} variant="danger" disabled={!ready || busy} onPress={go} />
        <Button label="Cancel" variant="quiet" onPress={() => router.back()} />
      </ScrollView>
    </>
  );
}
