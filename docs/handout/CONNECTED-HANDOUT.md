# Connected. — Project Handout (team app, Nov 2026)

> Paste or upload this into a Claude chat: "This is my team's app. Use this handout as background for what I ask next."

---

## 1. What it is
**Connected.** is a phone app (iPhone + Android, runs in **Expo Go**) for college students and young professionals in **Charlotte, NC**. It helps you find mentors, advice, peers and collaborators nearby, start a respectful conversation, and meet at a public place.

- **Feel:** calm, trustworthy, useful. One purple accent (`#5B35C9`) on cool neutral surfaces, Bricolage Grotesque headings. Visuals first, little text, few buttons.
- **Principles:** privacy first (approximate areas only), truthful (demo content always labeled), useful over flashy.
- **Status:** working prototype. The frontend is built; several backend pieces are still pending (see section 7).

---

## 2. The five tabs
| Tab | What it does |
|---|---|
| **Map** | Live street map of Charlotte with people as photo pins, clusters, hotspots, layers and filters |
| **Nearby** | Short-lived, image-first posts from people around your neighborhood |
| **Events** | Live Meetup/Devpost events plus Collab Circles, with For you / This week / Circles / Saved pages |
| **Inbox** | Chats, Requests and Sent, with search, swipe actions and an AI assistant in every chat |
| **Profile** | Your cover photo, portrait, preferences, experience, visibility, verification and safety settings |

---

## 3. Features

### Map
- People shown as match-strength pins with photos and numbered clusters; your live dot, foreground only.
- **Visibility pill:** always shows "● Visible in University City" or "Hidden". Tap to pause or resume.
- **Selected match:** a soft highlight ring. Connection lines are off by default (optional in Layers).
- **Conversation Radar:** topic bubbles like "Interview prep 4" or "Breaking into finance 3", taken only from what people put on their profiles. Tap one to see who's open to it.
- Hotspots (major hub / active hub / emerging spot), Layers (map style, events, alerts), quick filters, search, **"Search this area"**.

### Nearby (new)
- Image-first posts: "Working on a startup pitch at the student union… anyone want feedback?"
- Optional intent: Working on, Looking for help, Open to collaborate, Going to an event, Just sharing. Filters: All, Collaborate, Advice, Events.
- **Composer:**
  - Photo, camera, screenshot or sketch (required), with replace, crop and an image description.
  - Caption and intent.
  - **Lasts** 2, 6 or 24 hours; **audience** 1, 3 or 5 miles around a chosen neighborhood.
  - A plain-language summary of who may see it. Drafts are kept, with upload progress and retry.
- Posts **expire**, never appear on your profile, and are pinned to a neighborhood, never your position.
- **Responses:** "I'm interested", "I can help", "Join me" or "Reply" open an editable message that goes through the normal **connection-request** rules.
- **Authors** can mark a post Found someone or Sorted, stop new responses, reopen it, or delete it. Others can save, report or block.
- **Activity** (bell) shows accepted responses, saved posts and opt-in **quiet alerts** (one grouped alert at most every 6 hours).
- Every state is handled: loading, empty, filtered, offline, location off, expired, deleted, closed, and guest.

### Events
- Pages: **For you · This week · Circles · Saved**, plus a single **Filters** sheet (type, when, distance, demo events).
- One **featured** event with a wide photo; **"This week in Charlotte"** picks; compact rows with **NOV / 28** date tiles.
- With no real photo, the cover shows the organizer's name and category (never a stock image).
- **Event page reads like an invitation:**
  - Cover, then title and host.
  - When, where and price.
  - "Why go".
  - Map preview, expandable description.
  - **Register on Meetup/Devpost**.

### Collab Circles (new)
- Meetups of 3 to 5 people around one topic ("First internship coffee · 2 seats open"), shown as **portraits around a round table** with dashed empty seats.
- **Take a seat** / **Leave**. Demo circles only for now.

### Profiles (other people)
- **Cover banner** behind a centered portrait, then name, role and organization, neighborhood, and a one-line headline.
- **Quick-facts row:** distance, experience, availability, in person or video.
- **Sections:** Why connect (icon highlights), Can help with (scrolling tiles), About (3 lines with "see more"), Experience (logo timeline), Skills (top 3, then "show all"), Interests.
- **One sticky action:** "Request a conversation", which becomes "Message" once connected. The message and where-to-meet open as sheets.

