// Run with: npm run check
// Plain assertions, no test framework. Any failure throws and the script exits non-zero.
import { capacityReport, generate, validate } from '../engine/engine';
import { DHS_WEEK } from '../engine/types';
import { buildPdfHtml, buildWorkbookBytes, cellsFor, levelBlocks } from '../export/timetableExport';
import { emptyData, loadAppData, removeTeacher, saveAllocation, saveClasses, saveTeacher, teacherLoad, classLoad, toInput, type AppData } from './model';
import { sampleData } from './sample';
import { colIndex as colIndexOf } from '../engine/layout';

let passed = 0;
function ok(cond: unknown, msg: string) { if (!cond) throw new Error('FAIL: ' + msg); passed++; console.log('ok  ' + msg); }
function apply(r: { data: AppData } | { error: string }): AppData { if ('error' in r) throw new Error('unexpected error: ' + r.error); return r.data; }
const draft = (teacherId: string, subject: string, periods: number, classIds: string[], extra: object = {}) => ({ subject, teacherId, periods, doubles: 0, room: '', core: false, classIds, ...extra });

// ── classes ──
let d = emptyData();
ok(d.classes.filter(c => c.level === 'junior').length === 9 && d.classes.filter(c => c.level === 'senior').length === 6, 'default school has 9 JSS and 6 SS classes');

// ── teachers and subjects ──
d = apply(saveTeacher(d, { name: 'Mr. Ade', maxPerDay: 6, offDays: [] }));
d = apply(saveTeacher(d, { name: 'Mrs. Bola', maxPerDay: 6, offDays: [4] }));
const [ade, bola] = d.teachers;
ok('error' in saveTeacher(d, { name: '  mr.  ADE ', maxPerDay: 6, offDays: [] }), 'duplicate teacher name refused');
const jss1 = ['jss1-emerald', 'jss1-scarlet', 'jss1-ruby'], ss1 = ['ss1-science', 'ss1-art'];
d = apply(saveAllocation(d, draft(ade.id, 'Mathematics', 4, [...jss1, ...ss1])));
ok(d.allocations.length === 1 && d.allocations[0].classIds.length === 5, 'one periods value applies to ticked JSS and SS classes together');
ok(teacherLoad(d, ade.id) === 20 && classLoad(d, 'jss1-ruby') === 4, 'loads count periods per class');
d = apply(saveAllocation(d, draft(ade.id, 'Further Mathematics', 3, ['ss1-science'])));
ok(d.allocations.filter(a => a.teacherId === ade.id).length === 2, 'a teacher can have several subjects');
const clash = saveAllocation(d, draft(bola.id, 'mathematics', 3, ['jss1-ruby']));
ok('error' in clash && clash.error.includes('Mr. Ade'), 'second teacher for a subject in a class refused, naming the owner');
d = apply(saveAllocation(d, draft(bola.id, 'Mathematics', 3, ['jss2-ruby'])));
ok(d.allocations.length === 3, 'same subject, different class, different teacher is fine');
const id0 = d.allocations[0].id;
const edited = apply(saveAllocation(d, { ...draft(ade.id, 'Mathematics', 6, [...jss1]), id: id0 }));
ok(edited.allocations.find(a => a.id === id0)!.periods === 6 && edited.allocations.find(a => a.id === id0)!.classIds.length === 3, 'editing a subject does not clash with itself');
d = apply(saveAllocation(d, draft(bola.id, 'Physics', 4, ['ss1-science'], { room: 'physics lab' })));
d = apply(saveAllocation(d, draft(bola.id, 'Chemistry', 4, ['ss1-science'], { room: 'Physics Lab' })));
ok(new Set(d.allocations.map(a => a.room).filter(Boolean)).size === 1, 'room names differing by case are one room');
ok('error' in saveAllocation(d, draft('missing', 'Biology', 2, ['ss1-art'])), 'needs an existing teacher');
ok('error' in saveAllocation(d, draft(ade.id, 'Biology', 2, [])), 'needs at least one class');
const removed = removeTeacher(d, bola.id);
ok(!removed.teachers.some(t => t.id === bola.id) && !removed.allocations.some(a => a.teacherId === bola.id), 'removing a teacher removes their subjects');

