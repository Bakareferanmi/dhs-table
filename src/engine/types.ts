export type Level = 'junior' | 'senior';

export interface SchoolClass { id: string; name: string; level: Level }

export interface Teacher {
  id: string;
  name: string;
  maxPerDay: number;      // e.g. 6
  offDays?: number[];     // 0 = Monday ... 4 = Friday
}

/** One thing to timetable: a subject, for one or more classes, with one or more teachers. */
export interface Demand {
  id: string;
  subject: string;
  classIds: string[];     // more than one = combined classes (same level only)
  teacherIds: string[];   // all must be free together; more than one = parallel options in one slot
  periodsPerWeek: number;
  doubles?: number;       // double periods wanted (rare). Default 0
  roomId?: string;        // labs and halls: one class at a time
  core?: boolean;         // prefer early periods
}

/** Periods in each day, and the blocks a double period may not cross (breaks sit between blocks). */
export interface Week { periodsPerDay: number[]; blocks: number[][] }

export const DHS_WEEK: Week = {
  periodsPerDay: [9, 9, 9, 9, 5],            // Friday ends after period 5
  blocks: [[1, 2, 3], [4, 5], [6, 7, 8], [9]], // breaks after 3, 5 (lunch) and 8
};

export interface Placement {
  demandId: string; subject: string;
  classIds: string[]; teacherIds: string[]; roomId?: string;
  day: number; period: number; span: 1 | 2;
}

export type UnplacedReason = 'class-full' | 'teacher-busy' | 'room-busy' | 'no-fit';
export interface Unplaced {
  demandId: string; subject: string; classIds: string[]; span: 1 | 2; reason: UnplacedReason;
}

export interface CapacityReport {
  slotsPerWeek: number;
  classes: { classId: string; needed: number; over: number }[];   // over > 0 means too many periods
  teachers: { teacherId: string; needed: number; available: number; over: number }[];
}

export interface Input {
  classes: SchoolClass[];
  teachers: Teacher[];
  demands: Demand[];
  week?: Week;
  fixed?: Placement[];         // already decided or locked placements
  preferCoreEarly?: boolean;   // default true
  seed?: number;
  maxMs?: number;              // time budget, default 4000
}

export interface Result {
  placements: Placement[];
  unplaced: Unplaced[];
  capacity: CapacityReport;
  stats: { attempts: number; ms: number };
}
