// The printed layout of the school's timetable sheets. Shared by the app screen, the PDF and the Excel export,
// so all three look like the sheets pinned on the notice board.
//
//   1ST 2ND 3RD | SHORT BREAK | 4TH 5TH | LONG BREAK | 6TH 7TH 8TH | LUNCH BREAK | 9TH
//
// Wednesday 4TH and 5TH are GAMES (see DHS_WEEK.blocked). On Friday lessons stop after 5TH and
// EXTRA CURRICULUM ACTIVITIES fill the rest of the day.
import type { Level, SchoolClass } from './types';

export const SESSION = '2026/2027';
export const DAY_LONG = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
export const ECA_LABEL = 'EXTRA CURRICULUM ACTIVITIES';

export type Col =
  | { kind: 'period'; period: number; label: string; time: string }
  | { kind: 'break'; label: string; time: string; after: number };

const p = (period: number, label: string, time: string): Col => ({ kind: 'period', period, label, time });
const b = (label: string, time: string, after: number): Col => ({ kind: 'break', label, time, after });

export const COLS: Col[] = [
  p(1, '1ST', '8:20AM-9:00AM'),
  p(2, '2ND', '9:00AM-9:40AM'),
  p(3, '3RD', '9:40AM-10:20AM'),
  b('SHORT BREAK', '10:20AM-10:40AM', 3),
  p(4, '4TH', '10:40AM-11:20AM'),
  p(5, '5TH', '11:20AM-12:00PM'),
  b('LONG BREAK', '12:00PM-12:40PM', 5),
  p(6, '6TH', '12:40PM-1:20PM'),
  p(7, '7TH', '1:20PM-2:00PM'),
  p(8, '8TH', '2:00PM-2:40PM'),
  b('LUNCH BREAK', '2:40PM-3:00PM', 8),
  p(9, '9TH', '3:00PM-3:45PM'),
];

/** Index of a period's column inside COLS. */
export const colIndex = (period: number) => COLS.findIndex(c => c.kind === 'period' && c.period === period);

export const LEVEL_TITLE: Record<Level, string> = {
  junior: `JUNIOR TIME TABLE ${SESSION} ACADEMIC SESSION`,
  senior: `SENIOR TIME TABLE ${SESSION} ACADEMIC SESSION`,
};

/** The school's classes as they are on the sheets. Editable in the app. */
export function defaultClasses(): SchoolClass[] {
  const out: SchoolClass[] = [];
  for (const y of [1, 2, 3]) for (const arm of ['Emerald', 'Scarlet', 'Ruby']) out.push({ id: `jss${y}-${arm.toLowerCase()}`, name: `JSS ${y} ${arm}`, level: 'junior' });
  for (const y of [1, 2, 3]) for (const [key, arm] of [['science', 'Science'], ['art', 'Art/Com']]) out.push({ id: `ss${y}-${key}`, name: `SS ${y} ${arm}`, level: 'senior' });
  return out;
}

/** Shortens "PHYSICS / CHEMISTRY / BIOLOGY" for print cells: whole names when they fit, else 4 letters or initials. */
export function fitLabel(text: string, limit: number): string {
  if (text.length <= limit || !text.includes(' / ')) return text;
  return text.split(' / ').map(w => { const words = w.trim().split(/\s+/); return words.length > 1 ? words.map(x => x[0]).join('') : w.slice(0, 4); }).join('/').toUpperCase();
}
