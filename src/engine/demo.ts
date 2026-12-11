import { generate, validate } from './engine';
import { sampleSchool } from './sample';

for (const trim of [false, true]) {
  const input = sampleSchool({ trimReading: trim });
  const r = generate(input);
  const over = r.capacity.classes.filter(c => c.over > 0);
  const shared = input.teachers.filter(t => new Set(input.demands.filter(d => d.teacherIds.includes(t.id)).flatMap(d => d.classIds.map(c => input.classes.find(x => x.id === c)!.level))).size > 1);
  console.log(`\n== ${trim ? 'Reading trimmed' : 'As per sheet (JSS 1 & 2 = 42 periods)'} ==`);
  console.log(`classes ${input.classes.length}, teachers ${input.teachers.length} (${shared.length} teach both levels), demands ${input.demands.length}`);
  console.log(`over capacity: ${over.length ? over.map(c => `${c.classId} by ${c.over}`).join(', ') : 'none'}`);
  console.log(`placed ${r.placements.length} sessions, unplaced ${r.unplaced.length}, ${r.stats.attempts} attempts, ${r.stats.ms} ms`);
  const reasons = r.unplaced.reduce<Record<string, number>>((a, u) => ((a[u.reason] = (a[u.reason] ?? 0) + 1), a), {});
  console.log('unplaced reasons', reasons);
  const problems = validate(input, r);
  console.log(problems.length ? `PROBLEMS: ${problems.slice(0, 5).join('; ')}` : 'validation: no clashes');
}

import { grid, header } from './views';
const input = sampleSchool({ trimReading: true });
const res = generate(input);
console.log('\nJSS 3 Ruby\n' + header + '\n' + grid(input, res, { classId: 'JSS3-Ruby' }).join('\n'));
console.log('\nSS 3 Science\n' + header + '\n' + grid(input, res, { classId: 'SS3-S' }).join('\n'));
const mt = input.teachers.find(t => t.name.startsWith('Mathematics teacher 3'))!;
console.log(`\nTeacher: ${mt.name}\n` + header + '\n' + grid(input, res, { teacherId: mt.id }).join('\n'));
let fails = 0, worst = 0;
for (let seed = 1; seed <= 20; seed++) { const i2 = { ...input, seed }; const r2 = generate(i2); worst = Math.max(worst, r2.stats.ms); if (r2.unplaced.length || validate(i2, r2).length) fails++; }
console.log(`\n20 seeds: ${fails} failures, slowest ${worst} ms`);
