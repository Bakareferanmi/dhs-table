# DHS Table

Timetable app for Damiland High School. React Native (Expo), fully offline, data saved on the phone.

- `src/engine/` is the timetable generator (pure TypeScript). See `docs/engine.md`.
- `src/app/` holds the screens (Expo Router). Right now: onboarding (logo) and About (long-press the logo).
- `src/updates/useOTA.ts` is the over-the-air update logic.

## Over-the-air updates (no new APK for most changes)

JavaScript and image changes reach installed phones through EAS Update. The phone checks when the app opens and when it returns to the foreground, downloads in the background, and shows an "Update ready" bar. Tap Restart, or it applies on the next launch. With no internet the app just runs what it already has.

### One-time setup
```bash
npm install
npm i -g eas-cli          # or use: npx eas-cli@latest <command>
eas login
eas init                  # links this project to your Expo account
eas update:configure      # writes updates.url into app.json
git add -A && git commit -m "Link to EAS" && git push
```
Build the first APK in the cloud (not on the phone) and install it:
```bash
eas build --platform android --profile production
```

### Every update after that
Change the code, then either push to `main` (the GitHub Action publishes it) or publish by hand:
```bash
npm run ota -- "What changed"
```
For the Action, add an `EXPO_TOKEN` secret (expo.dev > Account settings > Access tokens) under the repo's Settings > Secrets and variables > Actions.

### When you DO need a new APK
OTA only ships JavaScript and assets. Build a new APK when you:
- add or upgrade a library with native code, or upgrade the Expo SDK
- change native settings in `app.json` (package name, icon, splash, permissions)
- change `version` in `app.json`: updates are matched by `version` (`runtimeVersion` policy `appVersion`), so phones on the old version stop receiving updates. Leave `version` alone until you build a new APK.

Check what a phone is running: long-press the logo to open About (version, channel, update id, status).

## Scripts
`npm start` runs the dev server, `npm run typecheck` checks types, `npm run demo` runs the generator on sample data.