### Inbox and chat
- **Chats / Requests / Sent**, a big title with an unread badge, and search.
- **Swipe** right to accept, left to decline, left on a chat for the profile, left on a sent request to cancel. Haptic feedback.
- "**Your turn**" marker; faces row of your connections; animated rows.
- **Chat header:** photo and name, which opens the full profile.
- **Assist in every chat:** Suggest a reply, Plan a meetup, Ask something good, Polish my draft. Tap a suggestion to edit it; nothing is sent for you. Uses Claude when the proxy is set up, otherwise a built-in assistant.
- **Where to meet:** you pick a neighborhood, then see public places there serving food you both like (no midpoint from anyone's location).

### Trust and safety (team-built)
- **ID verification** (Stripe Identity: government ID + selfie) in onboarding. Real members, requests, chats and live events are locked until you're verified.
- **School or work email** verification badge.
- **Moderation:** shared word rules in the app and the database, plus an AI review (Groq) of profile text; held text becomes a private draft.
- Report, block, mute. 3 reports from verified members auto-hide a profile. Rate limits on requests, edits and reports.

### Other
- Onboarding (goals, field, interests, travel distance, visibility, food), experience and resume import, Open Door (short public-place chats), nearby recommendations (verified, same-field, opt-in), AI assistant screen.
- Subtle animations everywhere (respect Reduce Motion), quieter buttons (secondary actions are text links), flat layouts with no card boxes.

---

## 4. Tech stack
| Layer | Tool |
|---|---|
| App | **Expo SDK 58**, React Native 0.88, React 19, TypeScript, Expo Router (`src/app/`) |
| Maps | react-native-maps (Apple / Google), supercluster clusters |
| Native | expo-location (foreground), expo-notifications (local), expo-image-picker, expo-image-manipulator, expo-haptics, expo-image |
| Motion | react-native-reanimated 4, react-native-gesture-handler (swipes), @gorhom/bottom-sheet |
| Backend | **Supabase** (team project): Postgres + Row Level Security, Auth, Storage, Realtime, Edge Functions (`identity`, `identity-webhook`, `profile-write`, `verify-email`) |
| AI | Claude through a small Node proxy in `server/` (keys stay off the phone); Groq for moderation |
| Live data | Meetup GraphQL + Devpost (events), OpenStreetMap Nominatim (places) |

---

## 5. Project layout
```
src/app/            screens: (tabs)/index, nearby, events, inbox, profile; person/[id], chat/[id],
                    event/[id], post/new, post/[id], circle/[id], onboarding, verify-id, assistant…
src/components/     ui, MapPins, PostItem, PostPhoto, RespondSheet, RoundTable, SwipeRow, ProfileCover…
src/lib/            backend, match, geo, places, radar, chatAssist, posts/(model, source, store, viewer)…
src/data/           types, options, demo people, demoPosts, circles, hotspots
supabase/           schema, migrations, edge functions, SQL tests
server/             assistant / moderation / resume proxy
docs/               id-verification, moderation, nearby-alerts, nearby-posts, handoff…
```

---

## 6. Run it
```bash
npm install
npx expo start            # same Wi-Fi as the phone
npx expo start --tunnel   # any network (campus Wi-Fi, cellular)
```
Scan the QR code with the Camera app (iPhone) or Expo Go (Android). Checks: `npx tsc --noEmit`, `npx expo lint`, `npm test`.

- **Repo:** github.com/samavedamravi3-jpg/Connected
- **Branches:** `hackathon-features` is the team's Expo app; `frontend/profile-events-redesign` is the latest frontend work, awaiting a PR.

---

## 7. Real vs. demo, and what's left
**Works on the phone now:** every screen above, demo people, events, posts and circles (all labeled Demo), live Meetup and Devpost events, built-in chat assistant, drafts, saving and responding through connection requests.

**Needs backend work:**
- **Stripe identity function:** not deployed yet, so ID verification shows "unavailable".
- **AI keys:** Groq and Anthropic keys for moderation and the Claude assistant.
- **Nearby posts:**
  - a post table and photo storage;
  - who-can-see checks done on the server;
  - expiry and how long photos are kept;
  - moderation, a table linking each response to its post, and notifications.
  - Full list in `docs/nearby-posts.md`.
- **Collab Circles:** a circles and seats table.
- **Cover photos:** syncing so other people can see them.
- **Testing:** not yet tested on many real phones.

---

## 8. How we build
**Plan → build the frontend → check (types, lint, tests, bundle) → run in Expo Go → push a feature branch → pull request.** Frontend only on our side; database and server changes go through the team.

## 9. Ways Claude can help
Pitch or demo script, slides, explaining features simply or technically, user-testing questions, App Store text, feature ideas, or prioritizing the backend steps.
