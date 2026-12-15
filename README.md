# DHS Table

DHS Table is an offline-first timetable planner for Damiland High School, built with React Native and Expo.

## What it does

- Prints the school's real sheets: **JUNIOR TIME TABLE** and **SENIOR TIME TABLE 2026/2027**. One block per day, one row per class, the real period times, SHORT, LONG and LUNCH breaks as vertical columns, GAMES on Wednesday 4th and 5th, and EXTRA CURRICULUM ACTIVITIES on Friday after 5th.
- Classes: JSS 1 to 3 (Emerald, Scarlet, Ruby) and SS 1 to 3 (Science, Art/Com). Rename, add or remove classes from the Classes button.
- Teachers own their subjects. A teacher has a name, a daily limit, optional days off, and any number of subjects, in JSS and SS.
- A subject has one **Periods** number. Tick the classes it applies to (or all JSS or all SS) and it is placed that many times a week in each.
- In one class a subject has exactly one teacher. A second teacher is refused.
- **Classes together** (More in the subject form): JSS 1 Emerald, Scarlet and Ruby can share one lesson of a subject. It is one box across their rows, and the teacher is counted once.
- **Same time as** (More in the subject form): SS Science, Art and Commercial subjects can run in the same period with different teachers, for example Physics / Chemistry / Biology. They share the slot and every teacher must be free then.
- Generates JSS and SS together, so no teacher is ever in two places at once. Labs are never double-booked.
- Exports PDF (the two sheets, plus optional teacher pages) and Excel (JSS, SS, Teachers, Summary).
- Saves locally in SQLite and works offline. Updates arrive through EAS Update.
- The screen is minimal and animated using only React Native's built-in Animated API (no new native modules).

## Timetable rules

Monday to Thursday have 9 periods, Friday 5, and Wednesday 4th and 5th are Games, so each class has 39 teaching periods a week. Double periods never cross a break. A subject is placed at most once a day unless it has a double.

Layout and times: `src/engine/layout.ts`. Scheduler (greedy placement plus an ejection-chain repair, restarted with different seeds): `src/engine/`. Data rules and migration: `src/data/model.ts`. Screens: `src/app/`. Sheet drawing: `src/components/TimetableSheet.tsx`.

## Run locally

```bash
npm install
npx expo start
```

Type check and rule checks:

```bash
npm run typecheck
npm run check
```

## First-time setup

1. Add teachers.
2. Add subjects: name, teacher, periods per week, and the classes it applies to.
3. Tap **Generate**, then open the JSS and SS tabs.

Use **Load sample** on the Teachers tab to try a made-up school. It replaces the current setup on the device.

## Upgrading from the class-by-class version

Saved data from earlier versions is converted on first open. Subjects that share teacher, periods and room are grouped into one entry for their classes, a second teacher for the same subject in the same class is dropped, and the old generated timetable is discarded. Check the Subjects tab, then generate again.

## Local storage

The app uses `expo-sqlite` to persist its working data on the device. No account or internet connection is required for timetable setup or generation.

## Over-the-air updates

JavaScript and image changes can reach installed phones through EAS Update. Native dependency changes require a new Android/iOS build. This change adds no native dependencies, so it can ship over the air.

The app checks for updates when it opens and when it returns to the foreground. An update downloads in the background and is applied when the user restarts the app.

## Build Android

```bash
eas build --platform android --profile production
```

The existing EAS project configuration and production channel are retained.
