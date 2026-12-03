import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { PRODUCT_LINE } from '@/lib/invite';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line } from 'react-native-svg';
import { AuthForm } from '@/components/AuthForm';
import { LegalLinks } from '@/components/Legal';
import { Grid, Label, OptionCard, StepTitle, Tile } from '@/components/OnboardingParts';
import { IdVerifyPanel } from '@/components/IdVerifyPanel';
import { ExperienceStep } from '@/components/ExperienceFlow';
import { Avatar, Button, Chip, IconButton, Segmented } from '@/components/ui';
import { AVAILABILITY, CHALLENGES, DIETS, FIELDS, FOODS, GOALS, INTERESTS, LANGUAGES, MEET_MODES, SKILLS, STATUSES, TRAITS, TRAVEL_MI } from '@/data/options';
import { dataSource } from '@/data/source';
import type { NearbyPerson } from '@/data/types';
import { fullName, matchPoints, matchScore } from '@/lib/match';
import { checkText, fieldMessage, PROFILE_TEXT, profileFieldMessages } from '@/lib/moderation';
import { allowedNow } from '@/lib/guard';
import { DEMO_ALLOWED } from '@/lib/appConfig';
import { setDemoPreview } from '@/lib/demoPreview';
import { pickProfilePhoto } from '@/lib/photo';
import { useApp } from '@/state/AppState';
import { C, F, R, S, T } from '@/theme';

type StepId = 'resume' | 'experience' | 'status' | 'field' | 'goals' | 'challenges' | 'people' | 'interests' | 'meet' | 'food' | 'privacy' | 'profile';
const PREF_STEPS: StepId[] = ['status', 'field', 'goals', 'challenges', 'people', 'interests', 'meet', 'food', 'privacy'];
// Order: account (before these steps) -> basic profile -> mandatory ID check (its own phase) -> everything else.
const ALL_STEPS: StepId[] = ['profile', ...PREF_STEPS, 'resume', 'experience'];
const SECTION: Record<StepId, string> = {
  status: 'About you', field: 'About you', goals: 'What you need', challenges: 'What you need', people: 'What you need',
  resume: 'Your background', experience: 'Your background', interests: 'Your interests', meet: 'Meeting up', food: 'Meeting up', privacy: 'Meeting up', profile: 'Your profile',
};
const MAX_CHALLENGES = 3;

const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

