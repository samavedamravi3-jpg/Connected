import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Person } from '../../data/types';
import { builtInReply, type AssistantContext } from '../assistant';

const context: AssistantContext = {
  profile: { name: 'Test', lastName: '', status: 'student', org: '', intro: '', offer: '', photoUri: null },
  prefs: {
    field: null, fromField: null, challenges: [], wantTraits: [], languages: ['English'], meetMode: 'either', foods: [], diet: [],
    interests: [], skills: [], experience: [], showExperience: false, goals: [], goalOther: '', travelMi: 5, mode: 'seeking', shareMode: 'area', discoverable: true, availability: ['week'],
  },
  people: [], requests: [], blocked: [],
};

const person: Person = {
  id: 'test-person', name: 'Jordan Example', role: 'Developer', org: 'Example', status: 'early', field: 'tech', fieldPhrase: '',
  interests: [], skills: [], helpsWith: [], offers: ['mentorship'], availability: ['week'], areaName: 'Test area', coord: { latitude: 0, longitude: 0 },
  meets: 'public', hook: '', questions: [], bio: 'Synthetic test profile.', traits: [], helpTags: [], languages: ['English'], yearsExp: 2, foods: [], diet: [], isDemo: false,
};

test('first-message quick start reaches writing help instead of the general greeting', () => {
  for (const question of ['Help me write a first message', 'Hi, help me write a first message']) {
    const answer = builtInReply(question, context);
    assert.match(answer.text, /short and specific/);
    assert.doesNotMatch(answer.text, /What would help right now/);
  }
});

test('built-in app help works without fetching a provider', (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Network unavailable'); });
  const answer = builtInReply('What can you help me with in this app?', context);
  assert.equal(answer.source, 'built-in');
  assert.match(answer.text, /find your way around Connected/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('message suggestions name only available people, with no invented fallback person', () => {
  const empty = builtInReply('Help me write a first message', context);
  assert.deepEqual(empty.suggestions, ['Who should I connect with?']);
  const populated = builtInReply('Help me write a first message', { ...context, people: [person] });
  assert.ok(populated.suggestions?.includes('Help me message Jordan'));
});

test('blocked profiles are excluded from recommendations and named-person replies', () => {
  const blocked = { ...context, people: [person], blocked: [person.id] };
  assert.equal(builtInReply('Who should I connect with?', blocked).people?.length ?? 0, 0);
  const named = builtInReply('Tell me about Jordan', blocked);
  assert.equal(named.people?.length ?? 0, 0);
  assert.doesNotMatch(named.text, /Synthetic test profile/);
});

test('more-options reply gives a next step when there are no additional people', () => {
  const answer = builtInReply('Show more options', { ...context, people: [person] });
  assert.match(answer.text, /aren’t more people/);
  assert.equal(answer.actions?.[0].href, '/search');
});
