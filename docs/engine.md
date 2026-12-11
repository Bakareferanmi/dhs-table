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
- Junior and senior are generated in one run so shared teachers can never clash. Shared teachers, combined classes, parallel options and doubles are placed first.
- `Demand.classIds` with more than one class = combined classes (same level only).
- `Demand.teacherIds` with more than one teacher = parallel options sharing one slot (e.g. Physics / Acc / CRS).
- `doubles` and combined classes are opt-in per demand, so they stay rare.
- `roomId` = labs and halls: one class at a time.
- `fixed` = placements to keep (manual edits or an already-approved level).

## Run the demo
```
npm i && npx tsx src/engine/demo.ts
```
`sample.ts` uses the real periods per week from the allocation sheet. Stream skips and teachers in it are assumptions.

## Next
1. Local storage: SQLite (expo-sqlite) with tables for classes, teachers, demands, placements.
2. Setup screens write demands; Generate calls `generate`; timetable screens read placements.
3. Import the existing .xlsx and export PDF/image for sharing.
