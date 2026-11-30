import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SYSTEM, cleanEntries, parseBody } from '../../../supabase/functions/_shared/assistantCore';

test('parseBody validates shape, trims history and requires a final user message', () => {
  assert.equal(typeof parseBody('nope'), 'string');
  assert.equal(typeof parseBody(JSON.stringify({ messages: [] })), 'string');
  assert.equal(typeof parseBody(JSON.stringify({ messages: [{ role: 'assistant', content: 'hi' }] })), 'string');
  const ok = parseBody(JSON.stringify({ messages: [{ role: 'assistant', content: 'greeting' }, { role: 'user', content: 'x'.repeat(9000) }], context: 'c'.repeat(30000) }));
  assert.ok(typeof ok !== 'string');
  if (typeof ok !== 'string') { assert.equal(ok.messages.length, 1); assert.equal(ok.messages[0].content.length, 2000); assert.equal(ok.context.length, 12000); }
});

test('cleanEntries drops malformed model output and clamps fields', () => {
  const out = cleanEntries({ experiences: [
    { title: 'Eng', org: 'Acme', start: '2020-01', end: null, description: 'd', skills: ['a', 'a', 'b'] },
    { title: 'Bad date', org: 'X', start: '2020-13', end: null, description: '', skills: [] },
    { title: 'Ends before start', org: 'X', start: '2020-05', end: '2020-01', description: '', skills: [] },
  ] });
  assert.equal(out.length, 1); assert.deepEqual(out[0].skills, ['a', 'b']);
  assert.deepEqual(cleanEntries('garbage'), []);
});

test('the system prompt does not call real members demo profiles', () => assert.doesNotMatch(SYSTEM, /demo profiles/i));
