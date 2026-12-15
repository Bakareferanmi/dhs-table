// SAMPLE DATA for trying the app. The teachers and which subjects they take are made up, not the real staff list.
// Subjects and weekly periods follow the posted JSS and SS sheets. Every class gets 39 periods, which is every
// period in a week except Games, so each class row is completely full. Edit it freely after loading.
import { defaultClasses } from '../engine/layout';
import { emptyData, type Allocation, type AppData } from './model';
import type { Teacher } from '../engine/types';

type Subj = [name: string, periods: number, room?: string];
const JSS: Subj[] = [
  ['English', 5], ['Mathematics', 5], ['Intermediate Sci', 3], ['Business Studies', 2], ['Basic Tech', 2], ['Digital', 2], ['Civics', 1],
  ['Social Studies', 2], ['CRS', 2], ['PHE', 2], ['CCA', 1], ['Cosmetology', 2], ['History', 2], ['Home Economics', 2], ['Agric', 2],
  ['French', 1], ['Yoruba', 2], ['Music', 1],
];
const SS_COMMON: Subj[] = [['English', 4], ['Mathematics', 4], ['Civics', 1], ['Digital', 2], ['Yoruba', 2]];
const SS_SCIENCE: Subj[] = [
  ['Physics', 4, 'Physics Lab'], ['Chemistry', 4, 'Chemistry Lab'], ['Biology', 4, 'Biology Lab'], ['Further Maths', 3], ['Agric', 3],
  ['Literature', 3], ['Cosmetology', 2], ['Solar', 2], ['CHS', 1],
];
const SS_ART: Subj[] = [['Economics', 4], ['Government', 4], ['Account', 4], ['Commerce', 4], ['Literature', 3], ['CRS', 3], ['Catering', 2], ['Cat/Mkt', 2]];

const NAMES = [
  'Mr. Adeyemi', 'Mrs. Okafor', 'Mr. Bello', 'Mrs. Eze', 'Mr. Ibrahim', 'Mrs. Johnson', 'Mr. Salami', 'Mrs. Ogunleye', 'Pastor Nwosu',
  'Mrs. Adebayo', 'Mr. Musa', 'Miss Chukwu', 'Mr. Lawal', 'Mrs. Danjuma', 'Mr. Oladipo', 'Miss Afolabi', 'Mr. Okeke', 'Mrs. Balogun',
  'Mr. Yusuf', 'Miss Ojo', 'Mr. Akinola', 'Mrs. Nnamdi', 'Mr. Suleiman', 'Miss Taiwo', 'Mr. Olawale', 'Mrs. Hassan',
];
const CAP = 26;   // periods a week per sample teacher (they can do 29)

export function sampleData(): AppData {
  const classes = defaultClasses();
  const ids = (pred: (c: { id: string; level: string }) => boolean) => classes.filter(pred).map(c => c.id);
  const chunks: { subject: string; periods: number; room?: string; classIds: string[]; key: string }[] = [];
  for (const y of [1, 2, 3]) {
    const year = ids(c => c.id.startsWith(`jss${y}-`));
    for (const [subject, periods, room] of JSS) chunks.push({ subject, periods, room, classIds: year, key: `${subject}|0|${y}` });
  }
  for (const [stream, own] of [['science', SS_SCIENCE], ['art', SS_ART]] as const) {
    const sc = ids(c => c.id.endsWith(`-${stream}`));
    for (const [subject, periods, room] of [...SS_COMMON, ...own]) chunks.push({ subject, periods, room, classIds: sc, key: `${subject}|1|${stream}` });
  }
  chunks.sort((a, b) => a.key.localeCompare(b.key));   // same subject stays together, so teachers get sensible subject sets

  const teachers: Teacher[] = [], allocations: Allocation[] = [];
  let used = CAP;
  for (const ch of chunks) {
    const load = ch.periods * ch.classIds.length;
    if (used + load > CAP) { teachers.push({ id: `T${teachers.length + 1}`, name: NAMES[teachers.length] ?? `Teacher ${teachers.length + 1}`, maxPerDay: 6 }); used = 0; }
    used += load;
    allocations.push({ id: `s${allocations.length + 1}`, subject: ch.subject, teacherId: teachers[teachers.length - 1].id, periods: ch.periods, doubles: 0, room: ch.room, core: ['English', 'Mathematics'].includes(ch.subject), classIds: ch.classIds });
  }
  return { ...emptyData(), classes, teachers, allocations };
}
