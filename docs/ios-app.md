# The iPhone app

The iPhone app is a thin native shell (Capacitor 9) that opens the live site,
`https://creative-companion.app`. Every merge to `main` reaches the app the
moment Vercel deploys it, with no App Store update. A new build is only needed
when something in the shell changes: `capacitor.config.ts`, the `ios/` folder,
the icon, or a native plugin.

Nothing changes for people using the website. Every native path checks
`isNativeApp()` (src/lib/nativeApp.ts) first, and the native plugins load only
inside the app.

## What the app does that the website can't

| | Website | iPhone app |
|---|---|---|
| Post to Instagram and others | Web share sheet (no files in some browsers) | The phone's own share sheet with the photos (`shareFilesNatively`) |
| Save photos and files | Downloads | Share sheet: Save Images, Save to Files |
| Notifications | Web Push, Home Screen app only | Apple push (src/lib/social/apns.ts) |
| Paying | Stripe replaces the page | Stripe in a Safari sheet, ending on `/back-to-app`; the plan reloads when the sheet closes |
| Keyboard | `visualViewport` workarounds (lib/screenBottom.ts) | The web view shrinks above the keyboard (`Keyboard.resize: native`) |
| Launch and loading | Launch pictures | Plain ground color (Assets: `Ground`), never white; `ios-shell/offline.html` with no signal |
| Signed out at `/` | Landing page | Sign-in (src/proxy.ts) |
| Delete my account | Not shown | Settings, under Passkeys (src/lib/accountDeletion.ts) |
| Google sign-in, passkeys | Shown when set up | Hidden: Google refuses web views; passkeys need Associated Domains |

The app adds `CreativeCompanioniOS` to its user agent, so the server can tell
too (`forNativeApp()` in src/lib/nativeAppServer.ts).

## Files

- `capacitor.config.ts`: bundle ID `app.creativecompanion.ios`, the site it opens, keyboard, allowed sign-in hosts.
- `ios/App`: the Xcode project. `AppDelegate.swift` passes push tokens on; `CapacitorView.swift` paints the ground color; `Info.plist` has the permission texts; `App.entitlements` turns on push.
- `ios-shell/`: the only local page, shown when the site can't be reached.
- `scripts/ios-icons.mjs` (`npm run ios:icons`): draws the light and dark app icons from the same mark as the web icon. Run it when `ICON_VERSION` changes.
- `codemagic.yaml`: builds on Codemagic's Macs and uploads to TestFlight.

The Capacitor command line needs Node 24: `npx -y node@24 node_modules/@capacitor/cli/bin/capacitor sync ios` (or `npm run ios:sync` on Node 24).

## Setting it up (Ryan)

1. **Apple Developer Program**, $99 a year: developer.apple.com/programs/enroll. Enrolling as an individual is quickest; your legal name shows as the seller.
2. **Register the app ID**: Certificates, Identifiers & Profiles > Identifiers > +. App IDs, bundle ID `app.creativecompanion.ios`, and tick **Push Notifications**.
3. **Create the app** in App Store Connect > Apps > +: name "Creative Companion", that bundle ID, SKU `creative-companion`.
4. **API key for builds**: App Store Connect > Users and Access > Integrations > App Store Connect API > +, role App Manager. Download the .p8 (only once) and note the Issuer ID and Key ID.
5. **Codemagic** (free tier, 500 Mac minutes a month): sign up with GitHub, add the `creative-companion` repo. Team settings > Integrations > Developer Portal: add the key from step 4 and name it exactly `Creative Companion`. Then Start new build > "iPhone app to TestFlight". About 10 minutes later the build is in TestFlight.
6. **Notifications**: Certificates, Identifiers & Profiles > Keys > +, tick Apple Push Notifications service, download the .p8. On Vercel set `CC_APNS_KEY` (the file's whole text), `CC_APNS_KEY_ID`, `CC_APNS_TEAM_ID` (Membership page), then redeploy. Until then the app hides the notification switch.
7. **Delete my account** needs `SUPABASE_SECRET_KEY` on Vercel (already there if invites work). Until then the app hides it.
8. **TestFlight**: add yourself under Internal Testing and install the TestFlight app on your iPhone. For outside testers, make an External group and turn on its public link (the first build goes through a short Beta App Review).

## Sending it to App Review

- **Availability: United States only** (Pricing and Availability). Linking out to Stripe instead of Apple's in-app purchase is allowed on the US storefront since May 2025 (Epic v. Apple). The Ninth Circuit upheld that, and Apple is still appealing, so this could change.
- **Review account**: invite an address you control from Admin > Invites, then on Vercel set `CC_REVIEW_EMAIL` to it and `CC_REVIEW_CODE` to 10 random digits, and redeploy. Give App Review that email, and say: "Tap Send code, then enter <the code>." That one address can use that one code (src/lib/reviewSignIn.ts). Remove both variables once the app is approved.
- **Review notes** to paste: "Creative Companion helps photographers turn a shoot into social posts. Native features: the iOS share sheet for posting photos to Instagram and other apps, Apple push notifications when a planned post is ready, and account deletion in Settings. Plans are bought on our website (US storefront external link)."
- **Privacy**: privacy policy URL `https://creative-companion.app/privacy`. In App Privacy, declare email address (account), photos and videos and audio (app functionality), and purchase history (Stripe). None is used for tracking.
- **Screenshots**: 6.9-inch iPhone (1320 x 2868). The brand pack's phone screenshots are a starting point.

### What App Review might push back on

- **4.2 Minimum functionality** ("just a website"): the share sheet, push and offline page are there to answer this. If it's rejected anyway, reply with the review notes above; more native touches (haptics, a home screen widget) would be the next step.
- **3.1.1 Payments**: only an issue outside the US. Keep availability US only.
- **5.1.1(v) Account deletion**: done in Settings.
- **4.8 Sign in with Apple**: only required while Google sign-in shows, and the app hides Google.

## Not done yet

- Universal links (email links open the app instead of Safari) and passkeys in the app both need Associated Domains with your Team ID.
- iPad: the app is iPhone only (`TARGETED_DEVICE_FAMILY = 1`), so App Review needs no iPad screenshots.
- Android.
