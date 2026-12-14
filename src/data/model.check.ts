// Run with: npm run check
// Plain assertions, no test framework. Any failure throws and the script exits non-zero.
import { capacityReport, generate, validate } from '../engine/engine';
import { sampleSchool } from '../engine/sample';
import { buildPdfHtml, buildWorkbookBytes } from '../export/timetableExport';
import { EMPTY, entriesOf, levelOf, levelTotals, loadAppData, ownerOf, removeTeacher, saveEntry, saveTeacher, toInput, type AppData, type LevelId, type SubjectEntry } from './model';

let passed = 0;
function ok(cond: unknown, msg: string) { if (!cond) throw new Error('FAIL: ' + msg); passed++; console.log('ok  ' + msg); }
function apply(r: { data: AppData } | { error: string }): AppData { if ('error' in r) throw new Error('unexpected error: ' + r.error); return r.data; }
const entry = (teacherId: string, subject: string, jss: number, ss: number, extra: Partial<SubjectEntry> = {}): SubjectEntry => ({ teacherId, subject, core: false, load: { JSS: { periods: jss, doubles: 0 }, SS: { periods: ss, doubles: 0 } }, ...extra });

// ── teachers and subjects ──
let d: AppData = apply(saveTeacher(EMPTY, { name: 'Mr. Ade', maxPerDay: 6, offDays: [] }));
d = apply(saveTeacher(d, { name: 'Mrs. Bola', maxPerDay: 6, offDays: [4] }));
const [ade, bola] = d.teachers;
ok(d.teachers.length === 2, 'two teachers added');
ok('error' in saveTeacher(d, { name: '  mr.  ADE ', maxPerDay: 6, offDays: [] }), 'duplicate teacher name is refused, ignoring case and spacing');

d = apply(saveEntry(d, entry(ade.id, 'Mathematics', 4, 5)));
ok(d.demands.length === 2, 'one subject taught in JSS and SS becomes one allocation per level');
d = apply(saveEntry(d, entry(ade.id, 'Further Mathematics', 0, 3)));
const adeSubjects = entriesOf(d.demands).filter(e => e.teacherId === ade.id);
ok(adeSubjects.length === 2, 'a teacher can have more than one subject');
ok(adeSubjects.find(e => e.subject === 'Mathematics')!.load.JSS.periods === 4 && adeSubjects.find(e => e.subject === 'Mathematics')!.load.SS.periods === 5, 'a subject keeps separate JSS and SS periods');

const clash = saveEntry(d, entry(bola.id, 'mathematics', 3, 0));
ok('error' in clash && clash.error.includes('Mr. Ade'), 'a subject already owned in a level cannot go to a second teacher (names the owner)');
ok('error' in saveEntry(d, entry(bola.id, 'Mathematics', 0, 2)), 'the same rule holds in SS');
d = apply(saveEntry(d, entry(bola.id, 'Physics', 0, 4, { room: 'physics lab' })));
d = apply(saveEntry(d, entry(bola.id, 'Chemistry', 0, 4, { room: 'Physics Lab' })));
ok(new Set(d.demands.map(x => x.roomId).filter(Boolean)).size === 1, 'room names that differ only by case are one room');
ok('error' in saveEntry(d, entry(bola.id, 'Biology', 0, 0)), 'a subject with no periods is refused');
ok('error' in saveEntry(d, entry('missing', 'Biology', 2, 0)), 'a subject needs an existing teacher');

// editing must not clash with itself, and can drop or move a level
const edited = apply(saveEntry(d, entry(ade.id, 'Mathematics', 0, 6), { teacherId: ade.id, subject: 'Mathematics' }));
ok(entriesOf(edited.demands).find(e => e.subject === 'Mathematics')!.load.JSS.periods === 0, 'editing a subject can drop a level');
ok(levelTotals(edited.demands).SS === 6 + 3 + 4 + 4, 'level totals follow the edit');
const moved = apply(saveEntry(d, entry(bola.id, 'Mathematics', 4, 5), { teacherId: ade.id, subject: 'Mathematics' }));
ok(moved.demands.filter(x => x.subject === 'Mathematics').every(x => ownerOf(x) === bola.id), 'editing can move a subject to another teacher');
ok(moved.demands.filter(x => x.subject === 'Mathematics').length === 2, 'moving a subject does not duplicate it');

// ── editing keeps the timetable only when nothing that affects it changed ──
const gen = generate(toInput(d));
const withResult: AppData = { ...d, result: gen };
ok(apply(saveTeacher(withResult, { id: ade.id, name: 'Mr. Adeyemi', maxPerDay: 6, offDays: [] })).result !== null, 'renaming a teacher keeps the generated timetable');
ok(apply(saveTeacher(withResult, { id: ade.id, name: 'Mr. Ade', maxPerDay: 5, offDays: [] })).result === null, 'changing the daily limit clears the generated timetable');
ok(apply(saveEntry(withResult, entry(bola.id, 'Biology', 0, 2))).result === null, 'adding a subject clears the generated timetable');
const removed = removeTeacher(d, ade.id);
ok(removed.teachers.length === 1 && removed.demands.every(x => ownerOf(x) === bola.id), 'removing a teacher removes their subjects');

