# Phone test checklist (NOT YET RUN)

Build: the Android preview build from commit 6213d2d (EAS build ddca5446) once FINISHED. Use only real accounts; do not expand the live ID pilot.

1. Signup: new email, confirmation email arrives, link opens the app, Terms/Privacy + 18+ consent is recorded for that account.
2. Live ID verification: only for approved pilot accounts; a non-pilot account must not reach Stripe.
3. Events: near Charlotte shows UNC Charlotte listings; set location to Seattle or Miami: honest empty state ("limited set of official public calendars"), no demo data.
4. Location permission denied: app still works, you can pick a city by search; no crash, no precise location stored.
5. Sign out, then sign in as a different account: no previous name, photos, posts, chats or consent shown.
6. Assistant (signed in): ask one question, get an answer; signed out: assistant unavailable, no crash.
7. Resume import (signed in): one small text PDF imports; a scanned PDF gives the "no readable text" message.
8. Chat: send a normal message that contains a word like "free" or "offer"; it sends (safety check works).
After the assistant tests, check Supabase function logs for 200s and no 503 "not_configured".
Record pass/fail per row with date and device here.