// ── editing classes ──
const base = sampleData();
const renamed = apply(saveClasses(base, 'junior', base.classes.filter(c => c.level === 'junior').map(c => ({ id: c.id, name: c.id === 'jss1-ruby' ? 'JSS 1 Gold' : c.name }))));
ok(renamed.classes.find(c => c.id === 'jss1-ruby')!.name === 'JSS 1 Gold', 'class can be renamed');
const gen0 = generate(toInput(base, 1));
const withResult: AppData = { ...base, result: gen0 };
const keep = apply(saveClasses(withResult, 'junior', base.classes.filter(c => c.level === 'junior').map(c => ({ id: c.id, name: c.name + '!' }))));
ok(keep.result !== null, 'rename keeps the timetable');
const less = apply(saveClasses(withResult, 'senior', base.classes.filter(c => c.level === 'senior' && c.id !== 'ss3-art').map(c => ({ id: c.id, name: c.name }))));
ok(less.result === null && !less.allocations.some(a => a.classIds.includes('ss3-art')), 'removing a class clears the timetable and strips it from subjects');
ok('error' in saveClasses(base, 'junior', [{ name: 'A' }, { name: 'a' }]), 'duplicate class names refused');

// ── combined classes and subjects at the same time ──
{
  let x = apply(saveTeacher(emptyData(), { name: 'A', maxPerDay: 6, offDays: [] }));
  for (const n of ['B', 'C', 'D', 'E']) x = apply(saveTeacher(x, { name: n, maxPerDay: 6, offDays: [] }));
  const [A, B, Cc, D, E] = x.teachers;
  const sci = ['ss1-science'];
  x = apply(saveAllocation(x, draft(A.id, 'Physics', 4, sci)));
  const phy = x.allocations[0].id;
  x = apply(saveAllocation(x, { ...draft(B.id, 'Chemistry', 1, ['jss1-ruby']), partnerId: phy }));
  ok(x.allocations[1].periods === 4 && x.allocations[1].classIds[0] === 'ss1-science' && x.allocations[1].group === x.allocations[0].group, 'a subject set to run at the same time takes the partner classes and periods');
  const bad = saveAllocation(x, { ...draft(A.id, 'Biology', 4, sci), partnerId: phy });
  ok('error' in bad && bad.error.includes('Physics'), 'a teacher cannot be in two subjects of the same time group');
  x = apply(saveAllocation(x, { ...draft(Cc.id, 'Biology', 1, sci), partnerId: phy }));
  ok(x.allocations.length === 3 && new Set(x.allocations.map(a => a.group)).size === 1, 'three subjects can share one time');
  ok(classLoad(x, 'ss1-science') === 4, 'subjects at the same time count once for the class');
  const edited = apply(saveAllocation(x, { ...draft(B.id, 'Chemistry', 5, sci), id: x.allocations[1].id, partnerId: phy }));
  ok(edited.allocations.every(a => a.periods === 5), 'editing one member updates the whole group');
  const left = apply(saveAllocation(x, { ...draft(B.id, 'Chemistry', 2, sci), id: x.allocations[1].id }));
  ok(left.allocations[1].group === undefined && left.allocations[0].group !== undefined, 'clearing the partner leaves the group');
  const two = removeTeacher(x, Cc.id);
  ok(two.allocations.length === 2 && two.allocations.every(a => a.group), 'removing a member keeps a group of two');
  ok(removeTeacher(two, B.id).allocations.every(a => !a.group), 'a group of one is dissolved');

  const gin = toInput(x, 1).demands;
  ok(gin.length === 1 && gin[0].subject === 'Physics / Chemistry / Biology' && gin[0].teacherIds.length === 3, 'a time group is one engine demand with every teacher');

  x = apply(saveAllocation(x, { ...draft(D.id, 'Yoruba', 2, ['jss1-emerald', 'jss1-scarlet', 'jss1-ruby']), together: true }));
  const y = toInput(x, 1).demands.filter(q => q.subject === 'Yoruba');
  ok(y.length === 1 && y[0].classIds.length === 3, 'classes taught together are one demand');
  ok(teacherLoad(x, D.id) === 2, 'a combined lesson counts once for the teacher');
  ok('error' in saveAllocation(x, { ...draft(E.id, 'Civics', 1, ['jss1-ruby', 'ss1-art']), together: true }), 'classes taught together must share a level');
  const run = generate(toInput(x, 5));
  ok(run.unplaced.length === 0 && validate(toInput(x, 5), run).length === 0, 'combined and same-time lessons place without clashes');
  const yp = run.placements.filter(q => q.subject === 'Yoruba');
  ok(yp.length === 2 && yp.every(q => q.classIds.length === 3), 'combined Yoruba is placed twice, each for all three classes at once');
  const blk = levelBlocks(toInput(x, 5), run, 'junior');
  const cell = blk[yp[0].day].cells[0][colIndexOf(yp[0].period)];
  ok(cell.k === 'lesson' && cell.rows === 3, 'combined lesson spans three rows on the sheet');
  const html2 = buildPdfHtml(toInput(x, 5), run, { levels: ['junior', 'senior'], includeTeachers: false });
  ok(html2.includes('rowspan="3"') && /PHYSICS \/ CHEMISTRY \/ BIOLOGY|PHYS\/CHEM\/BIOL/.test(html2), 'PDF shows the combined cell and the same-time subjects');
  ok(buildWorkbookBytes(toInput(x, 5), run).length > 5000, 'Excel builds with merged lessons');
}

