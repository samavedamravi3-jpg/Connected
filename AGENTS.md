This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Agent skills

### Issue tracker

Local markdown under `.scratch/` (no GitHub issues; nothing is pushed to the upstream repo). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) as `Status:` lines. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. See `docs/agents/domain.md`.

## Skills for this project

- `frontend-design`: any UI change.
- `/grill-me` before big features; `/handoff` when switching tools.
- `/to-spec` and `/to-tickets` for planning.
- `diagnosing-bugs` for hard bugs.
- `code-review` before commits.
- `hyperframes` (and `lemo-opuscar`): demo/pitch video built from app screenshots and the real UI.
- `agent-browser`: test the web build (`npx expo start --web`). Native-only screens (e.g. the map) need a phone.
- `find-skills`: when a capability isn't installed.

## Shared Obsidian project memory

Codex and Claude share notes in this vault: `/Users/shritansamavedam/Documents/Codex/2026-11-07/okay-so-we-are-doing-a-3/outputs/Connected/knowledge`.

- Before changes, read `Connected collaboration.md`, `Current project.md`, `Task board.md`, and the other assistant's handoff (`Codex handoff.md` / `Claude handoff.md`). `Home.md` and `bridge/Board.md` describe the old web version; do not use them as current.
- Claim a task on the Task board (owner, date, checkout, branch, files) before editing. Verify the real Git branch, commit and deployed backend before trusting a note.
- When finished, write your own handoff note (results, commit IDs, checks, open issues, next action). Do not edit another assistant's handoff.
- Never put secrets, tokens, ID images, user messages, resumes or other personal user records in notes.
