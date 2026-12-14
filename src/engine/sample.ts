// SAMPLE DATA for trying the app and the engine. Teachers and which subjects they take are ASSUMPTIONS,
// not the real staff list. Edit it freely after loading.
// The school has two timetables, JSS and SS, so each subject below is listed once with its weekly
// periods in each level (0 = not taught there). Several teachers teach in both levels.
import { LEVEL_CLASSES, JSS, SS, type LevelId } from '../data/model';
import type { Demand, Input, Teacher } from './types';

type Subj = [subject: string, jss: number, ss: number, opts?: { core?: boolean; room?: string; jssDoubles?: number; ssDoubles?: number }];
const STAFF: { name: string; subjects: Subj[] }[] = [
  { name: 'Mr. Adeyemi', subjects: [['Mathematics', 3, 4, { core: true, jssDoubles: 1 }], ['Further Mathematics', 0, 3]] },
  { name: 'Mrs. Okafor', subjects: [['English Language', 3, 4, { core: true, jssDoubles: 1 }], ['Literature', 0, 3], ['Phonics', 1, 0]] },
  { name: 'Mr. Bello', subjects: [['Basic Science', 3, 0], ['Physics', 0, 4, { core: true, room: 'Physics Lab', ssDoubles: 1 }]] },
  { name: 'Mrs. Eze', subjects: [['Chemistry', 0, 4, { room: 'Chemistry Lab' }], ['Biology', 0, 4, { room: 'Biology Lab' }], ['Agric Science', 2, 2]] },
  { name: 'Mr. Ibrahim', subjects: [['Basic Technology', 3, 0], ['Computer Studies', 2, 0, { room: 'ICT Lab' }], ['Digital Technology', 0, 2, { room: 'ICT Lab' }]] },
  { name: 'Mrs. Johnson', subjects: [['Home Economics', 2, 0], ['Business Studies', 2, 0], ['Economics', 0, 3]] },
  { name: 'Mr. Salami', subjects: [['PHE', 2, 0], ['Games', 2, 0], ['Security', 2, 0]] },
  { name: 'Mrs. Ogunleye', subjects: [['Nigerian History', 2, 0], ['Social Studies', 2, 0], ['Civics', 2, 2], ['Government', 0, 3]] },
  { name: 'Pastor Nwosu', subjects: [['CRS', 2, 2], ['CCA', 2, 0]] },
  { name: 'Mrs. Adebayo', subjects: [['Yoruba', 2, 1], ['French', 1, 0], ['Music', 1, 0]] },
];

export function sampleSchool(): Input {
  const teachers: Teacher[] = [], demands: Demand[] = [];
  STAFF.forEach((s, i) => {
    const t: Teacher = { id: `T${i + 1}`, name: s.name, maxPerDay: 6 };
    teachers.push(t);
    for (const [subject, jss, ss, o] of s.subjects) {
      const levels: [LevelId, number, number][] = [[JSS, jss, o?.jssDoubles ?? 0], [SS, ss, o?.ssDoubles ?? 0]];
      for (const [level, periods, doubles] of levels) {
        if (periods > 0) demands.push({ id: `${level}-${subject}`, subject, classIds: [level], teacherIds: [t.id], periodsPerWeek: periods, doubles, core: o?.core, roomId: o?.room });
      }
    }
  });
  return { classes: LEVEL_CLASSES, teachers, demands, seed: 7, maxMs: 6000 };
}
