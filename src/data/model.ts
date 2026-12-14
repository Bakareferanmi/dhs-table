// Pure data layer for DHS Table (no React, no Expo), so it can be tested with `npm run check`.
//
// The school has exactly two timetables: JSS and SS. Every JSS class follows the JSS timetable and every
// SS class follows the SS timetable. The scheduling engine still thinks in "classes", so each level is
// passed to it as one pseudo-class with the id 'JSS' or 'SS'.
//
// A teacher owns subjects. One allocation (a `Demand`) is: one subject, in one level, taught by one teacher.
// A teacher can have many subjects and can teach in both levels. Because JSS and SS are generated in one
// engine run, a teacher can never be placed in two places at the same time, even across the two timetables.
import { slotsPerWeek } from '../engine/engine';
import { DHS_WEEK, type Demand, type Input, type Result, type SchoolClass, type Teacher, type UnplacedReason } from '../engine/types';

export const JSS = 'JSS';
export const SS = 'SS';
export type LevelId = typeof JSS | typeof SS;
export const LEVELS: LevelId[] = [JSS, SS];
export const LEVEL_CLASSES: SchoolClass[] = [
  { id: JSS, name: 'JSS', level: 'junior' },
  { id: SS, name: 'SS', level: 'senior' },
];
export const WEEK_SLOTS = slotsPerWeek(DHS_WEEK);
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export interface AppData { version: 2; teachers: Teacher[]; demands: Demand[]; result: Result | null }
export const EMPTY: AppData = { version: 2, teachers: [], demands: [], result: null };

export const REASON_TEXT: Record<UnplacedReason, string> = {
  'class-full': 'no free period left in this timetable',
  'teacher-busy': 'the teacher is busy in every free period',
  'room-busy': 'the lab or room is busy in every free period',
  'no-fit': 'no slot fits (check double periods and daily limits)',
};

let counter = 0;
export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));
export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export const levelOf = (d: Demand): LevelId => (d.classIds.includes(SS) ? SS : JSS);
export const ownerOf = (d: Demand) => d.teacherIds[0];

/** What the engine needs. Pass `seed` only when generating. */
export const toInput = (data: AppData, seed?: number): Input => ({ classes: LEVEL_CLASSES, teachers: data.teachers, demands: data.demands, week: DHS_WEEK, seed });

// ───────────────────────────── subjects ─────────────────────────────

export interface LevelLoad { periods: number; doubles: number }
/** One subject of one teacher, with its weekly load in each level. A level with 0 periods is not taught. */
export interface SubjectEntry { teacherId: string; subject: string; room?: string; core: boolean; load: Record<LevelId, LevelLoad> }
export type EntryRef = { teacherId: string; subject: string };

export const emptyLoad = (): Record<LevelId, LevelLoad> => ({ JSS: { periods: 0, doubles: 0 }, SS: { periods: 0, doubles: 0 } });
const sameEntry = (d: Demand, ref: EntryRef) => ownerOf(d) === ref.teacherId && norm(d.subject) === norm(ref.subject);

/** Group the allocations into one entry per teacher and subject. */
export function entriesOf(demands: Demand[]): SubjectEntry[] {
  const map = new Map<string, SubjectEntry>();
  for (const d of demands) {
    const teacherId = ownerOf(d);
    if (!teacherId) continue;
    const key = teacherId + '|' + norm(d.subject);
    let e = map.get(key);
    if (!e) { e = { teacherId, subject: d.subject, room: d.roomId, core: !!d.core, load: emptyLoad() }; map.set(key, e); }
    e.load[levelOf(d)] = { periods: d.periodsPerWeek, doubles: d.doubles ?? 0 };
    e.room = e.room ?? d.roomId;
    e.core = e.core || !!d.core;
  }
  return [...map.values()].sort((a, b) => a.subject.localeCompare(b.subject));
}

export const levelTotals = (demands: Demand[]): Record<LevelId, number> => {
  const t: Record<LevelId, number> = { JSS: 0, SS: 0 };
  for (const d of demands) t[levelOf(d)] += d.periodsPerWeek;
  return t;
};
export const teacherLoad = (demands: Demand[], teacherId: string) => demands.filter(d => ownerOf(d) === teacherId).reduce((n, d) => n + d.periodsPerWeek, 0);

