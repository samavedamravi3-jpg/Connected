# Release workflow (SDK 58, EAS)

| Profile | Channel | Audience | Demo fixtures | Backend |
|---|---|---|---|---|
| `development` | `development` | founders, dev client | off unless the flag below is set | dev/test Supabase values |
| `preview` | `preview` | invited testers (internal distribution link/QR) | **off** | production backend unless a separate project exists |
| `production` | `production` | App Store / Play | **off** | production backend |

Demo fixtures turn on only with `EXPO_PUBLIC_ALLOW_DEMO=1` (for a demo session: `EXPO_PUBLIC_ALLOW_DEMO=1 npx expo start -c`). A development server alone shows real members only. Never set that flag in the `preview` or `production` EAS environments.
Unofficial Meetup/Devpost scraping runs in dev builds and whenever `EXPO_PUBLIC_UNOFFICIAL_EVENT_SOURCES=1` is set; keep that flag unset in `preview` and `production`.

## Environment values (not in git)
Set per EAS environment (`eas env:create --environment production`): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (publishable key only), `EXPO_PUBLIC_ASSISTANT_URL` if the assistant proxy is deployed. Server secrets (Stripe, service role) live only in Supabase function secrets and must never be an `EXPO_PUBLIC_*` value.
Before a production build, confirm `EXPO_PUBLIC_SUPABASE_URL` is `https://avfahjcgczcfyvcnhzyy.supabase.co`.

## Builds
```
npx eas-cli build --profile preview --platform all      # testers
npx eas-cli build --profile production --platform all   # store candidate
npx eas-cli submit --profile production --platform ios|android
```
### Android: APK testing is separate from Google Play
- **Tester APK (no Google account needed):** `npx eas-cli build --profile preview --platform android` produces an installable `.apk` (preview sets `buildType: apk`, internal distribution). EAS gives a build page with a link and QR; testers open it on the phone and allow installing from that source. Needs only the Expo account and a permanent `android.package` in `app.json`. The APK is signed with an EAS-generated upload keystore; EAS stores it. Back it up (`eas credentials`) before any Play upload.
- **Google Play (later, separate step):** needs a Google Play Developer account, an `.aab` from the `production` profile, a Play listing, Data safety form, content rating, privacy policy URL and the account's testing track requirements. Play's internal-testing track is the next step up from the APK. None of this is started or required for APK testing.

### iPhone: separate requirements, nothing built yet
- Any install on a real iPhone (ad hoc, TestFlight or App Store) needs a paid Apple Developer Program membership and the permanent `ios.bundleIdentifier`.
- **Ad hoc / internal link:** each tester's device UDID must be registered (`eas device:create`) before the build; the build only runs on those devices.
- **TestFlight:** needs an App Store Connect app record, then `eas build --profile production --platform ios` + `eas submit`; the first external TestFlight build goes through Apple beta review.
- Until then iPhone testing is Expo Go only (no custom native modules, so identity/map behavior can differ).

### Identifiers (founders must confirm; they cannot change after a store upload)
Proposed for both platforms: `com.connectedks.connected` (`ios.bundleIdentifier` and `android.package`). Stores do not check domain ownership, but prefer a domain you actually own. Not yet in `app.json`; add after confirmation, then run the preview build.

## Updates and runtime compatibility
`runtimeVersion` policy is `appVersion`: an OTA update reaches only builds with the same `version` in app.json.
- **Ships as an update** (`npx eas-cli update --channel preview|production --message "..."`): JS/TS, screens, copy, styles, images, legal text, anything calling the Supabase backend.
- **Needs a new build** (and a `version` bump): adding/removing a native module or config plugin, SDK upgrade, permission strings, icons/splash, bundle id, `app.json` native fields.
Bump `version` whenever native code changes so old binaries never receive JS that needs new native code.

## Rollback
- Bad update: `npx eas-cli update:rollback --channel production` (or republish the previous good update with `eas update:republish`).
- Bad build: stop the staged rollout in the store console; the previous build stays installed for existing users.
- Backend: deploy the previous function version from git; migrations are forward-only, so ship a corrective migration.
Publish to `preview` first and check it on a real iPhone and Android before `production`.