// ── migration ──
ok(loadAppData(null).data.version === 3 && loadAppData('junk').data.classes.length === 15, 'junk loads as an empty v3 school');
const v2 = loadAppData({ version: 2, teachers: [{ id: 't', name: 'T', maxPerDay: 6, offDays: [] }], demands: [{ id: 'x', subject: 'English', classIds: ['JSS'], teacherIds: ['t'], periodsPerDay: 1, doubles: 0, core: true, periods: 4 }] });
ok(v2.data.version === 3, 'v2 data migrates');
const v1 = loadAppData({ teachers: [{ id: 't', name: 'T', maxPerDay: 6, offDays: [] }], classes: [{ id: 'c1', name: 'JSS 1A' }], demands: [], result: { placements: [] } });
ok(v1.data.version === 3 && v1.data.result === null, 'v1 data migrates and drops the old timetable');
const roundTrip = loadAppData(JSON.parse(JSON.stringify(withResult)));
ok(!roundTrip.migrated && roundTrip.data.allocations.length === base.allocations.length, 'v3 data round-trips');

// ── the sample school and the engine ──
const input = toInput(base, 7);
for (const c of base.classes) if (classLoad(base, c.id) !== 39) throw new Error('class not 39: ' + c.id);
ok(true, 'every sample class has exactly 39 periods (the week minus Games)');
const cap = capacityReport(input);
ok(cap.slotsPerWeek === 39 && cap.classes.every(c => c.over === 0) && cap.teachers.every(t => t.over === 0), 'capacity report: 39 usable periods, nobody over');
let worst = 0;
for (let seed = 1; seed <= 15; seed++) {
  const r = generate(toInput(base, seed));
  const v = validate(toInput(base, seed), r);
  if (r.unplaced.length || v.length) throw new Error(`seed ${seed}: ${r.unplaced.length} unplaced, ${v.length} problems`);
  worst = Math.max(worst, r.placements.length);
  const bad = r.placements.filter(p => (p.day === 2 && (p.period === 4 || p.period === 5 || (p.span === 2 && p.period === 3))) || p.period > DHS_WEEK.periodsPerDay[p.day] || p.period + p.span - 1 > DHS_WEEK.periodsPerDay[p.day]);
  if (bad.length) throw new Error(`seed ${seed}: lessons in closed periods`);
}
ok(true, '15 seeds: everything placed, no clashes, nothing in Games or after Friday 5th');
const res = generate(input);
ok(res.placements.every(p => p.classIds.length === 1), 'each placement belongs to one class');

// ── exports ──
const tid = input.teachers[0].id;
const slots = cellsFor(input, res, { teacherId: tid });
ok(slots[3][2] && (slots[3][2] as any).closed, 'teacher page shows Games on Wednesday 4th');
const blocks = levelBlocks(input, res, 'junior');
ok(blocks.length === 5 && blocks[2].cells[0][4].k === 'closed' && blocks[4].cells[0][COLS_ECA()].k === 'closed', 'level sheet has Games on Wednesday and activities on Friday');
function COLS_ECA() { return 7; }
const html = buildPdfHtml(input, res, { levels: ['junior', 'senior'], includeTeachers: true });
ok(html.includes('JUNIOR TIME TABLE') && html.includes('SENIOR TIME TABLE') && html.includes('GAMES') && html.includes('EXTRA CURRICULUM ACTIVITIES'), 'PDF has both level sheets, Games and activities');
ok((html.match(/class="page"/g) ?? []).length === 2 + input.teachers.length, 'PDF has a page per level and per teacher');
const bytes = buildWorkbookBytes(input, res);
ok(bytes.length > 5000 && bytes[0] === 0x50 && bytes[1] === 0x4b, 'Excel file is a zip of a sensible size');

console.log(`\n${passed} checks passed`);
