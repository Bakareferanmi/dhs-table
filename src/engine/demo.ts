import { generate, validate } from './engine';
import { sampleSchool } from './sample';
import { grid, header } from './views';

const input = sampleSchool();
const r = generate(input);
const over = r.capacity.classes.filter(c => c.over > 0);
const both = input.teachers.filter(t => new Set(input.demands.filter(d => d.teacherIds.includes(t.id)).flatMap(d => d.classIds)).size > 1);
console.log(`timetables ${input.classes.map(c => c.name).join(' + ')}, teachers ${input.teachers.length} (${both.length} teach both JSS and SS), subject allocations ${input.demands.length}`);
console.log(`over capacity: ${over.length ? over.map(c => `${c.classId} by ${c.over}`).join(', ') : 'none'}`);
console.log(`placed ${r.placements.length} sessions, unplaced ${r.unplaced.length}, ${r.stats.attempts} attempts, ${r.stats.ms} ms`);
const problems = validate(input, r);
console.log(problems.length ? `PROBLEMS: ${problems.slice(0, 5).join('; ')}` : 'validation: no clashes');

for (const level of ['JSS', 'SS']) console.log(`\n${level} timetable\n` + header + '\n' + grid(input, r, { classId: level }).join('\n'));
const shared = both[0];
console.log(`\nTeacher: ${shared.name} (teaches JSS and SS)\n` + header + '\n' + grid(input, r, { teacherId: shared.id }).join('\n'));

let fails = 0, worst = 0;
for (let seed = 1; seed <= 20; seed++) {
  const i2 = { ...input, seed }, r2 = generate(i2);
  worst = Math.max(worst, r2.stats.ms);
  if (r2.unplaced.length || validate(i2, r2).length) fails++;
}
console.log(`\n20 seeds: ${fails} failures, slowest ${worst} ms`);