// ── no clashes, including teachers who teach both JSS and SS ──
function crossLevelClashes(data: AppData) {
  const input = toInput(data), r = generate(input), by = new Map<string, LevelId>();
  let clashes = 0;
  for (const p of r.placements) for (let i = 0; i < p.span; i++) for (const t of p.teacherIds) {
    const k = `${t}@${p.day}.${p.period + i}`, lvl = p.classIds[0] as LevelId;
    if (by.has(k)) clashes++;
    by.set(k, lvl);
  }
  return { r, input, clashes };
}
const mine = crossLevelClashes(d);
ok(validate(mine.input, mine.r).length === 0 && mine.clashes === 0 && mine.r.unplaced.length === 0, 'hand-built JSS + SS setup generates with no clashes');

const sample = sampleSchool();
ok(levelTotals(sample.demands).JSS === 41 && levelTotals(sample.demands).SS === 41, 'sample fills 41 periods in each timetable');
const both = sample.teachers.filter(t => new Set(sample.demands.filter(x => ownerOf(x) === t.id).map(levelOf)).size === 2);
ok(both.length >= 5, `sample has teachers in both levels (${both.length})`);
let sampleFails = 0;
for (let seed = 1; seed <= 30; seed++) {
  const c = crossLevelClashes({ ...EMPTY, teachers: sample.teachers, demands: sample.demands });
  const i2 = { ...c.input, seed }, r2 = generate(i2);
  if (r2.unplaced.length || validate(i2, r2).length || c.clashes) sampleFails++;
}
ok(sampleFails === 0, 'sample generates with no clashes and nothing unplaced across 30 seeds');

// ── overload is reported, not hidden ──
const tight = apply(saveTeacher(EMPTY, { name: 'Mr. Tight', maxPerDay: 1, offDays: [] }));
const tightT = tight.teachers[0];
const overloaded = apply(saveEntry(tight, entry(tightT.id, 'Mathematics', 10, 0)));
ok(capacityReport(toInput(overloaded)).teachers[0].over === 5, 'a teacher with more periods than days x daily limit is flagged over by the difference');

// ── saved data from the first release (classes) ──
const oldPayload = {
  classes: [{ id: 'c1', name: 'JSS 1 A', level: 'junior' }, { id: 'c2', name: 'JSS 1 B', level: 'junior' }, { id: 'c3', name: 'SS 1', level: 'senior' }],
  teachers: [{ id: 't1', name: 'Mrs. Old', maxPerDay: 6 }, { id: 't2', name: 'Mr. Older', maxPerDay: 5, offDays: [2] }],
  demands: [
    { id: 'd1', subject: 'Mathematics', classIds: ['c1'], teacherIds: ['t1'], periodsPerWeek: 4 },
    { id: 'd2', subject: 'mathematics', classIds: ['c2'], teacherIds: ['t2'], periodsPerWeek: 5, doubles: 1 },
    { id: 'd3', subject: 'Mathematics', classIds: ['c3'], teacherIds: ['t1'], periodsPerWeek: 6, core: true },
    { id: 'd4', subject: 'Physics', classIds: ['c3'], teacherIds: ['t2'], periodsPerWeek: 4, roomId: 'Lab' },
  ],
  result: { placements: [{ demandId: 'd1' }], unplaced: [], capacity: {}, stats: {} },
};
const mig = loadAppData(oldPayload);
ok(mig.migrated && mig.data.version === 2, 'first-release data is recognised and migrated');
ok(mig.data.result === null, 'the old generated timetable is dropped');
ok(mig.data.teachers.length === 2 && mig.data.teachers[1].offDays?.[0] === 2, 'teachers and their limits survive migration');
const jssMaths = mig.data.demands.filter(x => levelOf(x) === 'JSS' && x.subject.toLowerCase() === 'mathematics');
ok(jssMaths.length === 1 && jssMaths[0].periodsPerWeek === 5 && jssMaths[0].doubles === 1 && ownerOf(jssMaths[0]) === 't1', 'same subject in two JSS classes merges into one allocation (largest periods, first teacher)');
ok(mig.data.demands.filter(x => levelOf(x) === 'SS').length === 2, 'senior class subjects land in the SS timetable');
ok(mig.data.demands.every(x => x.classIds.length === 1 && (x.classIds[0] === 'JSS' || x.classIds[0] === 'SS')), 'migrated allocations point at JSS or SS only');
const again = loadAppData(JSON.parse(JSON.stringify(mig.data)));
ok(!again.migrated && again.data.demands.length === mig.data.demands.length, 'current data loads unchanged and is not migrated twice');
ok(!loadAppData(null).migrated && !loadAppData(undefined).migrated && !loadAppData('junk').migrated, 'empty or damaged data loads as an empty setup without throwing');
ok(!loadAppData({ classes: [], teachers: [], demands: [] }).migrated, 'an empty first-release payload is not reported as a migration');

// ── exports ──
const exInput = toInput({ ...EMPTY, teachers: sample.teachers, demands: sample.demands }, 3), exRes = generate(exInput);
ok(buildWorkbookBytes(exInput, exRes).length > 1000, 'Excel export builds');
const html = buildPdfHtml(exInput, exRes, { classIds: ['JSS', 'SS'], includeTeachers: true });
ok(html.includes('JSS timetable') && html.includes('SS timetable') && html.includes('TEACHER TIMETABLE'), 'PDF has a JSS page, an SS page and teacher pages');

console.log(`\n${passed} checks passed`);
