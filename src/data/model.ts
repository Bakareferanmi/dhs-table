// Pure data layer for DHS Table (no React, no Expo), so it can be tested with `npm run check`.
//
// The school has real classes (JSS 1 Emerald, SS 2 Science ...). They are shown as two sheets, JSS and SS.
//
// A subject entry is an Allocation: one subject, one teacher, ONE periods-per-week number, and the classes
// it applies to. Every ticked class gets that many periods of the subject, all taught by that teacher.
// A teacher can have many allocations, in JSS and SS. Within one class a subject has only one teacher.
// The engine is handed one Demand per class, so a teacher can never be in two classes at once.
import { slotsPerWeek } from '../engine/engine';
import { defaultClasses } from '../engine/layout';
import { DHS_WEEK, type Demand, type Input, type Level, type Result, type SchoolClass, type Teacher, type UnplacedReason } from '../engine/types';

export interface Allocation {
  id: string;
  subject: string;
  teacherId: string;
  periods: number;        // per week, for each class in classIds
  doubles: number;        // double periods among them
  room?: string;          // lab or hall, one class at a time
  core: boolean;          // prefer early periods
  classIds: string[];
  together?: boolean;     // the ticked classes (same level) sit in ONE lesson, e.g. JSS 1 Emerald + Scarlet + Ruby
  group?: string;         // entries with the same group run at the same time, e.g. Physics / Chemistry / Biology in SS 1 Science
}

export interface AppData { version: 3; classes: SchoolClass[]; teachers: Teacher[]; allocations: Allocation[]; result: Result | null }
export const emptyData = (): AppData => ({ version: 3, classes: defaultClasses(), teachers: [], allocations: [], result: null });

export const WEEK_SLOTS = slotsPerWeek(DHS_WEEK);
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export const REASON_TEXT: Record<UnplacedReason, string> = {
  'class-full': 'no free period left',
  'teacher-busy': 'teacher busy in every free period',
  'room-busy': 'lab busy in every free period',
  'no-fit': 'no slot fits',
};

let counter = 0;
export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));
export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');

export const classesOf = (data: AppData, level: Level) => data.classes.filter(c => c.level === level);
export const className = (data: AppData, id: string) => data.classes.find(c => c.id === id)?.name ?? id;

/**
 * What the engine needs. An entry becomes one demand per class, or one demand for all its classes when they are
 * taught together. Entries in the same group become ONE demand: their subjects share the slot ("PHYSICS / CHEMISTRY")
 * and every teacher in the group must be free at that time. Pass `seed` only when generating.
 */
export function toInput(data: AppData, seed?: number): Input {
  const known = new Set(data.classes.map(c => c.id));
  const demands: Demand[] = [], done = new Set<string>();
  for (const a of data.allocations) {
    if (done.has(a.id)) continue;
    const members = a.group ? data.allocations.filter(m => m.group === a.group) : [a];
    members.forEach(m => done.add(m.id));
    const classIds = a.classIds.filter(c => known.has(c));
    if (!classIds.length) continue;
    const subject = members.map(m => m.subject).join(' / ');
    const teacherIds = [...new Set(members.map(m => m.teacherId))];
    const roomId = members.map(m => m.room).find(Boolean);
    const core = members.some(m => m.core) || undefined;
    const sets = a.together && classIds.length > 1 ? [classIds] : classIds.map(c => [c]);
    for (const ids of sets) demands.push({ id: `${a.id}@${ids.join('+')}`, subject, classIds: ids, teacherIds, periodsPerWeek: a.periods, doubles: a.doubles, roomId, core });
  }
  return { classes: data.classes, teachers: data.teachers, demands, week: DHS_WEEK, seed, maxMs: 6000 };
}

/** A group needs two members to mean anything. */
const tidyGroups = (allocations: Allocation[]): Allocation[] => {
  const size = new Map<string, number>();
  for (const a of allocations) if (a.group) size.set(a.group, (size.get(a.group) ?? 0) + 1);
  return allocations.map(a => (a.group && (size.get(a.group) ?? 0) < 2 ? { ...a, group: undefined } : a));
};

