import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEMO_INCOMING } from '@/data/demo';
import { DEMO_ALLOWED, DEMO_PREVIEW } from '@/lib/appConfig';
import { AREA_KEY, PRIVATE_STORAGE_KEYS, STATE_KEY, shouldWipeLocal } from '@/lib/accountSwitch';
import { dataSource, rememberPeople, setBackendUser, setShowDemo } from '@/data/source';
import type { ConnectionRequest, Experience, IncomingRequest, LatLng, Message, OpenDoor, Prefs, Profile, RequestStatus } from '@/data/types';
import {
  blockRemote, deleteMyPhoto, fetchHiddenEventIds, loadNearbyAlertPrefs, saveNearbyAlertPrefs, fetchMessages, fetchMyExperiences, syncMyExperiences, fetchMyRequests, fetchPeopleByIds, isRemoteId, loadMyDraft, loadMyRow, muteRemote, myRow, reportEventRemote, reportRemote, rowToMine, saveMyRow, unmuteRemote, type MyRow,
  sendRemoteMessage, sendRemoteRequest, setRemoteRequestStatus, subscribeToMine, unblockRemote, uploadMyPhoto, type RemoteMessage, type RemoteRequest,
  deleteMyAccount, fetchMyConsent, recordConsentRemote,
  clearPhotoCache,
} from '@/lib/backend';
import { EXP_LIMITS, sortExperiences } from '@/lib/experience';
import { cleanPrefLists, uniqueLabels } from '@/lib/lists';
import { assertClean } from '@/lib/moderation';
import { RADIUS_OPTIONS_MI } from '@/lib/nearbyPolicy';
import { fetchIdStatus, type IdStatus } from '@/lib/idVerification';
import { authMessage } from '@/lib/authErrors';
import { authenticateWithConsent, isForeignConsent, makeConsent, saveAccountConsent, serverConsentState, type ConsentRecord, type ConsentSession, type ServerConsent } from '@/lib/consent';
import { setAiAllowed } from '@/lib/aiConsent';
import { warn } from '@/lib/log';
import { photoSyncAction } from '@/lib/avatar';
import { photoUploadBodies } from '@/lib/photo';
import { createProfileSync, type SaveIssue, type SyncState } from '@/lib/profileSync';
import { NOT_VERIFIED, toVerification, type Verification } from '@/lib/verification';
import { backendEnabled, supabase } from '@/lib/supabase';
import { visibility } from '@/lib/discovery';

const KEY = STATE_KEY;
const REPLY_DELAY_MS = 6000;

export type AppData = {
  onboarded: boolean;
  prefs: Prefs;
  profile: Profile;
  requests: ConnectionRequest[];
  messages: Record<string, Message[]>;
  incoming: IncomingRequest[];
  doors: OpenDoor[];
  savedEvents: string[];
  /** Demo Collab Circles you took a seat in (on this phone only). */
  joinedCircles?: string[];
  blocked: string[];
  /** People you muted: hidden from your map, search and alerts without telling them. */
  muted: string[];
  /** Events you hid or reported, and hosts you muted. */
  hiddenEvents: string[];
  mutedHosts: string[];
  /** Show the built-in demo people alongside real users. */
  showDemo: boolean;
  /** Mix the built-in sample events in with real live events. */
  showDemoEvents: boolean;
  /** Nearby recommendations (while the app is open on the map). Saved to the server too (nearby_alert_prefs). */
  nearbyAlerts: boolean;
  /** Proximity alert distance, separate from the map's search distance. One of RADIUS_OPTIONS_MI. */
  nearbyRadiusMi: number;
  /** Hours before the same person can be recommended again. */
  nearbyCooldownH: number;
  /** When you last opened each chat (by request id), for unread dots. Kept on this phone only. */
  lastRead: Record<string, number>;
  /** The photo this phone last pushed to the profile-photos bucket, and for which account (see photoSyncAction). */
  photoSynced?: { userId: string; uri: string | null } | null;
  /** Onboarding step to reopen after the account exists: 'idverify', or a later step id. Null when finished. */
  resumeAt?: OnboardingResume | null;
  /** Terms/Privacy acceptance (version, time) and the 18+ confirmation. Optional choices are separate flags. */
  consent?: ConsentRecord | null;
  /** You allowed AI suggestions that send chat or profile text to an AI provider. Off until you turn it on. */
  aiShare?: boolean;
};

/** 'idverify' (the mandatory ID check) or the id of an onboarding step after it. */
export type OnboardingResume = string;

export const emptyPrefs: Prefs = {
  field: null, fromField: null, challenges: [], wantTraits: [], languages: ['English'], meetMode: 'either', foods: [], diet: [],
  interests: [], skills: [], experience: [], showExperience: false, goals: [], goalOther: '', travelMi: 5, mode: 'seeking', shareMode: 'area', discoverable: true, availability: ['week'],
};
const emptyProfile: Profile = { name: '', lastName: '', status: null, org: '', intro: '', offer: '', photoUri: null };

