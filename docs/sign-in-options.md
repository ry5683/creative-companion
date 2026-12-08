# Sign in with Apple, Google and passkeys

The email link and code always work. On top of them the sign-in page can
offer three one-tap ways in. Each is off until it is set up, so nothing
changes for anyone until you switch it on.

| Way in | Switch on with (Vercel, Production) | Needs |
| --- | --- | --- |
| Sign in with Apple | `CC_SIGN_IN_WITH=apple` | Apple Developer account |
| Sign in with Google | `CC_SIGN_IN_WITH=google` | Google Cloud project |
| Both | `CC_SIGN_IN_WITH=apple,google` | both |
| Passkeys (Face ID, Touch ID, fingerprint, Windows Hello) | `CC_PASSKEYS=on` | nothing outside Supabase |

Redeploy after changing these.

How it works in the code:

- `src/lib/signInOptions.ts`: reads the two settings, and the small checks
  for coming back from Apple or Google.
- `src/app/auth/oauth/route.ts` starts Apple or Google sign-in;
  `src/app/auth/callback/route.ts` finishes it and sets the session cookies.
- `src/lib/passkeyServer.ts` and `src/app/api/auth/passkey/*` (sign in),
  `src/app/api/auth/passkeys/*` (add, list, remove in Settings > You).
  `src/lib/passkeyBrowser.ts` is the browser's Face ID or fingerprint step.
- `src/components/SignInChoices.tsx` (the buttons) and
  `src/components/PasskeySettings.tsx` (Settings).

Accounts stay invite-only: Supabase must keep **"Allow new users to sign
up" off** (docs/deployment.md). An Apple or Google account with the same
email as an invited account is joined to it automatically. Any other email
is refused, and the sign-in page explains why. With Apple, people must
choose **Share My Email**: a Hide My Email address matches no invitation.

## 1. Supabase: the return address (once, for Apple and Google)

Authentication → URL Configuration → Redirect URLs: add
`https://creative-companion.app/auth/callback` (keep `/auth/confirm`).

## 2. Google

1. In [Google Cloud console](https://console.cloud.google.com/), create a
   project (or pick one), then open **Google Auth Platform**.
2. **Branding:** app name "Creative Companion", support email, the app
   icon, home page `https://creative-companion.app`, privacy policy
   `https://creative-companion.app/privacy`, authorized domain
   `creative-companion.app`. **Audience:** External. **Data Access:** add
   `openid` (email and profile are there already).
3. **Clients → Create client → Web application.**
   - Authorized JavaScript origins: `https://creative-companion.app`
   - Authorized redirect URIs: the Callback URL shown on Supabase's Google
     provider page (`https://<project-ref>.supabase.co/auth/v1/callback`).
4. Copy the Client ID and Client secret into Supabase → Authentication →
   Sign In / Providers → **Google**, and turn it on.
5. Until Google verifies the branding (a few business days, optional), the
   consent screen shows the `supabase.co` address instead of the app name.
6. On Vercel add `CC_SIGN_IN_WITH=google` (or `apple,google`) and redeploy.

## 3. Apple

1. [Apple Developer](https://developer.apple.com/account/resources/identifiers/list)
   → Identifiers → **App ID** (e.g. `app.creative-companion`), with
   *Sign in with Apple* ticked.
2. Identifiers → **Services ID** (e.g. `app.creative-companion.web`), tick
   *Sign in with Apple* → Configure:
   - Domains: `<project-ref>.supabase.co`
   - Return URLs: `https://<project-ref>.supabase.co/auth/v1/callback`
3. Keys → new key with *Sign in with Apple* (linked to the App ID).
   Download the `.p8` file (only once) and note the Key ID and your Team ID.
4. Supabase → Sign In / Providers → **Apple**: Client IDs = the Services
   ID; Secret Key = made with the generator on Supabase's Apple page from
   the Team ID, Services ID, Key ID and `.p8` (use Chrome or Firefox, not
   Safari). Turn it on.
5. **Apple's secret expires every 6 months.** Make a new one the same way
   before then, or Sign in with Apple stops working (email and passkeys
   keep working). Keep the `.p8` file safe.
6. Optional, so Apple's private relay can deliver email to people who hide
   their email: Services → Sign in with Apple for Email Communication →
   add the domain the sign-in emails come from.
7. On Vercel add `apple` to `CC_SIGN_IN_WITH` and redeploy.

## 4. Passkeys

Supabase lists passkeys as a beta.

1. Supabase → Authentication → **Passkeys** → turn on.
   - Relying Party Display Name: `Creative Companion`
   - Relying Party ID: `creative-companion.app` (the bare domain; changing it
     later makes every saved passkey stop working)
   - Relying Party Origins: `https://creative-companion.app`
2. On Vercel add `CC_PASSKEYS=on` and redeploy.
3. People add one in **Settings → You → Passkeys** after signing in once,
   then use **Sign in with a passkey** from then on.

## The installed app and the plugin

- The buttons open Apple's or Google's page in the same window. In the
  installed app on an iPhone or iPad, iOS shows that page in a Safari sheet
  and brings the app back to `/auth/callback` afterwards. Only the app's
  own load finishes the sign-in (it holds the one-time secret), so the
  session lands in the app. Test this once on a phone after switching on.
  If it ever fails, the email code and passkeys still work in the app.
- Passkeys need no trip to another site, so they work the same in the
  installed app.
- The Lightroom plugin and Resolve script are unchanged: connect them from
  Settings → Connections with a one-time code, or with the emailed code
  (an Apple or Google account still has its email).
