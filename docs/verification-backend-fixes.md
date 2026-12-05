# Verification: two server settings to fix

Both problems come from Supabase settings, not app code. Someone with access to the Supabase project
(`avfahjcgczcfyvcnhzyy`) needs to make these changes.

## 1. The school/work email arrives blank and has no code

The Verify screen (`src/app/verify.tsx`) sends a 6-digit code using `signInWithOtp`, then checks it with
`verifyOtp({ type: 'email' })`. Supabase puts a code in the email only if the email template includes `{{ .Token }}`.
Right now the template doesn't, so the email has no code (or is blank).

Fix it in **Supabase Dashboard → Authentication → Emails → Templates**. Edit both of these templates:
- **Magic Link** (used when the address already has an account)
- **Confirm signup** (used the first time an address gets a code)

Example body:

```html
<h2>Your Connected code</h2>
<p>Enter this code in the app to verify your email:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
<p>It expires soon. If you didn't ask for this, ignore this email.</p>
```

Keep **Email OTP length** at 6 (Authentication → Providers → Email), because the app asks for a 6-digit code.

Also check **Authentication → Rate limits** and the SMTP setup. Supabase's built-in email sender only sends a few
emails per hour, so a custom SMTP server (Resend, SendGrid, etc.) is better for testing.

## 2. The ID check won't start ("…tap Check again")

The `identity` function only starts live Stripe checks when both of these are true:
- `IDENTITY_LIVE_ENABLED=true`
- the account's user ID is in `IDENTITY_LIVE_PILOT_USER_IDS`

If either is false, the app shows the "pilot group" / "switched off" message.

The ID screen now shows **Your account ID** with a **Send my account ID** button. Add that ID to the pilot list:

```sh
supabase secrets set IDENTITY_LIVE_PILOT_USER_IDS="<existing ids>,<new id>" --project-ref avfahjcgczcfyvcnhzyy
```

These must also be set: `STRIPE_SECRET_KEY` (live) and the identity webhook secret. Don't put any of these keys in the app.
