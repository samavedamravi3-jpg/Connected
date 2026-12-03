import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { closeToMap } from '../closeScreen';

function fake(history: boolean) {
  const calls: string[] = [];
  return { calls, canGoBack: () => history, back: () => { calls.push('back'); }, replace: (h: '/') => { calls.push(`replace ${h}`); } };
}

test('Close goes back when there is history, and to the map when there is none', () => {
  const opened = fake(true);
  closeToMap(opened);
  assert.deepEqual(opened.calls, ['back']);
  const landed = fake(false); // reload or link straight into the screen
  closeToMap(landed);
  assert.deepEqual(landed.calls, ['replace /']);
});

test('the assistant closes that way and is an ordinary screen, not a native modal that can hang on dismiss', () => {
  const screen = readFileSync('src/app/assistant.tsx', 'utf8');
  assert.match(screen, /closeToMap\(router\)/);
  assert.doesNotMatch(screen, /router\.back\(\)/);
  const options = /name="assistant" options=\{\{([^}]*)\}\}/.exec(readFileSync('src/app/_layout.tsx', 'utf8'));
  assert.ok(options);
  assert.doesNotMatch(options[1], /presentation|gestureEnabled/);
});
