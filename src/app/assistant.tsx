import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/ui';
import { dataSource } from '@/data/source';
import type { Person } from '@/data/types';
import { builtInReply, type AssistantAction, type AssistantContext, type AssistantMsg } from '@/lib/assistant';
import { closeToMap } from '@/lib/closeScreen';
import { allowedNow } from '@/lib/guard';
import { noPeople, peopleAccess } from '@/lib/discovery';
import { firstName, matchStrength } from '@/lib/match';
import { useKeyboardOpen } from '@/lib/useKeyboardOpen';
import { useApp } from '@/state/AppState';
import { C, R, S, T } from '@/theme';

const QUICK_STARTS = [
  { label: 'Find people', question: 'Who should I connect with?' },
  { label: 'Draft a message', question: 'Help me write a first message' },
  { label: 'App help', question: 'What can you help me with in this app?' },
];

export default function AssistantScreen() {
  const app = useApp();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<AssistantMsg>>(null);
  const who = app.session?.userId ?? '';
  const [loaded, setLoaded] = useState<{ who: string; people: Person[]; failed: boolean } | null>(null);
  // Another account's answer is never used.
  const mine = loaded?.who === who ? loaded : null;
  const people = useMemo(() => mine?.people ?? [], [mine]);
  const load = !mine ? 'loading' : mine.failed ? 'failed' : 'ok';
  const [text, setText] = useState('');
  const keyboardOpen = useKeyboardOpen();
  const [msgs, setMsgs] = useState<AssistantMsg[]>([]);
  const nextId = useRef(0);
  // Bumped after a failed load, so the next question tries again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    // App help still works if members cannot be loaded; recommendations then say so.
    dataSource.listPeople().then(
      (ps) => { if (alive) setLoaded({ who, people: ps, failed: false }); },
      () => { if (alive) setLoaded({ who, people: [], failed: true }); },
    );
    return () => { alive = false; };
  }, [who, app.idStatus, app.showDemo, attempt]);

  const visiblePeople = people.filter((p) => !app.blocked.includes(p.id) && !app.muted.includes(p.id));
  const ctx: AssistantContext = { prefs: app.prefs, profile: app.profile, people: visiblePeople, requests: app.requests, blocked: [...app.blocked, ...app.muted],
    none: load === 'loading'
      ? { title: 'Still loading members', detail: 'Ask again in a moment.' }
      : noPeople(peopleAccess({ signedIn: !!app.session, onboarded: app.onboarded, verified: app.idStatus === 'verified' }), load === 'failed') };

  const send = (raw: string) => {
    const q = raw.trim();
    if (!q || !allowedNow('Your question', q)) return;
    // This assistant stays on-device, including its input check, regardless of AI consent.
    const reply = builtInReply(q, ctx);
    if (load === 'failed') setAttempt((n) => n + 1);
    const userMsg: AssistantMsg = { id: `u${nextId.current++}`, role: 'user', text: q };
    setMsgs((history) => [...history, userMsg, reply]);
    setText('');
  };

  const scrollToLatest = () => setTimeout(() => list.current?.scrollToEnd({ animated: true }), 80);
  useEffect(() => {
    const t = scrollToLatest();
    return () => clearTimeout(t);
  }, [msgs.length]);
  // Only when the keyboard opens: dragging up through history closes it, and that must not jump back down.
  useEffect(() => {
    if (!keyboardOpen) return;
    const t = scrollToLatest();
    return () => clearTimeout(t);
  }, [keyboardOpen]);

  const go = (a: AssistantAction) => {
    if (a.href.startsWith('/(tabs)')) router.dismissTo(a.href as '/(tabs)/inbox');
    else router.push({ pathname: a.href, params: a.params } as never);
  };

  const close = () => {
    Keyboard.dismiss();
    closeToMap(router);
  };

  const last = msgs[msgs.length - 1];
  const showSuggestions = !keyboardOpen && !text.trim();

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior="padding">
      <View style={[styles.header, { paddingTop: insets.top + S.sm }]}>
        <View style={{ flex: 1 }}>
          <Text style={T.h2} accessibilityRole="header" maxFontSizeMultiplier={1.6}>Connected assistant</Text>
          <Text style={T.small} maxFontSizeMultiplier={1.6}>Built-in assistant</Text>
        </View>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close assistant" hitSlop={8} style={styles.close}>
          <Ionicons name="close" size={22} color={C.ink} />
        </Pressable>
      </View>

      <FlatList
        ref={list}
        data={msgs}
        style={{ flex: 1 }}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: S.lg, gap: S.md }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          <View style={styles.welcome}>
            <Text style={T.h2} accessibilityRole="header">Hi{app.profile.name ? `, ${firstName(app.profile.name)}` : ''}. What can I help with?</Text>
            {!keyboardOpen ? <Text style={styles.welcomeText}>Find people, start a conversation, or get app help.</Text> : null}
            {showSuggestions ? (
              <View style={styles.row}>
                {QUICK_STARTS.map((s) => (
                  <Pressable key={s.label} onPress={() => send(s.question)} accessibilityRole="button" style={({ pressed }) => [styles.suggest, pressed && { backgroundColor: C.accentSoft }]}>
                    <Text style={styles.suggestText}>{s.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const mine = item.role === 'user';
          const cards = (item.people ?? []).map((id) => visiblePeople.find((p) => p.id === id)).filter((p): p is Person => !!p);
          return (
            <View style={{ gap: S.sm, alignItems: mine ? 'flex-end' : 'flex-start' }}>
              <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                <Text style={[styles.bubbleText, mine && { color: C.white }]}>{item.text}</Text>
              </View>
              {cards.length ? (
                <View style={{ gap: S.sm, alignSelf: 'stretch' }}>
                  {cards.map((p) => (
                    <Pressable
                      key={p.id}
                      onPress={() => router.push({ pathname: '/person/[id]', params: { id: p.id } })}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.card, pressed && { backgroundColor: C.bg2 }]}
                    >
                      <Avatar name={p.name} uri={p.photo} size={42} ring={matchStrength(p, app.prefs) === 'strong'} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.cardName} numberOfLines={1}>{p.name}{p.isDemo ? ' · Demo' : ''}</Text>
                        <Text style={T.small} numberOfLines={1}>{p.role} · {p.areaName}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color={C.ink3} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {item.actions?.length ? (
                <View style={styles.row}>
                  {item.actions.map((a) => (
                    <Pressable key={a.label} onPress={() => go(a)} accessibilityRole="button" style={({ pressed }) => [styles.action, pressed && { opacity: 0.85 }]}>
                      <Text style={styles.actionText}>{a.label}</Text>
                      <Ionicons name="arrow-forward" size={16} color={C.white} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          );
        }}
        ListFooterComponent={
          showSuggestions && last?.role === 'assistant' && last.suggestions?.length ? (
            <View style={[styles.row, { marginTop: S.md }]}>
              {last.suggestions.slice(0, 2).map((s) => (
                <Pressable key={s} onPress={() => send(s)} accessibilityRole="button" style={({ pressed }) => [styles.suggest, pressed && { backgroundColor: C.accentSoft }]}>
                  <Text style={styles.suggestText}>{s}</Text>
                </Pressable>
              ))}
            </View>
          ) : undefined
        }
      />

      <View style={[styles.composer, { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + S.sm }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Ask Connected…"
          placeholderTextColor={C.ink3}
          style={styles.input}
          multiline
          maxFontSizeMultiplier={2}
          onSubmitEditing={() => send(text)}
          accessibilityLabel="Message the assistant"
        />
        <Pressable onPress={() => send(text)} disabled={!text.trim()} accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: !text.trim() }} style={[styles.sendBtn, !text.trim() && { opacity: 0.4 }]}>
          <Ionicons name="arrow-up" size={20} color={C.white} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: S.md, paddingHorizontal: S.lg, paddingBottom: S.md, borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: C.bg },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg2 },
  welcome: { gap: S.md, paddingVertical: S.lg },
  welcomeText: { fontSize: 15, lineHeight: 22, color: C.ink3 },
  bubble: { maxWidth: '88%', paddingHorizontal: S.md, paddingVertical: 10, borderRadius: R.lg },
  mine: { backgroundColor: C.accent, borderBottomRightRadius: R.sm - 2 },
  theirs: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderBottomLeftRadius: R.sm - 2 },
  bubbleText: { fontSize: 15, lineHeight: 22, color: C.ink },
  card: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.sm, paddingRight: S.md, borderRadius: R.md, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  cardName: { fontSize: 15, fontWeight: '600', color: C.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  action: { flexDirection: 'row', maxWidth: '100%', alignItems: 'center', gap: 6, backgroundColor: C.accent, paddingHorizontal: S.md, paddingVertical: S.sm, minHeight: 44, borderRadius: R.md },
  actionText: { flexShrink: 1, color: C.white, fontWeight: '600', fontSize: 14 },
  suggest: { maxWidth: '100%', paddingHorizontal: S.md, paddingVertical: S.sm, minHeight: 44, justifyContent: 'center', borderRadius: R.pill, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  suggestText: { fontSize: 14, color: C.accent, fontWeight: '600' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: S.sm, paddingHorizontal: S.md, paddingTop: S.sm, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.surface },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1, borderColor: C.line2, borderRadius: R.lg, paddingHorizontal: S.md, paddingVertical: 11, fontSize: 16, color: C.ink, backgroundColor: C.bg },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