const fresh = (): AppData => ({
  onboarded: false, prefs: emptyPrefs, profile: emptyProfile, requests: [], messages: {}, incoming: DEMO_ALLOWED ? DEMO_INCOMING : [], doors: [], savedEvents: [], blocked: [], muted: [], hiddenEvents: [], mutedHosts: [], showDemo: DEMO_ALLOWED, showDemoEvents: false, nearbyAlerts: false, nearbyRadiusMi: 1, nearbyCooldownH: 24, lastRead: {},
});

export const SAMPLE: Pick<AppData, 'prefs' | 'profile'> = {
  prefs: {
    field: 'finance', fromField: null, challenges: ['network', 'interviews', 'start'], wantTraits: ['firstgen', 'near'], languages: ['English', 'Spanish'], meetMode: 'either',
    foods: ['coffee', 'mediterranean', 'mexican'], diet: [],
    interests: ['Fintech', 'Data & analytics', 'Investing'], skills: ['Excel', 'Spanish', 'Customer service'], experience: [], showExperience: true,
    goals: ['mentorship', 'advice', 'peers'], goalOther: '', travelMi: 5, mode: 'both', shareMode: 'public', discoverable: true, availability: ['week', 'evenings'],
  },
  profile: {
    name: 'Alex', lastName: 'Rivera', status: 'student', org: 'UNC Charlotte', photoUri: null,
    intro: 'First-gen finance student, transferred from community college last year. Trying to break into banking without knowing anyone in it.',
    offer: 'Happy to help anyone navigating a community college transfer or job hunting in Spanish.',
  },
};

/** Where you're looking from: your GPS position or the area you picked. Kept in memory only. */
export type Here = { coord: LatLng; label: string; isGps: boolean };
export type Session = { userId: string; email: string };

type Ctx = Omit<AppData, 'requests' | 'messages'> & {
  /** Demo requests plus real ones from the backend (real ones have `remote: true`). */
  requests: ConnectionRequest[];
  messages: Record<string, Message[]>;
  hydrated: boolean;
  now: number;
  here: Here | null;
  setHere: (h: Here) => void;
  backendEnabled: boolean;
  session: Session | null;
  authReady: boolean;
  /** Your verified status, from the server. Cannot be changed from the app. */
  verification: Verification;
  refreshVerification: () => Promise<void>;
  /** Your ID-check status from the server. `verified` = real member (live check); nothing else unlocks real people. */
  idStatus: IdStatus;
  /** Moderation has hidden your account from other members. */
  restricted: boolean;
  /** Whether members can really find you, and the plain reason if not. */
  visibility: ReturnType<typeof visibility>;
  /** Re-reads your ID status. Resolves false when the server couldn't be reached (the last status is kept). */
  refreshId: () => Promise<boolean>;
  /** Real-member areas (real people, search, requests, chats, events) are locked: backend on and no live ID check. */
  memberLocked: boolean;
  /** True once the server has confirmed your profile row exists (loaded, or a save succeeded). */
  profileReady: boolean;
  /** Why the last profile save failed, or null. `rejected`: moderation or validation said no. */
  profileSaveIssue: SaveIssue | null;
  /** Saves any pending profile change now (skipping the debounce). Resolves true once the server confirms the row. */
  ensureProfileSaved: () => Promise<boolean>;
  signUp: (email: string, password: string, acceptance?: ConsentRecord) => Promise<{ needsConfirmation: boolean }>;
  signIn: (email: string, password: string, acceptance?: ConsentRecord) => Promise<{ hasProfile: boolean }>;
  resendConfirmation: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshRemote: () => void;
  setPrefs: (p: Partial<Prefs>) => void;
  setProfile: (p: Partial<Profile>) => void;
  /** Add or replace experience entries (matched by id). */
  saveExperiences: (xs: Experience[]) => void;
  removeExperience: (id: string) => void;
  setShowDemoPeople: (v: boolean) => void;
  setShowDemoEvents: (v: boolean) => void;
  setNearbyAlerts: (v: boolean) => void;
  setNearbyPrefs: (p: { radiusMi?: number; cooldownH?: number }) => void;
  finishOnboarding: () => void;
  setResumeAt: (s: OnboardingResume | null) => void;
  loadSample: () => void;
  sendRequest: (personId: string, message: string) => Promise<void>;
  cancelRequest: (id: string) => Promise<void>;
  respondRemote: (id: string, status: 'accepted' | 'declined') => Promise<void>;
  simulateReply: (id: string, status: Extract<RequestStatus, 'accepted' | 'declined'>) => void;
  sendMessage: (requestId: string, text: string) => Promise<void>;
  respondIncoming: (id: string, state: IncomingRequest['state']) => void;
  /** Marks a chat read up to `at`. */
  markRead: (id: string, at: number) => void;
  saveDoor: (door: OpenDoor) => void;
  endDoor: (id: string) => void;
  toggleSavedEvent: (id: string) => void;
  toggleCircle: (id: string) => void;
  block: (personId: string) => void;
  unblock: (personId: string) => void;
  report: (personId: string, reason: string) => void;
  mute: (personId: string) => void;
  unmute: (personId: string) => void;
  /** True for events you hid, reported or muted the host of, or that 3+ people reported. */
  eventHidden: (e: { id: string; host: string }) => boolean;
  hideEvent: (id: string) => void;
  reportEvent: (id: string, reason: string) => void;
  muteHost: (host: string) => void;
  /** Undo every hidden event and muted host. */
  restoreEvents: () => void;
  reset: () => Promise<void>;
  consent: ConsentRecord | null;
  /** What the server holds for the signed-in account: 'yes' = current Terms and 18+ saved; 'no' = ask; 'unknown' = couldn't check (retry). */
  serverConsent: ServerConsent;
  refreshConsent: () => Promise<void>;
  /** Signed in already: saves the acceptance to THIS account right now. Resolves false if the server didn't take it. */
  acceptConsentNow: () => Promise<boolean>;
  aiShare: boolean;
  setAiShare: (v: boolean) => void;
  /** Server-side deletion after re-entering the password. Clears this phone afterwards. Throws an Error whose message is a code. */
  deleteAccount: (password: string) => Promise<void>;
};

