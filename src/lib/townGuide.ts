/**
 * The town guide: answers "what's on here?" questions about one town's events.
 *
 * - Built-in (always works, no network): matches the question to a few intents (weekend, free, tonight, meeting
 *   people, careers, hackathons, closest, your field) and picks events from the town's list.
 * - Claude (when EXPO_PUBLIC_ASSISTANT_URL is set and the user allowed AI suggestions): the same event list goes to
 *   the existing assistant proxy with the question; the reply names events by id, which we turn back into cards.
 *   Only public event listings and the question are sent, never profile or chat text.
 */
import type { CommunityEvent, LatLng } from '../data/types';
import { distanceMi } from './geo';
import { aiAllowed } from './aiConsent';
import { aiHeaders } from './aiAuth';

export type GuideEvent = Pick<CommunityEvent, 'id' | 'title' | 'category' | 'start' | 'end' | 'cost' | 'venue' | 'areaName' | 'online' | 'coord' | 'field'>;
export type GuideAnswer = { text: string; ids: string[]; source: 'claude' | 'built-in' };
export type GuideCtx = { town: string; events: GuideEvent[]; now: number; here?: LatLng | null; field?: string | null };

export const GUIDE_STARTERS = ['What’s on this weekend?', 'Anything free?', 'Best for meeting people', 'Closest to me', 'Something tonight'];

const isFree = (e: GuideEvent) => e.cost.toLowerCase().startsWith('free');
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
const day = (t: number) => new Date(t).toLocaleDateString([], { weekday: 'long' });
const list = (es: GuideEvent[]) => es.map((e) => e.title).join(', ');

/** Next Friday 00:00 to Sunday 23:59 (this weekend if it's already the weekend). */
function weekend(now: number): [number, number] {
  const d = new Date(now);
  const dow = d.getDay(); // 0 Sun … 6 Sat
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  if (dow !== 0 && dow < 5) start.setDate(start.getDate() + (5 - dow));
  if (dow === 0) start.setDate(start.getDate() - 2);
  const end = new Date(start);
  end.setDate(end.getDate() + (start.getDay() === 5 ? 2 : start.getDay() === 6 ? 1 : 0));
  end.setHours(23, 59, 59, 999);
  return [Math.max(start.getTime(), now), end.getTime()];
}

export function builtInGuide(q: string, c: GuideCtx): GuideAnswer {
  const up = c.events.filter((e) => e.end > c.now).sort((a, b) => a.start - b.start);
  const out = (text: string, es: GuideEvent[]): GuideAnswer => ({ text, ids: es.slice(0, 3).map((e) => e.id), source: 'built-in' });
  if (!up.length) return out(`Nothing is listed in ${c.town} right now. Try a neighboring town, or check back later: new listings come in through the week.`, []);
  const s = q.toLowerCase();

  if (/weekend|saturday|sunday|friday/.test(s)) {
    const [a, b] = weekend(c.now);
    const es = up.filter((e) => e.start <= b && e.end >= a);
    return es.length ? out(`This weekend in ${c.town}: ${es.length === 1 ? 'one pick' : `${es.length} things on`}.`, es) : out(`Nothing this weekend in ${c.town}. The next few:`, up);
  }
  if (/tonight|today|now|soon/.test(s)) {
    const es = up.filter((e) => sameDay(e.start, c.now));
    return es.length ? out(`Happening today in ${c.town}:`, es) : out(`Nothing else today. Soonest is ${up[0].title} on ${day(up[0].start)}.`, up);
  }
  if (/free|cheap|cost|price|money/.test(s)) {
    const es = up.filter(isFree);
    return es.length ? out(`${es.length} free event${es.length === 1 ? '' : 's'} in ${c.town}. Soonest first:`, es) : out(`Everything here has a small fee. The lowest-key ones:`, up);
  }
  if (/hack|build|code|make/.test(s)) {
    const es = up.filter((e) => e.category === 'hackathon');
    return es.length ? out(`Building something? Try these:`, es) : out(`No hackathons in ${c.town} right now. Uptown and University City usually have more.`, up);
  }
  if (/job|career|hire|hiring|resume|interview/.test(s)) {
    const es = up.filter((e) => e.category === 'career');
    return es.length ? out(`Career events in ${c.town}:`, es) : out(`No career events here right now. Networking events are a good way in:`, up);
  }
  if (/close|near|walk|drive|far/.test(s)) {
    if (!c.here) return out(`Set your area on the Events tab and I can sort by distance. Meanwhile, the next few:`, up);
    const es = up.filter((e) => !e.online).sort((a, b) => distanceMi(c.here!, a.coord) - distanceMi(c.here!, b.coord));
    return es.length ? out(`Closest to you: ${es[0].title}, about ${Math.max(1, Math.round(distanceMi(c.here, es[0].coord)))} mi away.`, es) : out(`These are all online, so distance doesn’t matter:`, up);
  }
  if (/people|meet|network|social|friends|mixer/.test(s)) {
    const es = up.filter((e) => e.category === 'networking');
    return es.length ? out(`Good for meeting people. Small, casual ones first:`, es) : out(`No mixers right now, but these still draw a crowd:`, up);
  }
  if (c.field && /field|me|for me|my/.test(s)) {
    const es = up.filter((e) => e.field === c.field);
    if (es.length) return out(`Picked for your field:`, es);
  }
  return out(`Here’s what’s coming up in ${c.town}: ${list(up.slice(0, 3))}. Ask about free events, this weekend, or meeting people.`, up);
}

/** Claude through the existing proxy when allowed, else the built-in guide. */
export async function askTownGuide(q: string, c: GuideCtx): Promise<GuideAnswer> {
  const url = process.env.EXPO_PUBLIC_ASSISTANT_URL;
  const up = c.events.filter((e) => e.end > c.now).slice(0, 25);
  if (!url || !aiAllowed() || !up.length) return builtInGuide(q, c);
  const headers = await aiHeaders();
  if (!headers) return builtInGuide(q, c);
  const context = [
    `TOWN: ${c.town}. NOW: ${new Date(c.now).toString()}.`,
    `EVENTS (id | title | type | start | cost | place):`,
    ...up.map((e) => `${e.id} | ${e.title} | ${e.category} | ${new Date(e.start).toLocaleString()} | ${e.cost} | ${e.online ? 'Online' : `${e.venue}, ${e.areaName}`}`),
  ].join('\n');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        messages: [{ role: 'user', content: `${q}\n\nAnswer as a friendly local guide in at most 2 short sentences, using only the events listed. Then on the last line write IDS: followed by up to 3 event ids you recommend, comma separated.` }],
        context,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return builtInGuide(q, c);
    const raw = ((await res.json()) as { text?: string }).text ?? '';
    const known = new Set(up.map((e) => e.id));
    const idLine = raw.match(/IDS:\s*(.*)$/im)?.[1] ?? '';
    const ids = idLine.split(/[\s,]+/).filter((x) => known.has(x)).slice(0, 3);
    const text = raw.replace(/IDS:.*$/im, '').trim();
    return text ? { text, ids, source: 'claude' } : builtInGuide(q, c);
  } catch {
    return builtInGuide(q, c);
  } finally {
    clearTimeout(timer);
  }
}
