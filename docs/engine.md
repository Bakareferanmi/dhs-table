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
- Week: Mon-Thu 9 periods, Friday 5, minus `week.blocked` (Games, Wednesday P4 and P5) = 39 slots per class. Doubles never cross a break (after P3, P5, P8).
- The app passes the real classes (9 JSS, 6 SS). All are generated in one run so a teacher who teaches in both levels never clashes.
- An app `Allocation` (subject, teacher, periods, classes) expands to one `Demand` per class (`toInput` in `src/data/model.ts`). One teacher per subject per class is enforced there.
- Repair: when a session cannot be placed, `eject` moves already-placed sessions out of the way, recursively (depth 2, tabu set), then the whole search restarts with another seed.
- The engine itself still accepts several classes per demand (combined classes) and several teachers per demand (parallel options sharing one slot). The app does not use them.
- `doubles` and combined classes are opt-in per demand, so they stay rare.
- `roomId` = labs and halls: one class at a time.
- `fixed` = placements to keep (manual edits or an already-approved level).

## Run the demo
```
npm i && npx tsx src/engine/demo.ts
```
The demo uses `src/data/sample.ts`: a made-up school filling all 15 classes to 39 periods, with invented teachers.

## Checks
```
npm run check
```
Runs `src/data/model.check.ts`: one teacher per subject per class, multi-subject teachers, editing classes, migration (v1, v2, junk), no lessons in Games or after Friday 5th, no clashes across 15 seeds, and the PDF and Excel builders.

## Next
1. Move a placed session by hand (the engine already accepts `fixed` placements to keep).
2. Import the existing .xlsx.