const AppContext = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(fresh);
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [here, setHereState] = useState<Here | null>(null);
  // A manually chosen area is remembered across restarts (a GPS fix never is). It is a city-level choice, not private data.
  const setHere = useCallback((h: Here) => {
    setHereState(h);
    if (!h.isGps) AsyncStorage.setItem(AREA_KEY, JSON.stringify({ latitude: h.coord.latitude, longitude: h.coord.longitude, label: h.label })).catch(() => {});
  }, []);
  useEffect(() => {
    AsyncStorage.getItem(AREA_KEY).then((v) => {
      try {
        const a = v ? JSON.parse(v) : null;
        if (a && Math.abs(a.latitude) <= 90 && Math.abs(a.longitude) <= 180 && typeof a.label === 'string') {
          setHereState((cur) => cur ?? { coord: { latitude: a.latitude, longitude: a.longitude }, label: a.label.slice(0, 80), isGps: false });
        }
      } catch { /* a bad saved value just means "no area chosen" */ }
    }).catch(() => {});
  }, []);
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [authReady, setAuthReady] = useState(!backendEnabled);
  const [verification, setVerification] = useState<Verification>(NOT_VERIFIED);
  const [idRead, setIdRead] = useState<{ uid: string; status: IdStatus; hidden: boolean } | null>(null);
  const [remoteHiddenEvents, setRemoteHiddenEvents] = useState<string[]>([]);
  const sessionUserId = session?.userId;
  const idStatus: IdStatus = idRead && idRead.uid === sessionUserId ? idRead.status : 'unverified';
  const [profileSync, setProfileSync] = useState<SyncState>({ ready: false, saving: false, issue: null });
  const [sync] = useState(() =>
    createProfileSync<MyRow>((row) => saveMyRow(row).catch((e) => { warn('Could not save profile', e); throw e; }), 1200, setProfileSync),
  );
  const refreshId = useCallback(async () => {
    if (!sessionUserId) {
      setIdRead(null);
      return true;
    }
    try {
      const row = await loadMyRow(sessionUserId);
      const status = await fetchIdStatus(sessionUserId, row?.id_verified === true);
      if (sessionRef.current?.userId !== sessionUserId) return false;
      setIdRead({ uid: sessionUserId, status, hidden: row?.hidden === true });
      return true;
    } catch {
      // Offline or server error: keep the last status the server gave us rather than guessing.
      return false;
    }
  }, [sessionUserId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshId();
  }, [refreshId]);
  useEffect(() => {
    setAiAllowed(data.aiShare === true);
  }, [data.aiShare]);
  // What the server holds for THIS account. Local receipts never authorize another account.
  const [consentRead, setConsentRead] = useState<{ uid: string; state: ServerConsent } | null>(null);
  const serverConsent: ServerConsent = consentRead && consentRead.uid === sessionUserId ? consentRead.state : 'unknown'; // never another account's answer
  const refreshConsent = useCallback(async () => {
    if (!sessionUserId) return;
    const r = await fetchMyConsent(sessionUserId).catch(() => ({ error: true, row: null }));
    setConsentRead((previous) => sessionRef.current?.userId === sessionUserId
      ? { uid: sessionUserId, state: r.error ? 'unknown' : serverConsentState(r.row) }
      : previous);
  }, [sessionUserId]);
  useEffect(() => {
    refreshConsent();
  }, [refreshConsent]);
  // No device-level pending-consent sync: save only an explicit acceptance from a successful auth attempt or this account's card.
  const saveConsentToSession = useCallback(async (receipt: ConsentRecord, authenticated: ConsentSession) => {
    const uid = authenticated.user.id;
    try {
      return await saveAccountConsent(receipt, authenticated, {
        currentUserId: () => sessionRef.current?.userId ?? null,
        write: (accepted, token) => recordConsentRemote(accepted.termsVersion, accepted.privacyVersion, token),
        apply: (saved) => {
          setData((d) => sessionRef.current?.userId === uid ? { ...d, consent: saved } : d);
          setConsentRead((previous) => sessionRef.current?.userId === uid ? { uid, state: 'yes' } : previous);
        },
      });
    } catch (e) {
      warn('Could not save consent', e);
      return false;
    }
  }, []);
  useEffect(() => {
    if (!sessionUserId) return;
    fetchHiddenEventIds().then(setRemoteHiddenEvents).catch(() => {});
  }, [sessionUserId]);
  const refreshVerification = useCallback(async () => {
    if (!sessionUserId) return setVerification(NOT_VERIFIED);
    const row = await loadMyRow(sessionUserId).catch(() => null);
    if (row) sync.confirm(sessionUserId);
    setVerification(toVerification(row));
  }, [sessionUserId, sync]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshVerification();
  }, [refreshVerification]);
  const [remote, setRemote] = useState<{ requests: RemoteRequest[]; messages: RemoteMessage[] }>({ requests: [], messages: [] });
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<AppData>;
        const profile = { ...emptyProfile, ...saved.profile };
        // Older saves kept the full name in one field; split it into first and last.
        if (saved.profile && !('lastName' in saved.profile) && profile.name.trim().includes(' ')) {
          const [first, ...rest] = profile.name.trim().split(/\s+/);
          profile.name = first;
          profile.lastName = rest.join(' ');
        }
        setData((d) => ({
          ...d, ...saved, prefs: cleanPrefLists({ ...emptyPrefs, ...saved.prefs }), profile,
          // Production never carries demo state over from an older save or a development build.
          // Without a demo build, local requests, chats and circle seats can only be old simulations.
          ...(DEMO_ALLOWED ? {} : { showDemo: false, showDemoEvents: false, incoming: [], requests: [], messages: {}, joinedCircles: [] }),
          // The on-phone demo preview shows everything: sample people, events, requests and circles.
          ...(DEMO_PREVIEW ? { showDemo: true, showDemoEvents: true, incoming: saved.incoming?.length ? saved.incoming : DEMO_INCOMING } : {}),
        }));
      })
      .catch(() => {})
      .finally(() => setHydrated(true));
  }, []);

  useEffect(() => {
    if (hydrated) AsyncStorage.setItem(KEY, JSON.stringify(data)).catch(() => {});
  }, [data, hydrated]);

  useEffect(() => {
    setShowDemo(DEMO_ALLOWED && data.showDemo);
  }, [data.showDemo]);

  // ---- Auth -------------------------------------------------------------------------------------
  const applySession = useCallback((s: { user: { id: string; email?: string } } | null) => {
    const next = s ? { userId: s.user.id, email: s.user.email ?? '' } : null;
    const prevId = sessionRef.current?.userId ?? null;
    const changedAccount = prevId !== (next?.userId ?? null);
    sessionRef.current = next;
    if (shouldWipeLocal(prevId, next?.userId)) {
      // Sign-out or a different account: nothing of the previous person stays on the phone or in memory.
      AsyncStorage.multiRemove([...PRIVATE_STORAGE_KEYS]).catch(() => {});
      setData(fresh());
      setRemote({ requests: [], messages: [] });
      setHereState(null);
      setRemoteHiddenEvents([]);
      clearPhotoCache();
    }
    if (changedAccount) {
      setIdRead(null);
      setConsentRead(null);
      setVerification(NOT_VERIFIED);
    }
    setBackendUser(next?.userId ?? null);
    setSession((cur) => (cur?.userId === next?.userId ? cur : next));
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data: d }) => alive && applySession(d.session))
      .finally(() => alive && setAuthReady(true));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => applySession(s));
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession]);

  // ---- Real requests and messages ----------------------------------------------------------------
  const loadRemote = useCallback(async () => {
    if (!supabase) return;
    try {
      const requests = await fetchMyRequests();
      const [messages, people] = await Promise.all([
        fetchMessages(requests.map((r) => r.id)),
        fetchPeopleByIds([...new Set(requests.flatMap((r) => [r.from_user, r.to_user]))]),
      ]);
      rememberPeople(people);
      setRemote({ requests, messages });
    } catch (e) {
      warn('Could not load requests', e);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    // First load right after sign-in, then again whenever a live update arrives.
    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => loadRemote(), 0);
    const unsubscribe = subscribeToMine(session.userId, () => {
      clearTimeout(timer);
      timer = setTimeout(() => loadRemote(), 250);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [session, loadRemote]);

  // ---- Keep your profile in the backend up to date (debounced) ------------------------------------
  const hereKey = here ? `${here.coord.latitude.toFixed(2)},${here.coord.longitude.toFixed(2)},${here.label}` : '';
  const hereRef = useRef(here);
  useEffect(() => {
    hereRef.current = here;
  }, [here]);
  useEffect(() => {
    sync.setOwner(sessionUserId ?? null);
  }, [sync, sessionUserId]);
  useEffect(() => {
    if (!session || !data.onboarded || !data.profile.name.trim()) return;
    sync.schedule(myRow(session.userId, data.profile, data.prefs, hereRef.current));
  }, [sync, session, data.onboarded, data.profile, data.prefs, hereKey]);

  // ---- Profile photo: push this phone's photo (resized, re-encoded) to storage, or remove it when removed here ----
  const photoUri = data.profile.photoUri;
  useEffect(() => {
    if (!sessionUserId || !hydrated) return;
    const action = photoSyncAction(data.photoSynced, sessionUserId, photoUri);
    if (action === 'none') return;
    let alive = true;
    (action === 'upload' && photoUri ? photoUploadBodies(photoUri).then((b) => uploadMyPhoto(sessionUserId, b.full, b.thumb)) : deleteMyPhoto(sessionUserId))
      .then(() => alive && setData((d) => ({ ...d, photoSynced: { userId: sessionUserId, uri: photoUri } })))
      // Retried on the next change or launch; the photo stays on this phone meanwhile.
      .catch((e) => warn('Could not sync profile photo', e));
    return () => {
      alive = false;
    };
  }, [sessionUserId, hydrated, photoUri, data.photoSynced]);

  // ---- Nearby alert settings: pull once after sign-in (server wins when it has a row), then push changes ----
  const [nearbyReady, setNearbyReady] = useState<string | null>(null);
  useEffect(() => {
    if (!sessionUserId || !hydrated) return;
    let alive = true;
    loadNearbyAlertPrefs(sessionUserId)
      .then((p) => {
        if (!alive) return;
        if (p) setData((d) => ({ ...d, nearbyAlerts: p.enabled, nearbyRadiusMi: p.radiusMi, nearbyCooldownH: p.cooldownH }));
        setNearbyReady(sessionUserId);
      })
      .catch((e) => warn('Could not load nearby alert settings', e));
    return () => {
      alive = false;
    };
  }, [sessionUserId, hydrated]);
  useEffect(() => {
    if (!sessionUserId || nearbyReady !== sessionUserId) return;
    saveNearbyAlertPrefs({ enabled: data.nearbyAlerts, radiusMi: data.nearbyRadiusMi, cooldownH: data.nearbyCooldownH }).catch((e) => warn('Could not save nearby alert settings', e));
  }, [sessionUserId, nearbyReady, data.nearbyAlerts, data.nearbyRadiusMi, data.nearbyCooldownH]);

  // ---- Experience sync: pull once after sign-in (remote wins when it has entries), then push changes ----
  const [expReady, setExpReady] = useState<string | null>(null);
  useEffect(() => {
    if (!sessionUserId || !hydrated) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setExpReady(null);
      return;
    }
    let alive = true;
    fetchMyExperiences(sessionUserId)
      .then((list) => {
        if (!alive) return;
        if (list.length) setData((d) => ({ ...d, prefs: { ...d.prefs, experience: list } }));
        setExpReady(sessionUserId);
      })
      .catch((e) => warn('Could not load experience', e));
    return () => {
      alive = false;
    };
  }, [sessionUserId, hydrated]);
  useEffect(() => {
    if (!sessionUserId || expReady !== sessionUserId) return;
    const t = setTimeout(() => {
      syncMyExperiences(sessionUserId, data.prefs.experience).catch((e) => warn('Could not save experience', e));
    }, 800);
    return () => clearTimeout(t);
  }, [sessionUserId, expReady, data.prefs.experience]);

  // ---- Demo replies and the clock -----------------------------------------------------------------
  const resolve = useCallback((id: string, forced: 'accepted' | 'declined' | undefined, at: number) => {
    setData((d) => {
      const r = d.requests.find((x) => x.id === id);
      if (!r || r.status !== 'requested') return d;
      const person = dataSource.getPerson(r.personId);
      const status = forced ?? (person?.demoResponse === 'decline' ? 'declined' : 'accepted');
      const msgs = d.messages[id] ?? [];
      const reply: Message | null =
        status === 'accepted'
          ? { id: `m${at}`, from: 'them', at, demo: true, text: `Thanks for reaching out! Happy to talk.${person?.door ? ' Come find me at my Open Door, or' : ''} Suggest a time that works and a public spot near you.` }
          : null;
      return {
        ...d,
        requests: d.requests.map((x) => (x.id === id ? { ...x, status, updatedAt: at } : x)),
        messages: reply ? { ...d.messages, [id]: [...msgs, reply] } : d.messages,
      };
    });
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      const due = dataRef.current.requests.filter((r) => r.status === 'requested' && r.respondAt <= n);
      due.forEach((r) => resolve(r.id, undefined, n));
    }, 1000);
    return () => clearInterval(t);
  }, [resolve]);

  const setPrefs = useCallback((p: Partial<Prefs>) => setData((d) => ({ ...d, prefs: { ...d.prefs, ...cleanPrefLists(p) } })), []);
  const setProfile = useCallback((p: Partial<Profile>) => setData((d) => ({ ...d, profile: { ...d.profile, ...p } })), []);
  const markRead = useCallback((id: string, at: number) => setData((d) => ((d.lastRead[id] ?? 0) >= at ? d : { ...d, lastRead: { ...d.lastRead, [id]: at } })), []);

  // Merge real requests/messages into the same shapes the screens already use.
  const merged = useMemo(() => {
    const uid = session?.userId;
    if (!uid) return { requests: data.requests, messages: data.messages };
    const remoteReqs: ConnectionRequest[] = remote.requests.map((r) => {
      const incoming = r.to_user === uid;
      return {
        id: r.id,
        personId: incoming ? r.from_user : r.to_user,
        message: r.message,
        status: r.status,
        createdAt: Date.parse(r.created_at),
        updatedAt: Date.parse(r.updated_at),
        respondAt: Number.MAX_SAFE_INTEGER,
        remote: true,
        incoming,
      };
    });
    const remoteMsgs: Record<string, Message[]> = {};
    for (const r of remoteReqs) {
      remoteMsgs[r.id] = [
        { id: `first-${r.id}`, from: r.incoming ? 'them' : 'me', text: r.message, at: r.createdAt },
        ...remote.messages
          .filter((m) => m.request_id === r.id)
          .map((m): Message => ({ id: m.id, from: m.sender === uid ? 'me' : 'them', text: m.body, at: Date.parse(m.created_at) })),
      ];
    }
    return { requests: [...data.requests, ...remoteReqs], messages: { ...data.messages, ...remoteMsgs } };
  }, [data.requests, data.messages, remote, session]);

  const value = useMemo<Ctx>(
    () => ({
      ...data,
      requests: merged.requests,
      messages: merged.messages,
      hydrated,
      now,
      here,
      setHere,
      backendEnabled,
      session,
      authReady,
      verification,
      refreshVerification,
      idStatus,
      restricted: !!idRead && idRead.uid === sessionUserId && idRead.hidden,
      visibility: visibility({
        backend: backendEnabled, signedIn: !!session, restricted: !!idRead && idRead.uid === sessionUserId && idRead.hidden, verified: idStatus === 'verified',
        profileSaved: profileSync.ready, discoverable: data.prefs.discoverable, sharingArea: data.prefs.shareMode === 'area', hasArea: !!here,
      }),
      refreshId,
      memberLocked: backendEnabled && !DEMO_PREVIEW && idStatus !== 'verified',
      profileReady: profileSync.ready,
      profileSaveIssue: profileSync.issue,
      // Same row and save path as the debounced sync above, just without the wait.
      ensureProfileSaved: () =>
        session ? sync.flush(data.onboarded && data.profile.name.trim() ? myRow(session.userId, data.profile, data.prefs, hereRef.current) : null) : Promise.resolve(false),
      refreshRemote: () => {
        loadRemote();
      },
      signUp: async (email, password, acceptance) => {
        if (!supabase) throw new Error('Accounts aren’t set up in this build.');
        const client = supabase;
        const d = await authenticateWithConsent(async () => {
          const { data: authenticated, error } = await client.auth.signUp({ email: email.trim(), password });
          if (error) throw authMessage(error);
          if (authenticated.session) applySession(authenticated.session);
          return authenticated;
        }, acceptance, saveConsentToSession);
        return { needsConfirmation: !d.session };
      },
      resendConfirmation: async (email) => {
        if (!supabase) throw new Error('Accounts aren’t set up in this build.');
        const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
        if (error) throw authMessage(error);
      },
      signIn: async (email, password, acceptance) => {
        if (!supabase) throw new Error('Accounts aren’t set up in this build.');
        const client = supabase;
        const d = await authenticateWithConsent(async () => {
          const { data: authenticated, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
          if (error) throw authMessage(error);
          applySession(authenticated.session);
          return authenticated;
        }, acceptance, saveConsentToSession);
        const row = await loadMyRow(d.user.id).catch(() => null);
        if (row) {
          const mine = rowToMine(row);
          // Text held back for review comes back into the editor (private), so the next save retries it.
          const draft = await loadMyDraft(d.user.id).catch(() => null);
          const held = draft ? { ...(typeof draft.org === 'string' && { org: draft.org }), ...(typeof draft.intro === 'string' && { intro: draft.intro }), ...(typeof draft.offer === 'string' && { offer: draft.offer }) } : {};
          const heldChips: Partial<Prefs> = Object.fromEntries(
            (['interests', 'skills', 'languages'] as const).flatMap((k) => (Array.isArray(draft?.[k]) && draft[k].every((x) => typeof x === 'string') ? [[k, draft[k]]] : [])),
          );
          setData((cur) => sessionRef.current?.userId === d.user.id
            ? { ...cur, onboarded: true, resumeAt: null, prefs: cleanPrefLists({ ...cur.prefs, ...mine.prefs, ...heldChips }), profile: { ...cur.profile, ...mine.profile, ...held } }
            : cur);
        }
        return { hasProfile: !!row };
      },
      signOut: async () => {
        await supabase?.auth.signOut();
        setRemote({ requests: [], messages: [] });
      },
      setPrefs,
      setProfile,
      saveExperiences: (xs) =>
        setData((d) => {
          const byId = new Map(d.prefs.experience.map((e) => [e.id, e]));
          xs.forEach((e) => byId.set(e.id, { ...e, skills: uniqueLabels(e.skills) }));
          return { ...d, prefs: { ...d.prefs, experience: sortExperiences([...byId.values()]).slice(0, EXP_LIMITS.entries) } };
        }),
      removeExperience: (id) => setData((d) => ({ ...d, prefs: { ...d.prefs, experience: d.prefs.experience.filter((e) => e.id !== id) } })),
      setShowDemoPeople: (v) => setData((d) => ({ ...d, showDemo: DEMO_ALLOWED && v })),
      setShowDemoEvents: (v) => setData((d) => ({ ...d, showDemoEvents: DEMO_ALLOWED && v })),
      setNearbyAlerts: (v) => setData((d) => ({ ...d, nearbyAlerts: v })),
      setNearbyPrefs: ({ radiusMi, cooldownH }) =>
        setData((d) => ({
          ...d,
          nearbyRadiusMi: radiusMi != null && (RADIUS_OPTIONS_MI as readonly number[]).includes(radiusMi) ? radiusMi : d.nearbyRadiusMi,
          nearbyCooldownH: cooldownH != null && cooldownH >= 1 && cooldownH <= 168 ? Math.round(cooldownH) : d.nearbyCooldownH,
        })),
      finishOnboarding: () => setData((d) => ({ ...d, onboarded: true })),
      setResumeAt: (s) => setData((d) => ({ ...d, resumeAt: s })),
      loadSample: () => { if (DEMO_ALLOWED) setData((d) => ({ ...d, ...SAMPLE, onboarded: true, resumeAt: null })); },
      sendRequest: async (personId, message) => {
        assertClean(message);
        if (isRemoteId(personId)) {
          await sendRemoteRequest(personId, message);
          await loadRemote();
          return;
        }
        const t = Date.now();
        const id = `r${t}`;
        setData((d) => ({
          ...d,
          requests: [...d.requests.filter((r) => !(r.personId === personId && r.status === 'cancelled')), { id, personId, message, status: 'requested', createdAt: t, updatedAt: t, respondAt: t + REPLY_DELAY_MS }],
          messages: { ...d.messages, [id]: [{ id: `m${t}`, from: 'me', text: message, at: t }] },
        }));
      },
      cancelRequest: async (id) => {
        if (isRemoteId(id)) {
          await setRemoteRequestStatus(id, 'cancelled');
          await loadRemote();
          return;
        }
        setData((d) => ({ ...d, requests: d.requests.map((r) => (r.id === id ? { ...r, status: 'cancelled', updatedAt: Date.now() } : r)) }));
      },
      respondRemote: async (id, status) => {
        await setRemoteRequestStatus(id, status);
        await loadRemote();
      },
      simulateReply: (id, status) => resolve(id, status, Date.now()),
      sendMessage: async (requestId, text) => {
        assertClean(text);
        if (isRemoteId(requestId)) {
          await sendRemoteMessage(requestId, text);
          await loadRemote();
          return;
        }
        const t = Date.now();
        setData((d) => ({ ...d, messages: { ...d.messages, [requestId]: [...(d.messages[requestId] ?? []), { id: `m${t}`, from: 'me', text, at: t }] } }));
      },
      respondIncoming: (id, state) =>
        setData((d) => {
          const i = d.incoming.find((x) => x.id === id);
          // Accepting a demo request starts its (local, simulated) chat with their request as the first message.
          const seed = state === 'accepted' && i && !d.messages[id]?.length ? { [id]: [{ id: `first-${id}`, from: 'them' as const, text: i.message, at: Date.now() }] } : {};
          return { ...d, incoming: d.incoming.map((x) => (x.id === id ? { ...x, state } : x)), messages: { ...d.messages, ...seed } };
        }),
      markRead,
      saveDoor: (door) => setData((d) => ({ ...d, doors: d.doors.some((x) => x.id === door.id) ? d.doors.map((x) => (x.id === door.id ? door : x)) : [...d.doors, door] })),
      endDoor: (id) => setData((d) => ({ ...d, doors: d.doors.map((x) => (x.id === id ? { ...x, endedAt: Date.now() } : x)) })),
      toggleCircle: (id) => setData((d) => { const j = d.joinedCircles ?? []; return { ...d, joinedCircles: j.includes(id) ? j.filter((x) => x !== id) : [...j, id] }; }),
      toggleSavedEvent: (id) => setData((d) => ({ ...d, savedEvents: d.savedEvents.includes(id) ? d.savedEvents.filter((x) => x !== id) : [...d.savedEvents, id] })),
      block: (personId) => {
        if (isRemoteId(personId)) blockRemote(personId).then(loadRemote).catch((e) => warn('Could not block', e));
        setData((d) => ({
          ...d,
          blocked: d.blocked.includes(personId) ? d.blocked : [...d.blocked, personId],
          requests: d.requests.map((r) => (r.personId === personId && r.status === 'requested' ? { ...r, status: 'cancelled', updatedAt: Date.now() } : r)),
        }));
      },
      unblock: (personId) => {
        if (isRemoteId(personId) && session) unblockRemote(session.userId, personId).catch((e) => warn('Could not unblock', e));
        setData((d) => ({ ...d, blocked: d.blocked.filter((x) => x !== personId) }));
      },
      report: (personId, reason) => {
        if (isRemoteId(personId)) reportRemote(personId, reason).catch((e) => warn('Could not report', e));
      },
      mute: (personId) => {
        if (isRemoteId(personId)) muteRemote(personId).catch((e) => warn('Could not mute', e));
        setData((d) => ({ ...d, muted: d.muted.includes(personId) ? d.muted : [...d.muted, personId] }));
      },
      unmute: (personId) => {
        if (isRemoteId(personId) && session) unmuteRemote(session.userId, personId).catch((e) => warn('Could not unmute', e));
        setData((d) => ({ ...d, muted: d.muted.filter((x) => x !== personId) }));
      },
      eventHidden: (e) => data.hiddenEvents.includes(e.id) || data.mutedHosts.includes(e.host) || remoteHiddenEvents.includes(e.id),
      hideEvent: (id) => setData((d) => ({ ...d, hiddenEvents: d.hiddenEvents.includes(id) ? d.hiddenEvents : [...d.hiddenEvents, id] })),
      reportEvent: (id, reason) => {
        if (session) reportEventRemote(id, reason).catch((e) => warn('Could not report event', e));
        setData((d) => ({ ...d, hiddenEvents: d.hiddenEvents.includes(id) ? d.hiddenEvents : [...d.hiddenEvents, id] }));
      },
      muteHost: (host) => setData((d) => ({ ...d, mutedHosts: d.mutedHosts.includes(host) ? d.mutedHosts : [...d.mutedHosts, host] })),
      restoreEvents: () => setData((d) => ({ ...d, hiddenEvents: [], mutedHosts: [] })),
      consent: isForeignConsent(data.consent, sessionUserId) ? null : data.consent ?? null,
      serverConsent,
      refreshConsent,
      acceptConsentNow: async () => {
        if (!sessionUserId || !supabase || sessionRef.current?.userId !== sessionUserId) return false;
        try {
          const { data: current, error } = await supabase.auth.getSession();
          if (error || !current.session || current.session.user.id !== sessionUserId) return false;
          return await saveConsentToSession(makeConsent(), current.session);
        } catch (e) {
          warn('Could not save consent', e);
          return false;
        }
      },
      aiShare: data.aiShare === true,
      setAiShare: (v) => setData((d) => ({ ...d, aiShare: v })),
      deleteAccount: async (password) => {
        await deleteMyAccount(password);
        await AsyncStorage.removeItem(KEY).catch(() => {});
        await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
        setRemote({ requests: [], messages: [] });
        setData(fresh());
      },
      reset: async () => {
        await AsyncStorage.removeItem(KEY).catch(() => {});
        await supabase?.auth.signOut();
        setRemote({ requests: [], messages: [] });
        setData(fresh());
      },
    }),
    [data, merged, hydrated, now, here, setHere, session, authReady, verification, refreshVerification, remoteHiddenEvents, idStatus, idRead, refreshId, serverConsent, refreshConsent, saveConsentToSession, applySession, sessionUserId, profileSync, sync, setPrefs, setProfile, markRead, resolve, loadRemote],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppContext);
  if (!c) throw new Error('useApp must be used inside AppProvider');
  return c;
}

/** Latest request with a person, in either direction (ignores cancelled ones so a new request can be sent). */
export function latestRequest(requests: ConnectionRequest[], personId: string) {
  return [...requests].sort((a, b) => a.updatedAt - b.updatedAt).reverse().find((r) => r.personId === personId && r.status !== 'cancelled');
}
