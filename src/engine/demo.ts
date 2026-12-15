import { generate, validate } from './engine';
import { sampleData } from '../data/sample';
import { classLoad, teacherLoad, toInput } from '../data/model';

const data = sampleData();
const input = toInput(data, 7);
const r = generate(input);
const over = r.capacity.classes.filter(c => c.over > 0);
console.log(`classes ${data.classes.length}, teachers ${data.teachers.length}, subject entries ${data.allocations.length}, sessions to place ${input.demands.reduce((n, d) => n + d.periodsPerWeek, 0)}`);
console.log(`class loads: ${[...new Set(data.classes.map(c => classLoad(data, c.id)))].join(', ')}   teacher loads: ${data.teachers.map(t => teacherLoad(data, t.id)).join(' ')}`);
console.log(`over capacity: ${over.length ? over.map(c => `${c.classId} by ${c.over}`).join(', ') : 'none'}`);
console.log(`placed ${r.placements.length}, unplaced ${r.unplaced.length}, ${r.stats.attempts} attempts, ${r.stats.ms} ms`);
const problems = validate(input, r);
console.log(problems.length ? `PROBLEMS: ${problems.slice(0, 5).join('; ')}` : 'validation: no clashes');

let fails = 0, worst = 0, sum = 0;
for (let seed = 1; seed <= 20; seed++) {
  const i2 = toInput(data, seed), r2 = generate(i2);
  worst = Math.max(worst, r2.stats.ms); sum += r2.stats.ms;
  if (r2.unplaced.length || validate(i2, r2).length) fails++;
}
console.log(`20 seeds: ${fails} failures, average ${Math.round(sum / 20)} ms, slowest ${worst} ms`);
