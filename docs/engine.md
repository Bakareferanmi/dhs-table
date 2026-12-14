# DHS Table: generator engine

Pure TypeScript, no dependencies. Runs on-device in React Native (Hermes), so it works offline.

## Use
```ts
import { generate, validate, capacityReport, DHS_WEEK } from './src/engine/engine';
const result = generate({ classes, teachers, demands });   // see types.ts
// result.placements  -> every session with day, period, span, classes, teachers
// result.unplaced    -> sessions that could not be placed, with a reason
// result.capacity    -> classes and teachers over their limit (drives the "Trim" button)
validate(input, result) // independent clash check, [] means clash-free
```

## How it models your school
- Week: Mon-Thu 9 periods, Friday 5 (41 slots). Doubles never cross a break (after P3, P5, P8).
- The app passes the engine two pseudo-classes, `JSS` and `SS`, so each level gets one timetable shared by all its classes. Both are generated in one run so a teacher who teaches in both levels can never clash. Shared teachers, combined classes, parallel options and doubles are placed first.
- In the app every `Demand` is one subject, in one level, with one teacher: `classIds: ['JSS']` or `['SS']`, `teacherIds: [teacherId]`. `src/data/model.ts` enforces one teacher per subject per level.
- The engine itself still accepts several classes per demand (combined classes) and several teachers per demand (parallel options sharing one slot). The app does not use them.
- `doubles` and combined classes are opt-in per demand, so they stay rare.
- `roomId` = labs and halls: one class at a time.
- `fixed` = placements to keep (manual edits or an already-approved level).

## Run the demo
```
npm i && npx tsx src/engine/demo.ts
```
`sample.ts` uses the real periods per week from the allocation sheet. Stream skips and teachers in it are assumptions.

## Checks
```
npm run check
```
Runs `src/data/model.check.ts`: one teacher per subject, multi-subject teachers across JSS and SS, no clashes (including across levels), migration of data saved by the class-by-class release, and the exports.

## Next
1. Move a placed session by hand (the engine already accepts `fixed` placements to keep).
2. Import the existing .xlsx.
