/**
 * Connected is for professional connections only. This keeps social listings out of event views, and picks the
 * event that best fits your career profile (field, goals, challenges, interests and skills).
 */
import type { CommunityEvent, GoalId, Prefs } from '../data/types';

type Ev = Pick<CommunityEvent, 'id' | 'title' | 'description' | 'category' | 'field' | 'start' | 'host'>;

const SOCIAL = /\b(party|parties|trivia|yoga|dating|singles|speed[- ]dating|bar crawl|pub crawl|karaoke|game night|board games?|book club|wine tasting|beer tasting|brunch|salsa|bachata|dance class|hiking|run club|running club|meditation|movie night|craft night|paint(ing)? (and|&) sip|bingo|poker|drag show|concert|festival)\b/i;
const PRO = /\b(career|job|jobs|hiring|recruit\w*|resume|interview\w*|network\w*|mixer|founder\w*|startup\w*|developer\w*|engineer\w*|tech|hackathon|panel|workshop|industry|professional\w*|business|finance|fintech|design\w*|portfolio|mentor\w*|summit|conference|product|data|marketing|nurs\w*|health\w*|educat\w*|teacher\w*|apprentice\w*|internship\w*|entrepreneur\w*|leadership|investor\w*|pitch)\b/i;

/** False for social listings (trivia, yoga, parties…) unless they're clearly framed around work. */
export function isProfessional(e: Pick<CommunityEvent, 'title' | 'description'>): boolean {
  const text = `${e.title} ${e.description}`;
  return !SOCIAL.test(text) || PRO.test(e.title);
}

const GOAL_CAT: Partial<Record<GoalId, CommunityEvent['category']>> = {
  recruiting: 'career', advice: 'career', mentorship: 'networking', peers: 'networking', collab: 'hackathon',
};
const GOAL_WORD: Partial<Record<GoalId, string>> = {
  recruiting: 'recruiting insights', advice: 'career advice', mentorship: 'mentorship', peers: 'meeting peers', collab: 'collaborators',
};
const CHALLENGE_CAT: Record<string, CommunityEvent['category']> = {
  interviews: 'career', resume: 'career', hiring: 'career', start: 'career', switching: 'career', credentials: 'career',
  network: 'networking', skills: 'hackathon', team: 'hackathon',
};

export type Match = { score: number; reasons: string[] };

/** How well an event fits you, with short reasons in plain words ("In your field", "Career advice"). */
export function scoreEvent(e: Ev, prefs: Pick<Prefs, 'field' | 'fromField' | 'goals' | 'challenges' | 'interests' | 'skills'>, now: number, fieldName?: string): Match {
  let score = 0;
  const reasons: string[] = [];
  if (prefs.field && e.field === prefs.field) { score += 4; reasons.push(fieldName ? `In ${fieldName}` : 'In your field'); }
  else if (prefs.fromField && e.field === prefs.fromField) score += 1;
  const goal = prefs.goals.find((g) => GOAL_CAT[g] === e.category);
  if (goal) { score += 2; reasons.push(`Good for ${GOAL_WORD[goal]}`); }
  if (prefs.challenges.some((c) => CHALLENGE_CAT[c] === e.category)) score += 1;
  const text = `${e.title} ${e.description}`.toLowerCase();
  const words = [...prefs.interests, ...prefs.skills].filter((w) => w.length > 2 && text.includes(w.toLowerCase())).slice(0, 2);
  if (words.length) { score += words.length; reasons.push(`Mentions ${words.join(' and ')}`); }
  const days = (e.start - now) / 864e5;
  if (days >= 0 && days <= 7) score += 1;
  return { score, reasons };
}

/** The best-fitting professional event, if any fits well enough to be worth a notification. */
export function bestMatch<T extends Ev>(events: T[], prefs: Parameters<typeof scoreEvent>[1], now: number, fieldName?: string, min = 3): { event: T; match: Match } | null {
  let best: { event: T; match: Match } | null = null;
  for (const event of events) {
    if (event.start < now - 36e5 || !isProfessional(event)) continue;
    const match = scoreEvent(event, prefs, now, fieldName);
    if (match.score >= min && (!best || match.score > best.match.score || (match.score === best.match.score && event.start < best.event.start))) best = { event, match };
  }
  return best;
}
