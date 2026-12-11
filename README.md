# DHS Table

DHS Table is an offline-first timetable planner for Damiland High School, built with React Native and Expo.

## What it does

- Manage junior and senior classes.
- Add teachers and set daily teaching limits.
- Allocate subjects, teachers, classes, weekly periods and double sessions.
- Generate a five-day timetable using the existing pure TypeScript scheduling engine.
- View generated class timetables, with Friday ending after period 5.
- Check generated placements for teacher, class and room clashes.
- Save setup and generated schedules locally in SQLite. The app works without an internet connection.
- Receive JavaScript and asset updates through EAS Update.

## Timetable rules

The generator models Monday to Thursday as 9 periods and Friday as 5 periods (41 weekly slots). Double periods cannot cross breaks after periods 3, 5 or 8. Shared teachers, combined classes, parallel options and double sessions are considered during generation.

The scheduling engine lives in `src/engine/`. The app interface lives in `src/app/`.

## Run locally

```bash
npm install
npx expo start
```

Run the TypeScript check:

```bash
npm run typecheck
```

## First-time setup

1. Add classes.
2. Add teachers and set each teacher's daily limit.
3. Add subject allocations. Select the classes and teacher(s), then enter weekly periods and optional double sessions.
4. Generate the timetable.
5. Open Timetable to review each class.

Use **Load DHS sample setup** on the home screen to populate a sample school structure. Loading the sample replaces the current setup on the device.

## Local storage

The app uses `expo-sqlite` to persist its working data on the device. No account or internet connection is required for timetable setup or generation.

## Over-the-air updates

JavaScript and image changes can reach installed phones through EAS Update. Native dependency changes require a new Android/iOS build. This release adds `expo-sqlite`, so create and install a fresh build before expecting this version to run on existing installs.

The app checks for updates when it opens and when it returns to the foreground. An update downloads in the background and is applied when the user restarts the app.

## Build Android

```bash
eas build --platform android --profile production
```

The existing EAS project configuration and production channel are retained.
