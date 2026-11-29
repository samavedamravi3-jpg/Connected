# Release workflow (SDK 58, EAS)

| Profile | Channel | Audience | Demo fixtures | Backend |
|---|---|---|---|---|
| `development` | `development` | founders, dev client | allowed (`__DEV__`) | dev/test Supabase values |
| `preview` | `preview` | invited testers (internal distribution link/QR) | **off** | production backend unless a separate project exists |
| `production` | `production` | App Store / Play | **off** | production backend |

Demo fixtures turn on only in `__DEV__` or with `EXPO_PUBLIC_ALLOW_DEMO=1`. Never set that flag in the `preview` or `production` EAS environments.
Unofficial Meetup/Devpost scraping needs `EXPO_PUBLIC_UNOFFICIAL_EVENT_SOURCES=1`; leave it unset.

## Environment values (not in git)
Set per EAS environment (`eas env:create --environment production`): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (publishable key only), `EXPO_PUBLIC_ASSISTANT_URL` if the assistant proxy is deployed. Server secrets (Stripe, service role) live only in Supabase function secrets and must never be an `EXPO_PUBLIC_*` value.
Before a production build, confirm `EXPO_PUBLIC_SUPABASE_URL` is `https://avfahjcgczcfyvcnhzyy.supabase.co`.

## Builds
```
npx eas-cli build --profile preview --platform all      # testers
npx eas-cli build --profile production --platform all   # store candidate
npx eas-cli submit --profile production --platform ios|android
```
Blocked until a founder supplies: Apple Developer + Google Play accounts, and the permanent iOS `bundleIdentifier` / Android `package` (add to app.json; it cannot be changed after the first store upload).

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