export default function Onboarding() {
  const { edit: editParam } = useLocalSearchParams<{ edit?: 'prefs' | 'profile' | 'account' }>();
  // "account" opens just the create-account step (from the Profile tab).
  const accountOnly = editParam === 'account';
  const edit = accountOnly ? undefined : editParam;
  const app = useApp();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const steps = edit === 'prefs' ? PREF_STEPS : edit === 'profile' ? (['profile'] as StepId[]) : ALL_STEPS;
  // Reopen where the user left off after the account step (browser trip, app closed, retry).
  const resumeAt = !editParam ? app.resumeAt : null;
  const [phase, setPhase] = useState<'welcome' | 'steps' | 'account' | 'idverify' | 'done'>(
    accountOnly ? 'account' : edit ? 'steps' : resumeAt === 'idverify' ? 'idverify' : resumeAt ? 'steps' : 'welcome',
  );
  const [confirmNote, setConfirmNote] = useState('');
  const [i, setI] = useState(resumeAt && resumeAt !== 'idverify' ? Math.max(0, ALL_STEPS.indexOf(resumeAt as StepId)) : 0);
  const [err, setErr] = useState('');
  const [customSkill, setCustomSkill] = useState('');
  const [tried, setTried] = useState(false); // field messages show after Continue, then update as you type
  const { prefs, profile, setPrefs, setProfile } = app;
  const step = steps[i];
  // Per-field problems: the shared rules on what's typed now, plus what the server refused on the last save.
  const localErrs = profileFieldMessages({ first_name: profile.name, last_name: profile.lastName, org: profile.org, intro: profile.intro, offer: profile.offer });
  const serverErrs = app.profileSaveIssue?.rejected ? app.profileSaveIssue.fields ?? {} : {};
  const fieldErr = (col: string) => (tried ? localErrs[col] : undefined) ?? serverErrs[col];

  const go = (n: number) => {
    setErr('');
    setTried(false);
    setI(n);
    scroll.current?.scrollTo({ y: 0, animated: false });
    // Steps after the ID check reopen where you left off (browser trip, app closed). Guests have no account to resume.
    if (!edit && app.session && n > 0) app.setResumeAt(steps[n]);
  };

  /** Account and basic profile exist: the mandatory ID check, remembered across app restarts. */
  function toIdStep() {
    app.finishOnboarding();
    app.setResumeAt('idverify');
    setPhase('idverify');
  }
  /** Leave the ID check for now: the app opens in demo mode, with every real-member area locked. */
  function exploreDemo() {
    app.setResumeAt(null);
    router.replace('/');
  }
  function afterAccount(hasProfile?: boolean) {
    setConfirmNote('');
    if (accountOnly && hasProfile) return toIdStep();
    setPhase('steps');
    go(0);
  }
  /** A save was rejected (moderation or validation): fix it on the profile step, which returns here on Next. */
  function backToProfile() {
    setPhase('steps');
    go(steps.indexOf('profile'));
  }
  /** Verified (live): the rest of onboarding. */
  function afterIdStep() {
    setPhase('steps');
    go(steps.indexOf('profile') + 1);
  }
  function finish() {
    app.finishOnboarding();
    app.setResumeAt(null);
    setPhase('done');
  }

  function validate(): string {
    if (step === 'status' && !profile.status) return 'Pick the one that fits best.';
    if (step === 'field' && !prefs.field) return 'Pick the field you want to grow in.';
    if (step === 'goals' && !prefs.goals.length) return 'Pick at least one thing you’re hoping to find.';
    if (step === 'goals' && prefs.goals.includes('other') && !prefs.goalOther.trim()) return 'Tell us briefly what you’re looking for.';
    if (step === 'challenges' && !prefs.challenges.length) return 'Pick at least one. It’s the biggest factor in who we suggest.';
    const goal = checkText(prefs.goalOther);
    if (step === 'goals' && !goal.ok) return fieldMessage(goal.reason, 'What you’re looking for');
    if (step === 'profile' && Object.keys(localErrs).length) return 'Please fix the fields marked above.';
    if (step === 'profile' && !profile.name.trim()) return 'Add your first name.';
    if (step === 'profile' && !profile.lastName.trim()) return 'Add your last name. It helps people recognize you when you meet.';
    return '';
  }

  function next() {
    setTried(true);
    const e = validate();
    if (e) return setErr(e);
    if (edit) return i < steps.length - 1 ? go(i + 1) : router.back();
    // Signed in: the profile is saved to the account, then the mandatory ID check. Guests continue in demo mode.
    if (step === 'profile' && app.backendEnabled && app.session) return toIdStep();
    if (i < steps.length - 1) return go(i + 1);
    finish();
  }

  function back() {
    if (i === 0) return edit ? router.back() : setPhase('welcome');
    go(i - 1);
  }

  async function choosePhoto() {
    const res = await pickProfilePhoto(profile.photoUri);
    if (!res) return;
    if ('error' in res) return Alert.alert('Can’t open photos', res.error);
    setProfile({ photoUri: res.uri });
  }

  if (phase === 'welcome') {
    return (
      <Welcome
        onStart={() => setPhase(app.backendEnabled && !app.session ? 'account' : 'steps')}
        onSample={DEMO_ALLOWED ? () => { app.loadSample(); router.replace('/'); } : undefined}
        onPreview={DEMO_ALLOWED ? undefined : () => {
          // Fill in a sample profile, let it save, then restart in the demo preview.
          app.loadSample();
          setTimeout(() => void setDemoPreview(true), 500);
        }}
        onSignIn={app.backendEnabled ? () => router.push('/auth') : undefined}
      />
    );
  }
  if (phase === 'done') return <Done />;
  if (phase === 'idverify') {
    return (
      <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={{ padding: S.lg, paddingTop: insets.top + S.xl, paddingBottom: insets.bottom + S.xl, gap: S.xl }}>
        <StepTitle
          icon="shield-checkmark-outline"
          section="Your account"
          title="Verify your identity"
          sub="Required to meet real people on Connected. About two minutes: a photo of your government ID, then a selfie. Stripe runs the check."
        />
        <IdVerifyPanel onDone={afterIdStep} onSignIn={() => setPhase('account')} onEditProfile={backToProfile} />
        {app.idStatus === 'verified' ? null : (
          <View style={{ gap: S.sm, paddingTop: S.md, borderTopWidth: 1, borderTopColor: C.line }}>
            <Button label={DEMO_ALLOWED ? 'Explore demo mode instead' : 'Do this later'} icon={DEMO_ALLOWED ? 'flask-outline' : 'time-outline'} variant="quiet" onPress={exploreDemo} />
            <Text style={[T.small, { textAlign: 'center' }]}>{DEMO_ALLOWED ? 'Demo people only. ' : ''}Real people, requests, chats and the map stay locked until your ID is verified. Your profile is saved, and you can verify any time from Profile.</Text>
            {app.session ? <Button label="Sign out" icon="log-out-outline" variant="quiet" onPress={() => { app.signOut(); }} /> : null}
          </View>
        )}
      </ScrollView>
    );
  }
  if (phase === 'account') {
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: S.lg, paddingTop: insets.top + S.sm, paddingBottom: insets.bottom + S.xl, gap: S.xl }} keyboardShouldPersistTaps="handled">
          <IconButton icon="chevron-back" label="Back" onPress={() => (accountOnly ? router.back() : app.resumeAt === 'idverify' ? setPhase('idverify') : setPhase('welcome'))} style={{ marginLeft: -S.sm }} />
          <StepTitle
            icon="person-add-outline"
            section="Your account"
            title="Create your account"
            sub="Real people, requests and chats need an account and an ID check. Your email is never shown to anyone."
          />
          {confirmNote ? (
            <View style={styles.notice}>
              <Ionicons name="mail-outline" size={22} color={C.accent} />
              <Text style={[T.body, { flex: 1, fontSize: 15, lineHeight: 21 }]}>{confirmNote}</Text>
            </View>
          ) : null}
          <AuthForm
            mode={confirmNote ? 'signin' : 'signup'}
            onDone={(r) => {
              if (r.mode === 'signup' && r.needsConfirmation) {
                setConfirmNote('Check your email and tap the confirmation link, then sign in below.');
                return;
              }
              afterAccount(r.hasProfile);
            }}
          />
          {accountOnly ? null : (
            <Pressable
              onPress={() => { setPhase('steps'); go(0); }}
              accessibilityRole="button"
              style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={T.small}>{DEMO_ALLOWED ? 'Continue in demo mode (demo people only, no real members)' : 'Continue without an account (nothing is saved to the cloud)'}</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  const optional = step === 'people' || step === 'interests' || step === 'food' || step === 'resume' || step === 'experience';
  const last = i === steps.length - 1;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.topBar, { paddingTop: insets.top + S.sm }]}>
        <IconButton icon={edit && i === 0 ? 'close' : 'chevron-back'} label={edit && i === 0 ? 'Cancel' : 'Back'} onPress={back} />
        <View style={styles.progress} accessibilityLabel={`Step ${i + 1} of ${steps.length}`}>
          {steps.map((s, k) => <View key={s} style={[styles.bar, k <= i && { backgroundColor: C.accent }]} />)}
        </View>
        <Text style={[T.small, { width: 44, textAlign: 'right' }]}>{i + 1}/{steps.length}</Text>
      </View>

      <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: S.lg, paddingTop: S.lg, paddingBottom: 140, gap: S.xl }} keyboardShouldPersistTaps="handled">
        {step === 'status' && (
          <>
            <StepTitle icon="person-outline" section={SECTION.status} title="Where are you right now?" sub="This helps us find people who were once where you are." />
            <View style={{ gap: S.sm }}>
              {STATUSES.map((s) => (
                <OptionCard key={s.id} icon={s.icon} title={s.label} hint={s.hint} selected={profile.status === s.id} onPress={() => { setProfile({ status: s.id }); setErr(''); }} />
              ))}
            </View>
            {profile.status === 'changing' && (
              <View style={{ gap: S.md }}>
                <Label>Which field are you coming from?</Label>
                <View style={styles.chips}>
                  {FIELDS.map((f) => <Chip key={f.id} label={f.label} selected={prefs.fromField === f.id} onPress={() => setPrefs({ fromField: prefs.fromField === f.id ? null : f.id })} />)}
                </View>
              </View>
            )}
          </>
        )}

        {step === 'field' && (
          <>
            <StepTitle icon="compass-outline" section={SECTION.field} title="Which field do you want to grow in?" sub={profile.status === 'changing' ? 'The one you’re moving into.' : 'You can change this anytime.'} />
            <Grid>
              {FIELDS.map((f) => <Tile key={f.id} icon={f.icon} label={f.label} selected={prefs.field === f.id} onPress={() => { setPrefs({ field: f.id }); setErr(''); }} />)}
            </Grid>
          </>
        )}

        {step === 'goals' && (
          <>
            <StepTitle icon="flag-outline" section={SECTION.goals} title="What are you hoping to find?" sub="Pick as many as you like." />
            <Segmented
              label="I'm here to"
              options={[{ id: 'seeking' as const, label: 'Get help' }, { id: 'offering' as const, label: 'Give help' }, { id: 'both' as const, label: 'Both' }]}
              value={prefs.mode}
              onChange={(m) => setPrefs({ mode: m })}
            />
            <View style={{ gap: S.sm }}>
              {GOALS.map((g) => (
                <OptionCard key={g.id} multi icon={g.icon} title={g.label} hint={g.hint} selected={prefs.goals.includes(g.id)} onPress={() => { setPrefs({ goals: toggle(prefs.goals, g.id) }); setErr(''); }} />
              ))}
            </View>
            {prefs.goals.includes('other') && (
              <TextInput value={prefs.goalOther} onChangeText={(t) => setPrefs({ goalOther: t })} placeholder="e.g. A study group for the CPA exam" placeholderTextColor={C.ink3} style={styles.input} accessibilityLabel="What are you looking for?" />
            )}
          </>
        )}

        {step === 'challenges' && (
          <>
            <StepTitle icon="trail-sign-outline" section={SECTION.challenges} title="What’s in your way right now?" sub="Pick up to three. We’ll put people first who have helped others with exactly this." />
            <View style={{ gap: S.sm }}>
              {CHALLENGES.map((c) => {
                const on = prefs.challenges.includes(c.id);
                return (
                  <OptionCard
                    key={c.id}
                    multi
                    icon={c.icon}
                    title={c.label}
                    selected={on}
                    onPress={() => {
                      if (!on && prefs.challenges.length >= MAX_CHALLENGES) return setErr(`You can pick up to ${MAX_CHALLENGES}. Unselect one to swap.`);
                      setErr('');
                      setPrefs({ challenges: toggle(prefs.challenges, c.id) });
                    }}
                  />
                );
              })}
            </View>
            <Text style={T.small}>{prefs.challenges.length} of {MAX_CHALLENGES} picked</Text>
          </>
        )}

        {step === 'people' && (
          <>
            <StepTitle icon="people-outline" section={SECTION.people} title="Who would you click with?" sub="People often learn the most from someone who shares their story. Pick any that matter to you." />
            <View style={{ gap: S.sm }}>
              {TRAITS.map((t) => (
                <OptionCard key={t.id} multi icon={t.icon} title={t.label} hint={t.hint} selected={prefs.wantTraits.includes(t.id)} onPress={() => setPrefs({ wantTraits: toggle(prefs.wantTraits, t.id) })} />
              ))}
            </View>
            <View style={{ gap: S.md }}>
              <Label>Languages you&apos;re comfortable in</Label>
              <View style={styles.chips}>
                {LANGUAGES.map((l) => <Chip key={l} label={l} selected={prefs.languages.includes(l)} onPress={() => setPrefs({ languages: toggle(prefs.languages, l) })} />)}
              </View>
            </View>
          </>
        )}

        {step === 'interests' && (
          <>
            <StepTitle icon="heart-outline" section={SECTION.interests} title="What are you into?" sub="Shared interests make a first conversation easier." />
            <View style={{ gap: S.md }}>
              <Label right={<Text style={T.small}>{prefs.interests.length} picked</Text>}>Interests</Label>
              <View style={styles.chips}>
                {INTERESTS.map((x) => <Chip key={x} label={x} selected={prefs.interests.includes(x)} onPress={() => setPrefs({ interests: toggle(prefs.interests, x) })} />)}
              </View>
            </View>
            <View style={{ gap: S.md }}>
              <Label right={<Text style={T.small}>{prefs.skills.length} picked</Text>}>Skills you have or are learning</Label>
              <View style={styles.chips}>
                {[...SKILLS, ...prefs.skills.filter((s) => !SKILLS.includes(s))].map((x) => <Chip key={x} label={x} selected={prefs.skills.includes(x)} onPress={() => setPrefs({ skills: toggle(prefs.skills, x) })} />)}
              </View>
              <View style={{ flexDirection: 'row', gap: S.sm }}>
                <TextInput
                  value={customSkill}
                  onChangeText={setCustomSkill}
                  placeholder="Add another skill"
                  placeholderTextColor={C.ink3}
                  style={[styles.input, { flex: 1 }]}
                  accessibilityLabel="Add another skill"
                  returnKeyType="done"
                  onSubmitEditing={() => { const s = customSkill.trim(); if (s && !allowedNow('That skill', s)) return; if (s && !prefs.skills.includes(s)) setPrefs({ skills: [...prefs.skills, s] }); setCustomSkill(''); }}
                />
                <Button label="Add" variant="secondary" onPress={() => { const s = customSkill.trim(); if (s && !allowedNow('That skill', s)) return; if (s && !prefs.skills.includes(s)) setPrefs({ skills: [...prefs.skills, s] }); setCustomSkill(''); }} />
              </View>
            </View>
          </>
        )}

        {step === 'meet' && (
          <>
            <StepTitle icon="cafe-outline" section={SECTION.meet} title="How do you like to meet?" />
            <Grid>
              {MEET_MODES.map((m) => <Tile key={m.id} icon={m.icon} label={m.label} selected={prefs.meetMode === m.id} onPress={() => setPrefs({ meetMode: m.id })} />)}
            </Grid>
            <View style={{ gap: S.md }}>
              <Label>How far would you travel?</Label>
              <Segmented label="Travel distance" options={TRAVEL_MI.map((m) => ({ id: m, label: `${m} mi` }))} value={prefs.travelMi} onChange={(v) => setPrefs({ travelMi: v })} />
            </View>
            <View style={{ gap: S.md }}>
              <Label>When are you usually free?</Label>
              <View style={styles.chips}>
                {AVAILABILITY.map((a) => <Chip key={a.id} label={a.label} selected={prefs.availability.includes(a.id)} onPress={() => setPrefs({ availability: toggle(prefs.availability, a.id) })} />)}
              </View>
            </View>
          </>
        )}

        {step === 'food' && (
          <>
            <StepTitle
              icon="restaurant-outline"
              section={SECTION.food}
              title="What would you grab together?"
              sub="When you connect with someone, we'll suggest spots halfway between you that serve something you both like."
            />
            <Grid>
              {FOODS.map((fd) => (
                <Tile key={fd.id} multi icon={fd.icon} label={fd.label} selected={prefs.foods.includes(fd.id)} onPress={() => setPrefs({ foods: toggle(prefs.foods, fd.id) })} />
              ))}
            </Grid>
            <View style={{ gap: S.md }}>
              <Label right={<Text style={T.small}>Optional</Text>}>Any dietary needs?</Label>
              <View style={styles.chips}>
                {DIETS.map((d) => <Chip key={d.id} label={d.label} selected={prefs.diet.includes(d.id)} onPress={() => setPrefs({ diet: toggle(prefs.diet, d.id) })} />)}
              </View>
              <Text style={T.small}>We use these to favor places that suit you. Others only see them when you meet.</Text>
            </View>
          </>
        )}

        {step === 'privacy' && (
          <>
            <StepTitle icon="shield-checkmark-outline" section={SECTION.privacy} title="You decide what people see" sub="Change any of this later in your profile." />
            <View style={styles.notice}>
              <Ionicons name="navigate-circle-outline" size={22} color={C.accent} />
              <Text style={[T.body, { flex: 1, fontSize: 15, lineHeight: 21 }]}>
                Your phone&apos;s precise location is read only while the app is open, to center the map and work out who is nearby. We don&apos;t track you in the background. Other members only ever see your rough area (about 1 km), never your exact spot.
              </Text>
            </View>
            <View style={{ gap: S.sm }}>
              <Label>When you meet someone, share</Label>
              <OptionCard icon="location-outline" title="My neighborhood" hint="Like “South End”. Never your address." selected={prefs.shareMode === 'area'} onPress={() => setPrefs({ shareMode: 'area' })} />
              <OptionCard icon="business-outline" title="Only a public meeting place" hint="A library, café or campus spot you pick together." selected={prefs.shareMode === 'public'} onPress={() => setPrefs({ shareMode: 'public' })} />
            </View>
            <View style={styles.notice}>
              <Ionicons name="shield-half-outline" size={22} color={C.accent} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={T.label}>Staying safe</Text>
                {['Chat opens only after both of you accept a connection.', 'Meet in a public place the first time, and tell a friend where you’re going.', 'Report or block anyone from their profile or a chat. Reports go to the Connected team.', 'ID and email badges show a check was done. They don’t guarantee anyone’s behavior.'].map((x) => (
                  <Text key={x} style={T.small}>{'•'}  {x}</Text>
                ))}
              </View>
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={T.label}>Let people nearby find me</Text>
                <Text style={T.small}>Only people who match you. You can still browse with this off.</Text>
              </View>
              <Switch value={prefs.discoverable} onValueChange={(v) => setPrefs({ discoverable: v })} trackColor={{ true: C.accent, false: C.line2 }} accessibilityLabel="Let people nearby find me" />
            </View>
          </>
        )}

        {step === 'profile' && (
          <>
            <StepTitle icon="happy-outline" section={SECTION.profile} title={edit ? 'Your profile' : 'Say hello'} sub="People see this when you reach out. Short and real beats polished." />
            <View style={{ alignItems: 'center', gap: S.sm }}>
              <Pressable onPress={choosePhoto} accessibilityRole="button" accessibilityLabel={profile.photoUri ? 'Change profile photo' : 'Add a profile photo'} style={styles.photo}>
                {profile.photoUri || profile.name.trim() ? (
                  <Avatar name={fullName(profile) || '?'} uri={profile.photoUri} size={104} />
                ) : (
                  <Ionicons name="camera-outline" size={34} color={C.accent} />
                )}
                <View style={styles.photoBadge}><Ionicons name={profile.photoUri ? 'pencil' : 'add'} size={16} color={C.white} /></View>
              </Pressable>
              <Text style={T.small}>{profile.photoUri ? 'Tap to change' : 'Add a photo (optional, but people reply more)'}</Text>
              {profile.photoUri ? <Button label="Remove photo" variant="quiet" small onPress={() => setProfile({ photoUri: null })} /> : null}
            </View>
            <View style={styles.nameRow}>
              <View style={{ flex: 1 }}>
                <Field label="First name" error={fieldErr('first_name')}>
                  <TextInput value={profile.name} onChangeText={(t) => { setProfile({ name: t }); setErr(''); }} placeholder="Alex" placeholderTextColor={C.ink3} style={styles.input} autoComplete="given-name" textContentType="givenName" autoCapitalize="words" accessibilityLabel="First name" />
                </Field>
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Last name" error={fieldErr('last_name')}>
                  <TextInput value={profile.lastName} onChangeText={(t) => { setProfile({ lastName: t }); setErr(''); }} placeholder="Rivera" placeholderTextColor={C.ink3} style={styles.input} autoComplete="family-name" textContentType="familyName" autoCapitalize="words" accessibilityLabel="Last name" />
                </Field>
              </View>
            </View>
            <Field label="School or workplace" hint="Optional" error={fieldErr('org')}>
              <TextInput value={profile.org} onChangeText={(t) => setProfile({ org: t })} placeholder="UNC Charlotte" placeholderTextColor={C.ink3} style={styles.input} accessibilityLabel="School or workplace, optional" />
            </Field>
            <Field label="A little about you" hint={`${profile.intro.length}/${PROFILE_TEXT.intro.max}`} error={fieldErr('intro')}>
              <TextInput
                value={profile.intro}
                onChangeText={(t) => setProfile({ intro: t.slice(0, PROFILE_TEXT.intro.max) })}
                placeholder="What you're working toward, in your own words."
                placeholderTextColor={C.ink3}
                style={[styles.input, styles.area]}
                multiline
                accessibilityLabel="A little about you"
              />
            </Field>
            {prefs.mode !== 'seeking' && (
              <Field label="What could you help others with?" hint="Optional" error={fieldErr('offer')}>
                <TextInput
                  value={profile.offer}
                  onChangeText={(t) => setProfile({ offer: t.slice(0, PROFILE_TEXT.offer.max) })}
                  placeholder="e.g. Resume reviews for people getting into healthcare"
                  placeholderTextColor={C.ink3}
                  style={[styles.input, styles.area, { minHeight: 80 }]}
                  multiline
                  accessibilityLabel="What could you help others with?"
                />
              </Field>
            )}
          </>
        )}

        {step === 'resume' && <ExperienceStep mode="resume" />}
        {step === 'experience' && <ExperienceStep mode="experience" />}

        {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + S.md }]}>
        {optional ? <Button label={step === 'resume' || step === 'experience' ? 'Skip for now' : 'Skip'} variant="quiet" onPress={() => (last && !edit ? finish() : go(i + 1))} /> : null}
        <Button label={last ? (edit ? 'Save' : 'Finish') : 'Continue'} icon={last ? undefined : 'arrow-forward'} onPress={next} style={{ flex: 1 }} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Welcome({ onStart, onSample, onSignIn, onPreview }: { onStart: () => void; onSample?: () => void; onSignIn?: () => void; onPreview?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.accent }}>
      <View style={[styles.hero, { paddingTop: insets.top + S.xl }]}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          <Text style={styles.heroWord}>Connected</Text>
          <View style={styles.heroDot} />
        </View>
        <NetworkArt />
      </View>
      <ScrollView style={styles.sheet} contentContainerStyle={{ padding: S.xl, paddingBottom: insets.bottom + S.xl, gap: S.xl }}>
        <View style={{ gap: S.md }}>
          <Text style={[T.title, { fontSize: 30, lineHeight: 36 }]} accessibilityRole="header">Find the right people around you.</Text>
          <Text style={[T.label, { fontSize: 16 }]}>{PRODUCT_LINE}</Text>
          <Text style={[T.muted, { fontSize: 16, lineHeight: 24 }]}>
            Not everyone has a parent, professor or old boss to call for career advice. Connected shows you people nearby who&apos;ve offered to help, and makes the first message easier.
          </Text>
        </View>
        <View style={{ gap: S.lg }}>
          {([
            ['chatbubbles-outline', 'Tell us what you need', 'About 2 minutes. The more honest, the better your matches.'],
            ['map-outline', 'Meet people nearby', 'Only people who opted in, shown at a rough area.'],
            ['paper-plane-outline', 'Reach out, your way', 'We suggest an opener. You edit it and decide when to send.'],
          ] as const).map(([icon, t, d]) => (
            <View key={t} style={{ flexDirection: 'row', gap: S.md, alignItems: 'center' }}>
              <View style={styles.howIcon}><Ionicons name={icon} size={20} color={C.accent} /></View>
              <View style={{ flex: 1 }}>
                <Text style={T.label}>{t}</Text>
                <Text style={T.small}>{d}</Text>
              </View>
            </View>
          ))}
        </View>
        <View style={{ gap: S.sm }}>
          <Button label="Get started" icon="arrow-forward" onPress={onStart} />
          {onSignIn ? <Button label="I already have an account" variant="secondary" onPress={onSignIn} /> : null}
          {onSample ? <Button label="Look around with a sample profile (dev build)" variant="quiet" onPress={onSample} /> : null}
          {onPreview ? (
            <Pressable onPress={onPreview} accessibilityRole="button" accessibilityHint="Restarts the app with sample people, events, posts and circles" style={({ pressed }) => [styles.preview, pressed && { opacity: 0.7 }]}>
              <Ionicons name="eye-outline" size={20} color={C.accent} />
              <View style={{ flex: 1 }}>
                <Text style={[T.label, { color: C.accent }]}>Preview the full demo</Text>
                <Text style={T.small}>See every feature with sample people, events, posts and circles. Nothing is real or shared.</Text>
              </View>
            </Pressable>
          ) : null}
          <LegalLinks ids={['terms', 'privacy', 'refunds', 'cookies']} style={{ justifyContent: 'center' }} />
        </View>
      </ScrollView>
    </View>
  );
}

