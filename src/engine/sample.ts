// SAMPLE DATA for testing the engine. Periods per week come from the school's allocation sheet.
// Stream skips (which SS subjects Science or Art/Com classes take) and all teachers are ASSUMPTIONS.
import { Demand, Input, SchoolClass, Teacher } from './types';

type Row = [subject: string, periods: number, opts?: { core?: boolean; doubles?: number }];
const CORE = { core: true };
const J12: Row[] = [['English Language', 4, CORE], ['Mathematics', 4, CORE], ['Intermediate Science', 4], ['Digital Technology', 2], ['Cosmetology', 2], ['Business Studies', 3], ['PHE', 3], ['CCA', 3], ['Nigerian History', 3], ['CRS', 3], ['Socio-cultural Studies', 3], ['Yoruba', 2], ['French', 1], ['Phonics', 1], ['Games', 2], ['Reading', 1]];
const J3: Row[] = [['English Language', 3, { core: true, doubles: 1 }], ['Mathematics', 3, { core: true, doubles: 1 }], ['Basic Science', 3], ['Basic Technology', 3], ['Computer Studies', 2], ['Home Economics', 2], ['Business Studies', 2], ['PHE', 2], ['CCA', 2], ['Nigerian History', 2], ['CRS', 2], ['Social Studies', 2], ['Agric Science', 2], ['Security', 2], ['Civics', 2], ['Yoruba', 2], ['French', 1], ['Music', 1], ['Phonics', 1], ['Games', 2]];
const S12_SCI: Row[] = [['English Language', 5, CORE], ['Mathematics', 4, CORE], ['CHS', 3], ['Solar', 3], ['Digital Technology', 2], ['Physics', 5, { core: true, doubles: 1 }], ['Chemistry', 5], ['Further Mathematics', 3], ['Biology', 5], ['Yoruba', 2], ['Phonics', 1], ['Games', 2]];
const S12_ART: Row[] = [['English Language', 4, CORE], ['Mathematics', 4, CORE], ['CHS', 3], ['Cosmetology', 2], ['Digital Technology', 2], ['CRS', 4], ['Government', 4], ['Agric', 3], ['Literature', 3], ['Economics', 4], ['Yoruba', 2], ['Phonics', 1], ['Catering', 3], ['Games', 2]];
const S3_SCI: Row[] = [['English Language', 5, CORE], ['Mathematics', 6, { core: true, doubles: 1 }], ['Civics', 3], ['Physics', 5, { core: true, doubles: 1 }], ['Chemistry', 5], ['Further Mathematics', 4], ['Biology', 4], ['Yoruba', 2]];
const S3_ART: Row[] = [['English Language', 5, CORE], ['Mathematics', 6, { core: true, doubles: 1 }], ['Civics', 3], ['CRS', 4], ['Government', 4], ['Agric', 3], ['Literature', 4], ['Economics', 4], ['Yoruba', 2], ['Catering', 3]];

export function sampleSchool(opts: { trimReading?: boolean } = {}): Input {
  const classes: SchoolClass[] = [];
  const plan: { cls: SchoolClass; rows: Row[] }[] = [];
  for (const lvl of [1, 2, 3]) for (const house of ['Emerald', 'Scarlet', 'Ruby']) {
    const c: SchoolClass = { id: `JSS${lvl}-${house}`, name: `JSS ${lvl} ${house}`, level: 'junior' };
    classes.push(c); plan.push({ cls: c, rows: lvl === 3 ? J3 : J12 });
  }
  for (const lvl of [1, 2, 3]) for (const st of ['Science', 'Art/Com']) {
    const c: SchoolClass = { id: `SS${lvl}-${st[0]}`, name: `SS ${lvl} ${st}`, level: 'senior' };
    classes.push(c); plan.push({ cls: c, rows: lvl === 3 ? (st === 'Science' ? S3_SCI : S3_ART) : (st === 'Science' ? S12_SCI : S12_ART) });
  }
  // Auto-assign teachers by subject, pooled across levels, so some teach both junior and senior.
  const teachers: Teacher[] = [], load = new Map<string, number>(), current = new Map<string, Teacher>(), demands: Demand[] = [];
  const teacherFor = (subject: string, n: number) => {
    let t = current.get(subject);
    if (!t || (load.get(t.id) ?? 0) + n > 24) {
      t = { id: `T-${subject}-${teachers.filter(x => x.id.startsWith(`T-${subject}-`)).length + 1}`, name: `${subject} teacher ${teachers.filter(x => x.id.startsWith(`T-${subject}-`)).length + 1}`, maxPerDay: 6 };
      teachers.push(t); current.set(subject, t);
    }
    load.set(t.id, (load.get(t.id) ?? 0) + n); return t;
  };
  const rooms: Record<string, string> = { Physics: 'Physics Lab', Chemistry: 'Chemistry Lab', Biology: 'Biology Lab', 'Digital Technology': 'ICT Lab', 'Computer Studies': 'ICT Lab' };
  // Music is taken by the three classes of a level together (combined classes), JSS 1 and JSS 2.
  const musicT = { id: 'T-Music', name: 'Music teacher', maxPerDay: 6 }; teachers.push(musicT);
  for (const lvl of [1, 2]) demands.push({ id: `JSS${lvl}-Music`, subject: 'Music', classIds: ['Emerald', 'Scarlet', 'Ruby'].map(h => `JSS${lvl}-${h}`), teacherIds: [musicT.id], periodsPerWeek: 1 });
  for (const { cls, rows } of plan) for (const [subject, periods, o] of rows) {
    if (opts.trimReading !== false && subject === 'Reading') continue;
    const t = teacherFor(subject, periods);
    demands.push({ id: `${cls.id}-${subject}`, subject, classIds: [cls.id], teacherIds: [t.id], periodsPerWeek: periods, core: o?.core, doubles: o?.doubles, roomId: rooms[subject] });
  }
  if (opts.trimReading === false) { /* keep Reading: JSS 1 & 2 then total 42 periods, one over the week */ }
  return { classes, teachers, demands, seed: 7, maxMs: 6000 };
}