/** Add or change a subject. A subject has one teacher in each level, so a clash of owners is refused. */
export function saveEntry(data: AppData, entry: SubjectEntry, original?: EntryRef): { data: AppData } | { error: string } {
  const subject = entry.subject.trim().replace(/\s+/g, ' ');
  if (!subject) return { error: 'Enter a subject name.' };
  if (!data.teachers.some(t => t.id === entry.teacherId)) return { error: 'Choose the teacher for this subject.' };
  const levels = LEVELS.filter(l => entry.load[l].periods > 0);
  if (!levels.length) return { error: 'Give the subject at least one period a week in JSS or SS.' };
  const rest = original ? data.demands.filter(d => !sameEntry(d, original)) : data.demands;
  for (const l of levels) {
    const other = rest.find(d => levelOf(d) === l && norm(d.subject) === norm(subject));
    if (other) {
      const who = data.teachers.find(t => t.id === ownerOf(other))?.name ?? 'another teacher';
      return { error: `${subject} in ${l} is already taught by ${who}. A subject has one teacher in each timetable.` };
    }
  }
  const typed = entry.room?.trim();
  const room = typed ? (rest.map(d => d.roomId).find(r => r && norm(r) === norm(typed)) ?? typed) : undefined;   // 'ict lab' and 'ICT Lab' are one room
  const added: Demand[] = levels.map(l => {
    const periods = clamp(entry.load[l].periods, 1, WEEK_SLOTS);
    return { id: uid('alloc'), subject, classIds: [l], teacherIds: [entry.teacherId], periodsPerWeek: periods, doubles: clamp(entry.load[l].doubles, 0, Math.floor(periods / 2)), roomId: room, core: entry.core || undefined };
  });
  return { data: { ...data, demands: [...rest, ...added], result: null } };
}

export const removeAllocation = (data: AppData, demandId: string): AppData => ({ ...data, demands: data.demands.filter(d => d.id !== demandId), result: null });
export const removeEntry = (data: AppData, ref: EntryRef): AppData => ({ ...data, demands: data.demands.filter(d => !sameEntry(d, ref)), result: null });

// ───────────────────────────── teachers ─────────────────────────────

export interface TeacherDraft { id?: string; name: string; maxPerDay: number; offDays: number[] }

export function saveTeacher(data: AppData, draft: TeacherDraft): { data: AppData } | { error: string } {
  const name = draft.name.trim().replace(/\s+/g, ' ');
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
  demands: data.demands.filter(d => ownerOf(d) !== teacherId),
  result: null,
});

// ───────────────────────────── loading saved data ─────────────────────────────

const isTeacher = (t: any): t is Teacher => !!t && typeof t.id === 'string' && typeof t.name === 'string';

/**
 * Turn whatever is stored on the phone into the current shape.
 * The first release saved a list of classes. Those are folded into one JSS and one SS timetable:
 * allocations are merged by level and subject (largest periods kept, first teacher kept), and the old
 * generated timetable is dropped because its placements point at classes that no longer exist.
 */
export function loadAppData(raw: unknown): { data: AppData; migrated: boolean } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const teachers: Teacher[] = Array.isArray(r.teachers) ? r.teachers.filter(isTeacher) : [];
  const demands: Demand[] = Array.isArray(r.demands) ? r.demands : [];
  if (r.version === 2) return { data: { version: 2, teachers, demands, result: r.result ?? null }, migrated: false };

  const levelByClass = new Map<string, LevelId>((Array.isArray(r.classes) ? r.classes : []).map((c: any) => [c?.id, c?.level === 'senior' ? SS : JSS]));
  const merged = new Map<string, Demand>();
  for (const d of demands) {
    const teacherId = d?.teacherIds?.[0];
    if (!teacherId || !teachers.some(t => t.id === teacherId) || !Array.isArray(d.classIds)) continue;
    for (const l of new Set<LevelId>(d.classIds.map(c => levelByClass.get(c) ?? JSS))) {
      const key = l + '|' + norm(d.subject);
      const m = merged.get(key);
      if (!m) merged.set(key, { id: uid('alloc'), subject: d.subject, classIds: [l], teacherIds: [teacherId], periodsPerWeek: d.periodsPerWeek, doubles: d.doubles, roomId: d.roomId, core: d.core });
      else { m.periodsPerWeek = Math.max(m.periodsPerWeek, d.periodsPerWeek); m.doubles = Math.max(m.doubles ?? 0, d.doubles ?? 0); m.core = m.core || d.core; m.roomId = m.roomId ?? d.roomId; }
    }
  }
  const hadData = teachers.length > 0 || demands.length > 0;
  return { data: { version: 2, teachers, demands: [...merged.values()], result: null }, migrated: hadData };
}
