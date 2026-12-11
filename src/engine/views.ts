import { DHS_WEEK, Input, Result } from './types';
const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
/** A grid of text for one class or one teacher: grid[period-1][day]. */
export function grid(input: Input, r: Result, who: { classId?: string; teacherId?: string }) {
  const week = input.week ?? DHS_WEEK, name = new Map(input.teachers.map(t => [t.id, t.name]));
  const g: string[][] = Array.from({ length: 9 }, () => Array(5).fill(''));
  for (const p of r.placements) {
    if (who.classId ? !p.classIds.includes(who.classId) : !p.teacherIds.includes(who.teacherId!)) continue;
    for (let i = 0; i < p.span; i++) g[p.period - 1 + i][p.day] = p.subject + (p.span === 2 ? ' (dbl)' : '') + (who.teacherId ? ` ${p.classIds.join('+')}` : '');
  }
  return g.map((row, i) => `P${i + 1} ` + row.map((c, d) => (i < week.periodsPerDay[d] ? (c || '-').slice(0, 22) : '').padEnd(24)).join(''));
}
export const header = '   ' + DAY.map(d => d.padEnd(24)).join('');