/** Total periods per week that a teacher has. */
export const teacherLoad = (data: AppData, teacherId: string) => data.allocations.filter(a => a.teacherId === teacherId).reduce((n, a) => n + a.periods * (a.together ? 1 : a.classIds.length), 0);
/** Periods per week a class has. Subjects that run at the same time count once. */
export function classLoad(data: AppData, classId: string) {
  const seen = new Set<string>();
  let n = 0;
  for (const a of data.allocations) {
    if (!a.classIds.includes(classId)) continue;
    const key = a.group ?? a.id;
    if (seen.has(key)) continue;
    seen.add(key); n += a.periods;
  }
  return n;
}

/** A short label for a set of classes: "JSS", "SS 2", "JSS 1 Ruby, JSS 2 Ruby" ... */
export function classesLabel(data: AppData, ids: string[]): string {
  const sel = new Set(ids), parts: string[] = [];
  const levels: [Level, string][] = [['junior', 'JSS'], ['senior', 'SS']];
  for (const [level, tag] of levels) {
    const all = classesOf(data, level);
    const mine = all.filter(c => sel.has(c.id));
    if (!mine.length) continue;
    if (mine.length === all.length) parts.push(tag);
    else if (mine.length <= 2) parts.push(...mine.map(c => c.name));
    else parts.push(`${mine.length} ${tag} classes`);
  }
  return parts.join(' + ');
}

// ───────────────────────────── subjects ─────────────────────────────

export interface AllocationDraft {
  id?: string; subject: string; teacherId: string; periods: number; doubles: number; room: string; core: boolean; classIds: string[];
  together?: boolean;     // teach the ticked classes as one lesson
  partnerId?: string;     // run at the same time as this entry (Physics beside Chemistry)
}

/**
 * Add or change a subject entry. Within one class a subject has one teacher, so a second teacher is refused.
 * Choosing a partner puts the entry in the partner's group: it then takes the partner's classes and periods,
 * and a teacher cannot be in two subjects of the same group. Editing any member of a group updates the whole group.
 */
export function saveAllocation(data: AppData, d: AllocationDraft): { data: AppData } | { error: string } {
  const subject = tidy(d.subject);
  if (!subject) return { error: 'Enter a subject name.' };
  if (!data.teachers.some(t => t.id === d.teacherId)) return { error: 'Choose the teacher.' };
  const self = d.id ? data.allocations.find(a => a.id === d.id) : undefined;
  const rest = d.id ? data.allocations.filter(a => a.id !== d.id) : data.allocations;
  const partner = d.partnerId ? rest.find(a => a.id === d.partnerId) : undefined;
  const sameGroup = !!(partner && self?.group && partner.group === self.group);

  let classIds: string[], periods: number, doubles: number, together: boolean, group: string | undefined;
  if (partner && !sameGroup) {
    ({ classIds, periods, doubles } = partner);
    together = !!partner.together;
    group = partner.group ?? uid('group');
  } else {
    classIds = data.classes.filter(c => d.classIds.includes(c.id)).map(c => c.id);   // keeps class order, drops unknown ids
    if (!classIds.length) return { error: 'Choose at least one class.' };
    periods = clamp(d.periods, 1, WEEK_SLOTS);
    doubles = clamp(d.doubles, 0, Math.floor(periods / 2));
    together = !!d.together && classIds.length > 1;
    group = partner ? self!.group : undefined;
  }
  if (together && new Set(classIds.map(c => data.classes.find(x => x.id === c)?.level)).size > 1) return { error: 'Classes taught together must be in the same level.' };
  if (group) {
    const mates = rest.filter(a => a.group === group || a.id === partner?.id);
    const clash = mates.find(m => m.teacherId === d.teacherId);
    if (clash) return { error: `${data.teachers.find(t => t.id === d.teacherId)!.name} already has ${clash.subject} at that time.` };
  }
  for (const classId of classIds) {
    const other = rest.find(a => a.classIds.includes(classId) && norm(a.subject) === norm(subject));
    if (other) {
      const who = data.teachers.find(t => t.id === other.teacherId)?.name ?? 'another teacher';
      return { error: `${subject} in ${className(data, classId)} is already taught by ${who}.` };
    }
  }
  const typed = tidy(d.room);
  const room = typed ? (rest.map(a => a.room).find(r => r && norm(r) === norm(typed)) ?? typed) : undefined;   // 'ict lab' and 'ICT Lab' are one room
  const next: Allocation = { id: d.id ?? uid('sub'), subject, teacherId: d.teacherId, periods, doubles, room, core: d.core, classIds, together: together || undefined, group };
  let allocations = self ? data.allocations.map(a => (a.id === self.id ? next : a)) : [...data.allocations, next];
  if (group) allocations = allocations.map(a => (a.id !== next.id && (a.group === group || a.id === partner?.id)
    ? { ...a, group, classIds, periods, doubles, together: together || undefined } : a));
  return { data: { ...data, allocations: tidyGroups(allocations), result: null } };
}

