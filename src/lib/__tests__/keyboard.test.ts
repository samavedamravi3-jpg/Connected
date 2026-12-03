import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

// Source guards: React Native's KeyboardAvoidingView measures itself inside an iOS page sheet but the keyboard on the
// screen, so it under-compensates by the sheet's top gap and the bottom of the view stays under the keyboard.
const src = (f: string) => readFileSync(join(__dirname, '..', '..', f), 'utf8');

test('a chat opened from the profile sheet replaces it, so the keyboard maths stay full screen', () => {
  const src = readFileSync('src/app/person/[id].tsx', 'utf8');
  assert.doesNotMatch(src, /router\.push\(\{ pathname: '\/chat/);
  assert.match(src, /router\.replace\(\{ pathname: '\/chat/);
});

test('the assistant, with its fixed composer, is not a page sheet and avoids the keyboard on both platforms', () => {
  assert.doesNotMatch(src('app/_layout.tsx'), /name="assistant" options=\{\{[^}]*presentation: 'modal'/);
  assert.match(src('app/assistant.tsx'), /<KeyboardAvoidingView[^>]*behavior="padding"/);
});

test('forms shown in page sheets let the scroll view handle the keyboard', () => {
  for (const f of ['app/open-door.tsx', 'app/verify.tsx', 'app/delete-account.tsx', 'components/ExperienceEditor.tsx', 'app/person/[id].tsx']) {
    assert.doesNotMatch(src(f), /<KeyboardAvoidingView/, f);
    assert.match(src(f), /automaticallyAdjustKeyboardInsets/, f);
  }
});

test('chat offsets by the real header height, not a guessed number', () => {
  assert.match(src('app/chat/[id].tsx'), /keyboardVerticalOffset=\{headerHeight\}/);
});