/** Static version of the intro's network, for the welcome header. */
function NetworkArt() {
  const n = [[130, 70, 10], [60, 36, 6], [210, 30, 7], [228, 100, 6], [150, 128, 6.5], [46, 108, 5], [102, 14, 4.5]] as const;
  const e = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 6], [2, 6], [3, 4]] as const;
  return (
    <Svg width={270} height={150} viewBox="0 0 270 150" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={130} cy={70} r={30} fill="none" stroke={C.white} strokeOpacity={0.25} strokeWidth={1.2} />
      {e.map(([a, b], k) => <Line key={k} x1={n[a][0]} y1={n[a][1]} x2={n[b][0]} y2={n[b][1]} stroke={C.white} strokeOpacity={0.45} strokeWidth={1.3} />)}
      {n.map(([x, y, r], k) => <Circle key={k} cx={x} cy={y} r={r} fill={k === 0 ? C.white : C.accentLine} />)}
    </Svg>
  );
}

/** Shown once after onboarding: the best matches, so the payoff is immediate. */
function Done() {
  const app = useApp();
  const insets = useSafeAreaInsets();
  const [top, setTop] = useState<NearbyPerson[] | null>(null);
  const [good, setGood] = useState(0);
  const { prefs } = app;

  const here = app.here;
  useEffect(() => {
    if (!here) return; // no area known: never look in a default city
    let live = true;
    dataSource.listNearbyPeople(here.coord, 25).then((ps) => {
      if (!live) return;
      const ranked = [...ps].sort((a, b) => matchScore(b, prefs) - matchScore(a, prefs));
      setGood(ranked.filter((p) => matchScore(p, prefs) >= 4.5).length);
      setTop(ranked.slice(0, 3));
    });
    return () => { live = false; };
  }, [prefs, here]);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[styles.doneHero, { paddingTop: insets.top + S.xxl }]}>
        <View style={styles.doneCheck}><Ionicons name="checkmark" size={30} color={C.accent} /></View>
        <Text style={styles.doneTitle} accessibilityRole="header">You&apos;re all set{app.profile.name ? `, ${app.profile.name.split(' ')[0]}` : ''}.</Text>
        <Text style={styles.doneSub}>{!here ? 'Choose your area on the map to see who is near you.' : top ? (top.length ? `${good || top.length} people near ${here.label} fit what you told us.` : `No members near ${here.label} yet. You are early.`) : 'Finding your people…'}</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: insets.bottom + S.xl }}>
        <Text style={T.h2}>Your top matches</Text>
        {(top ?? []).map((p) => {
          const reason = matchPoints(p, prefs)[0]?.text;
          return (
            <View key={p.id} style={styles.matchRow}>
              <Avatar name={p.name} uri={p.photo} size={52} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.matchName}>{p.name}{p.isDemo ? ' · Demo' : ''}</Text>
                <Text style={T.small} numberOfLines={1}>{p.role} · {p.areaName}</Text>
                {reason ? <Text style={[T.small, { color: C.accent, fontWeight: '600' }]}>{reason}</Text> : null}
              </View>
            </View>
          );
        })}
        <Text style={T.small}>{top?.some((p) => p.isDemo) ? 'Profiles marked here are demo samples, not real members. ' : ''}You&apos;ll see people on the map, best matches first.</Text>
        <Button label="Open the map" icon="map-outline" onPress={() => router.replace('/')} />
      </ScrollView>
    </View>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Label right={hint ? <Text style={T.small}>{hint}</Text> : undefined}>{label}</Label>
      {children}
      {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { flexDirection: 'row', alignItems: 'center', gap: S.md, paddingVertical: S.md, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.accentSoft },
  nameRow: { flexDirection: 'row', gap: S.md },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: S.sm, paddingHorizontal: S.sm },
  progress: { flex: 1, flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: C.line },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: S.sm },
  input: { minHeight: 50, borderWidth: 1, borderColor: C.line2, borderRadius: R.md, paddingHorizontal: S.md, fontSize: 16, color: C.ink, backgroundColor: C.surface },
  area: { minHeight: 110, textAlignVertical: 'top', paddingTop: 12 },
  notice: { flexDirection: 'row', gap: S.md, padding: S.lg, borderRadius: R.lg, backgroundColor: C.accentSoft },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.lg, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  err: { color: C.bad, fontWeight: '600', fontSize: 15 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: S.sm, paddingHorizontal: S.lg, paddingTop: S.md, backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line },
  photo: { width: 112, height: 112, borderRadius: 56, borderWidth: 2, borderColor: C.accent, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', backgroundColor: C.accentSoft },
  photoBadge: { position: 'absolute', right: 2, bottom: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: C.accent, borderWidth: 3, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', gap: S.lg, paddingBottom: S.xl + R.lg, backgroundColor: C.accent },
  heroWord: { color: C.white, fontFamily: F.display, fontSize: 34, letterSpacing: -0.8 },
  heroDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.accentLine, marginLeft: 2, marginBottom: 8 },
  sheet: { flex: 1, marginTop: -R.lg, backgroundColor: C.bg, borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg },
  howIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  doneHero: { alignItems: 'center', gap: S.md, paddingHorizontal: S.xl, paddingBottom: S.xxl, backgroundColor: C.accent },
  doneCheck: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  doneTitle: { color: C.white, fontFamily: F.display, fontSize: 28, lineHeight: 34, textAlign: 'center' },
  doneSub: { color: C.accentSoft, fontSize: 16, lineHeight: 23, textAlign: 'center' },
  matchRow: { flexDirection: 'row', gap: S.md, alignItems: 'center', padding: S.md, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
  matchName: { fontFamily: F.displaySemi, fontSize: 17, lineHeight: 22, color: C.ink },
});
