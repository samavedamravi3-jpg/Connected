/**
 * Everything that talks to Supabase. Screens and state call these functions; nothing else imports
 * the client directly. All reads go through row level security (see supabase/schema.sql).
 */
import { statusLabel } from '@/data/options';
import type {
  AvailabilityId, ChallengeId, DietId, Experience, FieldId, FoodId, GoalId, LatLng, MeetMode, Mode, Person, Prefs, Profile, RequestStatus, ShareMode, StatusId, TraitId,
} from '@/data/types';
import { AVATAR_BUCKET, SIGN_TTL_S, avatarPaths, isFresh, photoFields, toSigned, type Signed } from './avatar';
import { nameTerms } from './discovery';
import { cleanExperience } from './experience';
import { cleanPrefLists } from './lists';
import { parseRecs, type NearbyRec } from './nearbyPolicy';
import { DRAFT_REASONS, type DraftReason } from './profileSync';
import { fieldLabelShort } from './match';
import { assertClean, ContentRejectedError, dbError, experienceProblem, PROFILE_TEXT, profileRuleErrors, type FieldError } from './moderation';
import { supabase } from './supabase';
import { warn } from './log';

export type ProfileRow = {
  id: string;
  /** Only on your own row (my_profile()): moderation has hidden you from others. */
  hidden?: boolean;
  first_name: string;
  last_name: string;
  status: StatusId | null;
  org: string;
  intro: string;
  offer: string;
  field: FieldId | null;
  from_field: FieldId | null;
  mode: Mode;
  goals: GoalId[];
  challenges: ChallengeId[];
  want_traits: TraitId[];
  interests: string[];
  skills: string[];
  languages: string[];
  foods: FoodId[];
  diet: DietId[];
  availability: AvailabilityId[];
  meet_mode: MeetMode;
  share_mode: ShareMode;
  discoverable: boolean;
  show_experience?: boolean;
  area_name: string | null;
  area_lat: number | null;
  area_lng: number | null;
  /** Set only by the server (verify-email function); the database blocks clients from changing these. */
  verified?: boolean;
  verified_at?: string | null;
  verified_kind?: 'school' | 'work' | 'id' | null;
  id_verified?: boolean;
  id_verified_at?: string | null;
  updated_at?: string;
};

export type RemoteRequest = {
  id: string;
  from_user: string;
  to_user: string;
  message: string;
  status: RequestStatus;
  created_at: string;
  updated_at: string;
};

export type RemoteMessage = { id: string; request_id: string; sender: string; body: string; created_at: string };

const db = () => {
  if (!supabase) throw new Error('Backend not configured');
  return supabase;
};

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