export const removeAllocation = (data: AppData, id: string): AppData => ({ ...data, allocations: tidyGroups(data.allocations.filter(a => a.id !== id)), result: null });

// ───────────────────────────── teachers ─────────────────────────────

export interface TeacherDraft { id?: string; name: string; maxPerDay: number; offDays: number[] }

export function saveTeacher(data: AppData, draft: TeacherDraft): { data: AppData } | { error: string } {
  const name = tidy(draft.name);
  if (!name) return { error: 'Enter the teacher’s name.' };
  if (data.teachers.some(t => t.id !== draft.id && norm(t.name) === norm(name))) return { error: 'A teacher with that name already exists.' };
  const maxPerDay = clamp(draft.maxPerDay, 1, 9);
  const offDays = [...new Set(draft.offDays)].filter(d => d >= 0 && d <= 4).sort();
  const next: Teacher = { id: draft.id ?? uid('teacher'), name, maxPerDay, ...(offDays.length ? { offDays } : {}) };
  const old = data.teachers.find(t => t.id === draft.id);
  if (!old) return { data: { ...data, teachers: [...data.teachers, next], result: null } };
  // Renaming changes no placement, so the generated timetable stays. Anything else makes it stale.
  const sameRules = old.maxPerDay === maxPerDay && JSON.stringify(old.offDays ?? []) === JSON.stringify(offDays);
  return { data: { ...data, teachers: data.teachers.map(t => (t.id === old.id ? next : t)), result: sameRules ? data.result : null } };
}

export const removeTeacher = (data: AppData, teacherId: string): AppData => ({
  ...data,
  teachers: data.teachers.filter(t => t.id !== teacherId),
  allocations: tidyGroups(data.allocations.filter(a => a.teacherId !== teacherId)),
  result: null,
});

// ───────────────────────────── classes ─────────────────────────────

export interface ClassDraft { id?: string; name: string }

/**
 * Replace the class list of one level. Drafts with an id are kept (and renamed if the name changed), drafts
 * without an id are new, empty new drafts are ignored, and existing classes missing from the list are removed.
 * Removing a class takes it out of every subject, and a subject left with no class is removed too.
 * A rename alone moves nothing, so the generated timetable stays; adding or removing a class clears it.
 */
export function saveClasses(data: AppData, level: Level, drafts: ClassDraft[]): { data: AppData } | { error: string } {
  const own = new Map(data.classes.filter(c => c.level === level).map(c => [c.id, c]));
  const next: SchoolClass[] = [];
  for (const d of drafts) {
    const name = tidy(d.name);
    if (!d.id && !name) continue;
    if (!name) return { error: 'A class needs a name.' };
    next.push({ id: d.id && own.has(d.id) ? d.id : uid('class'), name, level });
  }
  const all = [...data.classes.filter(c => c.level !== level), ...next];
  const seen = new Set<string>();
  for (const c of all) { if (seen.has(norm(c.name))) return { error: `There is more than one class called ${c.name}.` }; seen.add(norm(c.name)); }
  const kept = new Set(next.map(c => c.id));
  const removed = [...own.keys()].filter(id => !kept.has(id));
  const added = next.some(c => !own.has(c.id));
  const classes = level === 'junior' ? [...next, ...data.classes.filter(c => c.level === 'senior')] : [...data.classes.filter(c => c.level === 'junior'), ...next];
  const allocations = data.allocations.map(a => ({ ...a, classIds: a.classIds.filter(c => !removed.includes(c)) })).filter(a => a.classIds.length);
  return { data: { ...data, classes, allocations: tidyGroups(allocations), result: removed.length || added ? null : data.result } };
}

