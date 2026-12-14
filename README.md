# DHS Table

DHS Table is an offline-first timetable planner for Damiland High School, built with React Native and Expo.

## What it does

- Keeps two timetables: one for JSS and one for SS. Every JSS class follows the JSS timetable and every SS class follows the SS timetable.
- Teachers own their subjects. A teacher has a name, a daily limit, optional days off, and any number of subjects.
- A teacher can teach in both JSS and SS. Each subject has its own weekly periods in each level.
- Each subject has exactly one teacher in each timetable. Adding a subject that another teacher already takes in that level is refused.
- Everything can be edited: tap a teacher's card to edit it, tap a subject chip or a row in Subjects to change its teacher, periods, doubles or lab.
- Generates both timetables in one run, so no teacher is ever in two places at once, even across JSS and SS. Labs and rooms are never double-booked.
- Checks the result for clashes and shows the check on the Timetable tab.
- Exports PDF and Excel (JSS, SS and per-teacher timetables).
- Saves everything locally in SQLite. The app works without an internet connection.
- Receives JavaScript and asset updates through EAS Update.

## Timetable rules

The generator models Monday to Thursday as 9 periods and Friday as 5 periods (41 weekly slots per timetable). Double periods cannot cross breaks after periods 3, 5 or 8. A subject is placed at most once a day unless it has a double period.

The scheduling engine lives in `src/engine/`. The data rules (teachers, subjects, one teacher per subject, migration) live in `src/data/model.ts`. The app interface lives in `src/app/`.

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

1. Add teachers. Set each teacher's daily limit and any days off.
2. On each teacher's card, tap **＋ Subject**. Enter the subject, then its periods per week in JSS and in SS (0 where it is not taught).
3. Generate the timetables.
4. Open Timetable and switch between JSS and SS.

Use **Load DHS sample setup** on the home screen to fill in sample teachers and subjects. Loading the sample replaces the current setup on the device.

## Upgrading from the class-by-class version

The first release stored one timetable per class. On first open, saved data is converted automatically: allocations are merged by level and subject (the largest weekly periods and the first teacher are kept), and the old generated timetable is discarded. Check the subject totals on the Subjects tab, then generate again.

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