/** What other people see about a real user, in the same shape as demo people. */
export function rowToPerson(r: ProfileRow): Person {
  const name = [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Connected member';
  const fieldWord = r.field ? fieldLabelShort(r.field) : 'their field';
  const hidden = r.area_lat == null || r.area_lng == null;
  const traits: TraitId[] = [];
  if (r.status === 'changing') traits.push('switcher');
  if (r.status === 'experienced') traits.push('senior');
  if (r.status === 'early') traits.push('near');
  return {
    id: r.id,
    name,
    role: statusLabel(r.status),
    org: r.org || (r.field ? fieldWord.charAt(0).toUpperCase() + fieldWord.slice(1) : 'Connected'),
    status: r.status ?? 'early',
    field: r.field ?? 'tech',
    fieldPhrase: fieldWord,
    interests: r.interests ?? [],
    skills: r.skills ?? [],
    helpsWith: r.offer ? [r.offer] : r.mode === 'seeking' ? ['Swapping notes with people at the same stage'] : ['Sharing what they’ve learned'],
    offers: r.mode === 'seeking' ? ['peers'] : ['mentorship', 'advice', 'peers'],
    availability: r.availability?.length ? r.availability : ['week'],
    areaName: hidden ? 'Meets at public places' : r.area_name || 'Nearby',
    coord: hidden ? { latitude: 0, longitude: 0 } : // placeholder only; areaHidden is checked wherever coord is shown
     { latitude: r.area_lat!, longitude: r.area_lng! },
    areaHidden: hidden,
    meets: r.meet_mode === 'video' ? 'video' : r.meet_mode === 'inperson' ? 'public' : 'both',
    hook: r.org ? `are at ${r.org}` : `are in ${fieldWord}`,
    questions: ['How did you get started?', 'What do you wish you had known earlier?', 'What would you do in my position?'],
    bio: r.intro || r.offer || 'New to Connected.',
    traits,
    helpTags: [],
    languages: r.languages?.length ? r.languages : ['English'],
    yearsExp: 0,
    foods: r.foods ?? [],
    diet: r.diet ?? [],
    isDemo: false,
    verified: !!r.verified,
    idVerified: !!r.id_verified,
  };
}

type AreaCols = 'area_name' | 'area_lat' | 'area_lng';
/** Your row to save. The area columns are left out when there's no fresh position yet, so the saved area is kept. */
export type MyRow = Omit<ProfileRow, 'hidden' | AreaCols | 'verified' | 'verified_at' | 'verified_kind' | 'id_verified' | 'id_verified_at'> & Partial<Pick<ProfileRow, AreaCols>>;

export function myRow(userId: string, profile: Profile, prefs: Prefs, here: { coord: LatLng; label: string } | null): MyRow {
  prefs = cleanPrefLists(prefs);
  const keepArea = prefs.shareMode === 'area' && !here;
  const row: MyRow = {
    id: userId,
    first_name: profile.name.trim().slice(0, PROFILE_TEXT.first_name.max),
    last_name: profile.lastName.trim().slice(0, PROFILE_TEXT.last_name.max),
    status: profile.status,
    org: profile.org.trim().slice(0, PROFILE_TEXT.org.max),
    intro: profile.intro.slice(0, PROFILE_TEXT.intro.max),
    offer: profile.offer.slice(0, PROFILE_TEXT.offer.max),
    field: prefs.field,
    from_field: prefs.fromField,
    mode: prefs.mode,
    goals: prefs.goals,
    challenges: prefs.challenges,
    want_traits: prefs.wantTraits,
    interests: prefs.interests,
    skills: prefs.skills,
    languages: prefs.languages,
    foods: prefs.foods,
    diet: prefs.diet,
    availability: prefs.availability,
    meet_mode: prefs.meetMode,
    share_mode: prefs.shareMode,
    discoverable: prefs.discoverable,
    show_experience: prefs.showExperience,
    // Rounded again by the database; "public places only" stores no area at all.
    area_name: prefs.shareMode === 'area' && here ? (here.label === 'you' ? null : here.label) : null,
    area_lat: prefs.shareMode === 'area' && here ? Math.round(here.coord.latitude * 100) / 100 : null,
    area_lng: prefs.shareMode === 'area' && here ? Math.round(here.coord.longitude * 100) / 100 : null,
  };
  if (keepArea) {
    delete row.area_name;
    delete row.area_lat;
    delete row.area_lng;
  }
  return row;
}

/** Turn your stored row back into app preferences and profile (used after signing in). */
export function rowToMine(r: ProfileRow): { profile: Partial<Profile>; prefs: Partial<Prefs> } {
  return {
    profile: { name: r.first_name, lastName: r.last_name, status: r.status, org: r.org, intro: r.intro, offer: r.offer },
    prefs: cleanPrefLists({
      field: r.field, fromField: r.from_field, mode: r.mode, goals: r.goals, challenges: r.challenges, wantTraits: r.want_traits,
      interests: r.interests, skills: r.skills, languages: r.languages, foods: r.foods, diet: r.diet, availability: r.availability,
      meetMode: r.meet_mode, shareMode: r.share_mode, discoverable: r.discoverable, showExperience: r.show_experience ?? false,
    }),
  };
}

/**
 * Columns the app may read on other people's rows (the database grants SELECT on exactly these; keep in sync with
 * supabase/migrations/20261116175809_review_fixes.sql). Your own full row comes from my_profile().
 */
export const PUBLIC_PROFILE_COLUMNS =
  'id, first_name, last_name, status, org, intro, offer, field, mode, interests, skills, languages, foods, diet, availability, meet_mode, discoverable, area_name, area_lat, area_lng, verified, id_verified';

/** Your own row, every column (my_profile() runs as the owner and returns only auth.uid()'s row). */
export async function loadMyRow(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await db().rpc('my_profile').maybeSingle();
  if (error) throw error;
  const row = (data as ProfileRow | null) ?? null;
  return row && row.id === userId ? row : null;
}

export const RATE_LIMITED_MESSAGE = 'You’ve made a lot of profile changes. Try again in a few minutes.';

/**
 * Saves your profile through the profile-write edge function (the database no longer accepts direct profile writes).
 * Resolves `{ held }` when some text is kept as a private draft because the server couldn't review it yet.
 * Throws ContentRejectedError (per-field reasons) when the rules or the review said no; nothing is saved then.
 */
export async function saveMyRow(row: MyRow): Promise<{ held: string[]; reason?: DraftReason } | void> {
  const local = profileRuleErrors(row);
  if (Object.keys(local).length) throw new ContentRejectedError(local);
  const { data, error } = await db().functions.invoke('profile-write', { body: { row } });
  if (!error) {
    const d = data as { status?: string; held?: string[]; reason?: string } | null;
    // `reason` is absent from older profile-write deployments, and anything unknown is ignored (generic copy).
    if (d?.status === 'draft') return { held: Array.isArray(d.held) ? d.held : [], reason: DRAFT_REASONS.includes(d.reason ?? '') ? (d.reason as DraftReason) : undefined };
    if (d?.status === 'published') return;
    throw new Error('Unexpected answer from profile-write');
  }
  const res = (error as { context?: Response }).context;
  const body = (res && typeof res.json === 'function' ? await res.json().catch(() => null) : null) as { fields?: Record<string, FieldError> } | null;
  if (res?.status === 422) throw new ContentRejectedError(body?.fields ?? {});
  if (res?.status === 429) throw Object.assign(new Error(RATE_LIMITED_MESSAGE), { code: 'rate_limited' });
  throw error;
}

export type MyDraft = { org?: string; intro?: string; offer?: string; area_name?: string; interests?: string[]; skills?: string[]; languages?: string[] };

/** Your profile text and custom chips held back for review (only you can read them), or null. */
export async function loadMyDraft(userId: string): Promise<MyDraft | null> {
  const { data, error } = await db().from('profile_drafts').select('fields').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return ((data as { fields?: Record<string, unknown> } | null)?.fields as MyDraft | undefined) ?? null;
}

export async function fetchNearby(center: LatLng, radiusMi: number): Promise<Person[]> {
  // The database filters by distance (nearest first), clamps the radius to 100 miles, pages at 150 and rate limits this call.
  const { data, error } = await db().rpc('nearby_profiles', { lat: center.latitude, lng: center.longitude, radius_mi: Math.min(radiusMi, 100), max_rows: 150, skip: 0 });
  if (error) throw error;
  return withPhotos(await withExperience(((data ?? []) as ProfileRow[]).map(rowToPerson)));
}

/** Everyone you're allowed to see (for search and the assistant). RLS filters the rows. */
export async function fetchVisible(myId: string): Promise<Person[]> {
  const { data, error } = await db().from('profiles').select(PUBLIC_PROFILE_COLUMNS).neq('id', myId).eq('discoverable', true).order('id').limit(300);
  if (error) throw error;
  return withPhotos(await withExperience(((data ?? []) as ProfileRow[]).map(rowToPerson)));
}

export const SEARCH_PAGE = 20;

/**
 * Name, organization or area search across every member you're allowed to see, anywhere (row level security hides
 * unverified, hidden, blocked and private people). Every word must match one of those fields. Paged.
 */
export async function searchMembers(myId: string, query: string, offset = 0): Promise<{ people: Person[]; more: boolean }> {
  const terms = nameTerms(query);
  if (!terms.length) return { people: [], more: false };
  let q = db().from('profiles').select(PUBLIC_PROFILE_COLUMNS).neq('id', myId).eq('discoverable', true);
  for (const t of terms) q = q.or(['first_name', 'last_name', 'org', 'area_name'].map((c) => `${c}.ilike.*${t}*`).join(','));
  const { data, error } = await q.order('first_name').order('last_name').order('id').range(offset, offset + SEARCH_PAGE); // one extra row says whether there's more
  if (error) throw error;
  const rows = (data ?? []) as ProfileRow[];
  return { people: await withPhotos(await withExperience(rows.slice(0, SEARCH_PAGE).map(rowToPerson))), more: rows.length > SEARCH_PAGE };
}

/**
 * Saves your position for alerts. The database rounds it (about a mile), ignores it for "public places only", allows 30
 * position changes an hour and refuses a jump of more than 25 miles within 10 minutes.
 */
export async function setMyArea(at: LatLng): Promise<void> {
  const { error } = await db().rpc('set_my_area', { lat: at.latitude, lng: at.longitude });
  if (error?.message?.includes('implausible_move')) throw new Error('your position jumped too far. It resumes in about 10 minutes.');
  if (error?.code === '54000') throw new Error('you’ve moved a lot this hour. It resumes shortly.');
  if (error) throw error;
}

/**
 * Nearby recommendations (alert_candidates). No coordinates are sent: the server measures from YOUR stored coarse area
 * (set_my_area) with YOUR saved alert radius, and returns only id, first name + last initial, a distance bucket and
 * the shared labels / intents that justify it. Empty unless you're a real member with nearby alerts switched on.
 */
export async function fetchNearbyRecs(): Promise<NearbyRec[]> {
  const { data, error } = await db().rpc('alert_candidates');
  if (error) throw error;
  return parseRecs(data);
}

export type NearbyAlertPrefs = { enabled: boolean; radiusMi: number; cooldownH: number };

/** Your saved proximity alert settings, or null if you never saved any. */
export async function loadNearbyAlertPrefs(userId: string): Promise<NearbyAlertPrefs | null> {
  const { data, error } = await db().from('nearby_alert_prefs').select('alerts_enabled, alert_radius_mi, cooldown_hours').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const r = data as { alerts_enabled: boolean; alert_radius_mi: number | string; cooldown_hours: number } | null;
  return r ? { enabled: r.alerts_enabled, radiusMi: Number(r.alert_radius_mi), cooldownH: r.cooldown_hours } : null;
}

/** Saves them through the validating RPC (the table itself is read-only for the app). */
export async function saveNearbyAlertPrefs(p: NearbyAlertPrefs): Promise<void> {
  const { error } = await db().rpc('set_nearby_alert_prefs', { p_enabled: p.enabled, p_radius_mi: p.radiusMi, p_cooldown_hours: p.cooldownH });
  if (error) throw error;
}

export async function fetchPeopleByIds(ids: string[]): Promise<Person[]> {
  if (!ids.length) return [];
  const { data, error } = await db().from('profiles').select(PUBLIC_PROFILE_COLUMNS).in('id', ids);
  if (error) throw error;
  return withPhotos(await withExperience(((data ?? []) as ProfileRow[]).map(rowToPerson)));
}

// ---------------------------------------------------------------------------
// Experience
// ---------------------------------------------------------------------------

type ExperienceRow = { id: string; user_id: string; title: string; org: string; start_month: string; end_month: string | null; description: string; skills: string[] };

const rowToExperience = (r: ExperienceRow): Experience =>
  cleanExperience({ id: r.id, title: r.title, org: r.org, start: r.start_month, end: r.end_month, description: r.description, skills: r.skills });

export async function fetchMyExperiences(userId: string): Promise<Experience[]> {
  const { data, error } = await db().from('experiences').select('*').eq('user_id', userId).order('start_month', { ascending: false }).limit(30);
  if (error) throw error;
  return ((data ?? []) as ExperienceRow[]).map(rowToExperience);
}

/** Makes the stored list match `list`: upserts every entry and removes the ones you deleted. */
export async function syncMyExperiences(userId: string, list: Experience[]): Promise<void> {
  const problem = list.map(experienceProblem).find(Boolean);
  if (problem) throw new Error(problem);
  if (list.length) {
    const rows = list.map((e) => ({ id: e.id, user_id: userId, title: e.title, org: e.org, start_month: e.start, end_month: e.end, description: e.description, skills: e.skills }));
    const { error } = await db().from('experiences').upsert(rows);
    if (error) throw dbError(error);
  }
  const del = db().from('experiences').delete().eq('user_id', userId);
  const { error } = list.length ? await del.not('id', 'in', `(${list.map((e) => e.id).join(',')})`) : await del;
  if (error) throw error;
}

/** Adds each person's visible experience. RLS returns only rows they chose to show. */
async function withExperience(people: Person[]): Promise<Person[]> {
  if (!people.length) return people;
  const { data, error } = await db().from('experiences').select('*').in('user_id', people.map((p) => p.id)).limit(2000);
  if (error) return people;
  const by = new Map<string, Experience[]>();
  for (const r of (data ?? []) as ExperienceRow[]) by.set(r.user_id, [...(by.get(r.user_id) ?? []), rowToExperience(r)]);
  return people.map((p) => (by.has(p.id) ? { ...p, experience: by.get(p.id) } : p));
}

// ---------------------------------------------------------------------------
// Profile photos (private bucket, signed URLs; see src/lib/avatar.ts)
// ---------------------------------------------------------------------------

const signedPhotos = new Map<string, Signed>();
/** Signed photo links belong to the account that asked for them: drop them on sign-out or account switch. */
export const clearPhotoCache = () => signedPhotos.clear();

/**
 * Adds signed photo URLs. Storage signs only objects the caller may read (the owner's profile audience), and a missing
 * photo comes back as a per-item error, so no profile column is needed. Never fails the people load.
 */
async function withPhotos(people: Person[]): Promise<Person[]> {
  const now = Date.now();
  const need = people.flatMap((p) => Object.values(avatarPaths(p.id))).filter((path) => !isFresh(signedPhotos.get(path), now));
  try {
    for (let i = 0; i < need.length; i += 200) {
      const { data, error } = await db().storage.from(AVATAR_BUCKET).createSignedUrls(need.slice(i, i + 200), SIGN_TTL_S);
      if (error) throw error;
      for (const item of data ?? []) if (item.path) signedPhotos.set(item.path, toSigned(item, now));
    }
  } catch (e) {
    warn('Could not load profile photos', e);
  }
  return people.map((p) => ({ ...p, ...photoFields(p.id, signedPhotos) }));
}

/** Uploads (or replaces) your photo: both JPEGs, already resized and re-encoded on the phone. */
export async function uploadMyPhoto(userId: string, full: ArrayBuffer, thumb: ArrayBuffer): Promise<void> {
  const paths = avatarPaths(userId);
  for (const [path, body] of [[paths.full, full], [paths.thumb, thumb]] as const) {
    const { error } = await db().storage.from(AVATAR_BUCKET).upload(path, body, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
    if (error) throw error;
  }
}

export async function deleteMyPhoto(userId: string): Promise<void> {
  const { error } = await db().storage.from(AVATAR_BUCKET).remove(Object.values(avatarPaths(userId)));
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Requests and messages
// ---------------------------------------------------------------------------

export async function fetchMyRequests(): Promise<RemoteRequest[]> {
  const { data, error } = await db().from('connection_requests').select('*').order('updated_at', { ascending: false }).limit(200);
  if (error) throw error;
  return (data ?? []) as RemoteRequest[];
}

export async function sendRemoteRequest(toUser: string, message: string): Promise<RemoteRequest> {
  assertClean(message);
  const { data, error } = await db().from('connection_requests').insert({ to_user: toUser, message: message.slice(0, 600) }).select('*').single();
  if (error) throw dbError(error);
  return data as RemoteRequest;
}

export async function setRemoteRequestStatus(id: string, status: Exclude<RequestStatus, 'requested'>): Promise<void> {
  const { error } = await db().from('connection_requests').update({ status }).eq('id', id);
  if (error) throw refused(error, status === 'accepted' ? 'This request can’t be accepted right now.' : 'This request can’t be changed any more.');
}

/** The database refused it (permissions or a rule): say so in words, since retrying the same thing won't help. */
function refused(error: { code?: string; message?: string }, words: string): Error {
  return error.code === '42501' || error.code === 'P0001' ? new Error(words) : dbError(error);
}

export async function fetchMessages(requestIds: string[]): Promise<RemoteMessage[]> {
  if (!requestIds.length) return [];
  const { data, error } = await db().from('messages').select('*').in('request_id', requestIds).order('created_at', { ascending: true }).limit(1000);
  if (error) throw error;
  return (data ?? []) as RemoteMessage[];
}

export async function sendRemoteMessage(requestId: string, body: string): Promise<void> {
  assertClean(body);
  const { error } = await db().from('messages').insert({ request_id: requestId, body: body.slice(0, 2000) });
  if (error) throw error.message?.includes('content_blocked') ? dbError(error) : refused(error, 'Connected didn’t accept this message. This chat may no longer be open to new messages.');
}

export async function blockRemote(personId: string): Promise<void> {
  const { error } = await db().from('blocks').upsert({ blocked: personId }, { ignoreDuplicates: true });
  if (error) throw error;
}

export async function unblockRemote(myId: string, personId: string): Promise<void> {
  const { error } = await db().from('blocks').delete().eq('blocker', myId).eq('blocked', personId);
  if (error) throw error;
}

/** One report per reporter per subject: a second report of the same person or event is not an error. */
export async function reportRemote(personId: string, reason: string): Promise<void> {
  const { error } = await db().from('reports').insert({ reported: personId, reason });
  if (error && error.code !== '23505') throw error;
}

export async function reportEventRemote(eventId: string, reason: string): Promise<void> {
  const { error } = await db().from('reports').insert({ subject_kind: 'event', subject_id: eventId, reason });
  if (error && error.code !== '23505') throw error;
}

export async function muteRemote(personId: string): Promise<void> {
  const { error } = await db().from('mutes').upsert({ muted: personId }, { ignoreDuplicates: true });
  if (error) throw error;
}

export async function unmuteRemote(myId: string, personId: string): Promise<void> {
  const { error } = await db().from('mutes').delete().eq('muter', myId).eq('muted', personId);
  if (error) throw error;
}

/** Events reported by 3+ different people. The app hides them. */
export async function fetchHiddenEventIds(): Promise<string[]> {
  const { data, error } = await db().rpc('hidden_event_ids');
  if (error) throw error;
  return (data ?? []) as string[];
}

/** Live updates for your requests and messages. Returns an unsubscribe function. */
export function subscribeToMine(userId: string, onChange: () => void): () => void {
  if (!supabase) return () => {};
  const channel = supabase
    .channel(`mine-${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'connection_requests', filter: `to_user=eq.${userId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'connection_requests', filter: `from_user=eq.${userId}` }, onChange)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, onChange)
    .subscribe();
  return () => {
    supabase?.removeChannel(channel);
  };
}

/** True for ids that belong to real (backend) people rather than built-in demo profiles. */
export const isRemoteId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

// ---------------------------------------------------------------------------
// Consent and account deletion
// ---------------------------------------------------------------------------

/** Saves which Terms/Privacy version this account accepted, and when (the server stamps the time). */
export async function recordConsentRemote(termsVersion: string, privacyVersion: string, accessToken: string): Promise<void> {
  // This one request uses the session that accepted, even if the shared client switches accounts meanwhile.
  const { error } = await db().rpc('record_consent', { p_terms: termsVersion, p_privacy: privacyVersion, p_adult: true })
    .setHeader('Authorization', `Bearer ${accessToken}`);
  if (error) throw error;
}

/** This account's saved Terms/18+ acceptance. `error` = the read failed (not "no row"). */
export async function fetchMyConsent(userId: string): Promise<{ error: boolean; row: { adult_confirmed: boolean; terms_version: string; privacy_version: string } | null }> {
  const { data, error } = await db().from('consents').select('adult_confirmed, terms_version, privacy_version').eq('user_id', userId).maybeSingle();
  return { error: !!error, row: data ?? null };
}

export type DeleteResult = { ok: true; stripe: 'redaction_requested' | 'none'; sessions?: number };

/**
 * Deletes the signed-in account on the server. The server checks the password again (re-authentication) and the typed
 * confirmation, asks Stripe to redact the ID check, removes photos, then deletes the account and every row tied to it.
 */
export async function deleteMyAccount(password: string): Promise<DeleteResult> {
  const { data, error } = await db().functions.invoke('delete-account', { body: { password, confirm: 'DELETE' } });
  if (error) {
    let code = 'failed';
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body && typeof body.error === 'string') code = body.error;
    } catch {
      /* keep the generic code */
    }
    throw new Error(code);
  }
  return data as DeleteResult;
}