// ───────────────────────────── loading saved data ─────────────────────────────

const isTeacher = (t: any): t is Teacher => !!t && typeof t.id === 'string' && typeof t.name === 'string';
const isClass = (c: any): c is SchoolClass => !!c && typeof c.id === 'string' && typeof c.name === 'string' && (c.level === 'junior' || c.level === 'senior');

/**
 * Turn whatever is stored on the phone into the current shape.
 *  - version 3: current.
 *  - version 2 (one JSS and one SS pseudo-class): each allocation applies to every class of its level.
 *  - no version (the first release, one timetable per class): classes are kept, and demands that share
 *    teacher, subject and load are grouped into one entry. A second teacher for the same subject in the
 *    same class cannot be kept, so the later one is dropped. The old generated timetable is always dropped.
 */
export function loadAppData(raw: unknown): { data: AppData; migrated: boolean } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const teachers: Teacher[] = Array.isArray(r.teachers) ? r.teachers.filter(isTeacher) : [];
  const hasTeacher = (id: unknown) => teachers.some(t => t.id === id);

  if (r.version === 3) {
    const classes: SchoolClass[] = Array.isArray(r.classes) ? r.classes.filter(isClass) : defaultClasses();
    const allocations: Allocation[] = Array.isArray(r.allocations) ? r.allocations.filter((a: any) => a && hasTeacher(a.teacherId) && Array.isArray(a.classIds)) : [];
    return { data: { version: 3, classes, teachers, allocations: tidyGroups(allocations), result: r.result ?? null }, migrated: false };
  }

  const demands: any[] = Array.isArray(r.demands) ? r.demands : [];
  const base = emptyData();
  const allocations: Allocation[] = [];
  const taken = new Set<string>();   // class|subject
  const add = (subject: string, teacherId: string, periods: number, doubles: number, room: string | undefined, core: boolean, classIds: string[], classes: SchoolClass[]) => {
    const ids = classIds.filter(c => classes.some(x => x.id === c) && !taken.has(c + '|' + norm(subject)));
    if (!ids.length) return;
    ids.forEach(c => taken.add(c + '|' + norm(subject)));
    allocations.push({ id: uid('sub'), subject: tidy(subject), teacherId, periods: clamp(periods, 1, WEEK_SLOTS), doubles: clamp(doubles, 0, Math.floor(periods / 2)), room, core, classIds: ids });
  };

  if (r.version === 2) {
    const classes = base.classes;
    for (const d of demands) {
      const level: Level | null = d?.classIds?.[0] === 'JSS' ? 'junior' : d?.classIds?.[0] === 'SS' ? 'senior' : null;
      if (!level || !hasTeacher(d.teacherIds?.[0])) continue;
      add(d.subject, d.teacherIds[0], d.periodsPerWeek, d.doubles ?? 0, d.roomId, !!d.core, classes.filter(c => c.level === level).map(c => c.id), classes);
    }
    return { data: { ...base, teachers, allocations }, migrated: teachers.length > 0 || demands.length > 0 };
  }

  const oldClasses: SchoolClass[] = Array.isArray(r.classes) ? r.classes.filter(isClass) : [];
  const classes = oldClasses.length ? oldClasses : base.classes;
  const groups = new Map<string, { d: any; classIds: string[] }>();
  for (const d of demands) {
    if (!d || !hasTeacher(d.teacherIds?.[0]) || !Array.isArray(d.classIds)) continue;
    const key = [d.teacherIds[0], norm(d.subject ?? ''), d.periodsPerWeek, d.doubles ?? 0, d.roomId ?? '', !!d.core].join('|');
    const g = groups.get(key) ?? { d, classIds: [] };
    g.classIds.push(...d.classIds);
    groups.set(key, g);
  }
  for (const { d, classIds } of groups.values()) add(d.subject, d.teacherIds[0], d.periodsPerWeek, d.doubles ?? 0, d.roomId, !!d.core, [...new Set(classIds)], classes);
  const hadData = teachers.length > 0 || demands.length > 0;
  return { data: { version: 3, classes, teachers, allocations, result: null }, migrated: hadData };
}
