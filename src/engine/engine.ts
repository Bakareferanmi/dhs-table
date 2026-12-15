import { DHS_WEEK, Demand, Input, Placement, Result, Unplaced, UnplacedReason, Week, CapacityReport } from './types';

const STRIDE = 9;
const DAYS = 5;
const sid = (day: number, period: number) => day * STRIDE + (period - 1);

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Unit { idx: number; d: Demand; span: 1 | 2; cap: number; locked: boolean }

const blockedOn = (week: Week, day: number) => (week.blocked ?? []).filter(b => b.day === day).length;
/** Periods a class can really use in a week: every period minus the closed ones (Games). */
export function slotsPerWeek(week: Week) { return week.periodsPerDay.reduce((a, b, d) => a + b - blockedOn(week, d), 0); }

export function capacityReport(input: Input): CapacityReport {
  const week = input.week ?? DHS_WEEK;
  const total = slotsPerWeek(week);
  const cn = new Map<string, number>(), tn = new Map<string, number>();
  for (const d of input.demands) {
    for (const c of d.classIds) cn.set(c, (cn.get(c) ?? 0) + d.periodsPerWeek);
    for (const t of d.teacherIds) tn.set(t, (tn.get(t) ?? 0) + d.periodsPerWeek);
  }
  return {
    slotsPerWeek: total,
    classes: input.classes.map(c => { const n = cn.get(c.id) ?? 0; return { classId: c.id, needed: n, over: Math.max(0, n - total) }; }),
    teachers: input.teachers.map(t => {
      const avail = week.periodsPerDay.reduce((s, p, d) => s + ((t.offDays ?? []).includes(d) ? 0 : Math.min(p - blockedOn(week, d), t.maxPerDay)), 0);
      const n = tn.get(t.id) ?? 0;
      return { teacherId: t.id, needed: n, available: avail, over: Math.max(0, n - avail) };
    }),
  };
}

/** Runs the solver in one go. Blocks until it is done, so on a phone prefer generateAsync. */
export function generate(input: Input): Result {
  const g = solve(input);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

/** Same result as generate, but gives the app a chance to draw between attempts so the screen never freezes. */
export async function generateAsync(input: Input): Promise<Result> {
  const g = solve(input);
  let r = g.next();
  while (!r.done) { await new Promise<void>(res => setTimeout(res, 0)); r = g.next(); }
  return r.value;
}

function* solve(input: Input): Generator<void, Result, void> {
  const t0 = Date.now();
  const week = input.week ?? DHS_WEEK;
  const cap0 = capacityReport(input);
  const impossible = cap0.classes.some(c => c.over > 0) || cap0.teachers.some(t => t.over > 0);
  const maxMs = impossible ? Math.min(input.maxMs ?? 4000, 800) : input.maxMs ?? 4000;   // do not keep searching for the impossible
  const coreEarly = input.preferCoreEarly ?? true;
  const rand = rng(input.seed ?? 1);
  const teacherById = new Map(input.teachers.map(t => [t.id, t]));
  const blockOf = new Map<number, number>();
  week.blocks.forEach((b, i) => b.forEach(p => blockOf.set(p, i)));
  const closed = new Set((week.blocked ?? []).map(b => sid(b.day, b.period)));

  // Teachers who work across both levels are "shared" and are placed first.
  const levelOf = new Map(input.classes.map(c => [c.id, c.level]));
  const tLevels = new Map<string, Set<string>>();
  const tLoad = new Map<string, number>();
  for (const d of input.demands) for (const t of d.teacherIds) {
    const s = tLevels.get(t) ?? new Set(); d.classIds.forEach(c => s.add(levelOf.get(c)!)); tLevels.set(t, s);
    tLoad.set(t, (tLoad.get(t) ?? 0) + d.periodsPerWeek);
  }
  const shared = (d: Demand) => d.teacherIds.some(t => (tLevels.get(t)?.size ?? 0) > 1);

  // Split each demand into sessions: doubles (2 periods) and singles.
  const units: Unit[] = [];
  for (const d of input.demands) {
    const dbl = Math.min(d.doubles ?? 0, Math.floor(d.periodsPerWeek / 2));
    const cap = Math.max(Math.ceil(d.periodsPerWeek / DAYS), dbl ? 2 : 1);
    for (let i = 0; i < dbl; i++) units.push({ idx: units.length, d, span: 2, cap, locked: false });
    for (let i = 0; i < d.periodsPerWeek - 2 * dbl; i++) units.push({ idx: units.length, d, span: 1, cap, locked: false });
  }

  class Board {
    cls = new Map<string, Int32Array>(); tch = new Map<string, Int32Array>(); room = new Map<string, Int32Array>();
    tDay = new Map<string, Int32Array>(); csDay = new Map<string, Int32Array>();
    at = units.map(() => ({ day: -1, period: -1 }));
    arr(m: Map<string, Int32Array>, k: string, n: number, fill = 0) {
      let a = m.get(k); if (!a) { a = new Int32Array(n).fill(fill); m.set(k, a); } return a;
    }
    busy(m: Map<string, Int32Array>, k: string) { return this.arr(m, k, DAYS * STRIDE, -1); }
    placed(u: Unit) { return this.at[u.idx].day >= 0; }
    valid(u: Unit, day: number, p: number) {
      if (p < 1 || p + u.span - 1 > week.periodsPerDay[day]) return false;
      if (u.span === 2 && blockOf.get(p) !== blockOf.get(p + 1)) return false;
      for (let i = 0; i < u.span; i++) if (closed.has(sid(day, p + i))) return false;
      return !u.d.teacherIds.some(t => teacherById.get(t)?.offDays?.includes(day));
    }
    free(u: Unit, day: number, p: number, relax = false) {
      if (!this.valid(u, day, p)) return false;
      for (let i = 0; i < u.span; i++) {
        const s = sid(day, p + i);
        if (u.d.classIds.some(c => this.busy(this.cls, c)[s] !== -1)) return false;
        if (u.d.teacherIds.some(t => this.busy(this.tch, t)[s] !== -1)) return false;
        if (u.d.roomId && this.busy(this.room, u.d.roomId)[s] !== -1) return false;
      }
      for (const t of u.d.teacherIds) if (this.arr(this.tDay, t, DAYS)[day] + u.span > (teacherById.get(t)?.maxPerDay ?? 9)) return false;
      for (const c of u.d.classIds) if (this.arr(this.csDay, c + '|' + u.d.subject, DAYS)[day] + u.span > (relax ? Infinity : u.cap)) return false;
      return true;
    }
    put(u: Unit, day: number, p: number) {
      for (let i = 0; i < u.span; i++) {
        const s = sid(day, p + i);
        u.d.classIds.forEach(c => (this.busy(this.cls, c)[s] = u.idx));
        u.d.teacherIds.forEach(t => (this.busy(this.tch, t)[s] = u.idx));
        if (u.d.roomId) this.busy(this.room, u.d.roomId)[s] = u.idx;
      }
      u.d.teacherIds.forEach(t => (this.arr(this.tDay, t, DAYS)[day] += u.span));
      u.d.classIds.forEach(c => (this.arr(this.csDay, c + '|' + u.d.subject, DAYS)[day] += u.span));
      this.at[u.idx] = { day, period: p };
    }
    take(u: Unit) {
      const { day, period } = this.at[u.idx];
      for (let i = 0; i < u.span; i++) {
        const s = sid(day, period + i);
        u.d.classIds.forEach(c => (this.busy(this.cls, c)[s] = -1));
        u.d.teacherIds.forEach(t => (this.busy(this.tch, t)[s] = -1));
        if (u.d.roomId) this.busy(this.room, u.d.roomId)[s] = -1;
      }
      u.d.teacherIds.forEach(t => (this.arr(this.tDay, t, DAYS)[day] -= u.span));
      u.d.classIds.forEach(c => (this.arr(this.csDay, c + '|' + u.d.subject, DAYS)[day] -= u.span));
      this.at[u.idx] = { day: -1, period: -1 };
    }
    score(u: Unit, day: number, p: number) {
      let s = rand() * 1.5;
      if (coreEarly) s += u.d.core ? (p - 1) * 3 : p <= 3 ? 1 : 0;
      for (const c of u.d.classIds) {
        const used = this.busy(this.cls, c).slice(day * STRIDE, day * STRIDE + week.periodsPerDay[day]).filter(x => x !== -1).length;
        s += (used / (week.periodsPerDay[day] - blockedOn(week, day))) * 6 / u.d.classIds.length;
        const sj = this.arr(this.csDay, c + '|' + u.d.subject, DAYS);
        if ((day > 0 && sj[day - 1]) || (day < 4 && sj[day + 1])) s += 1.5;
      }
      for (const t of u.d.teacherIds) s += (this.arr(this.tDay, t, DAYS)[day] / (teacherById.get(t)?.maxPerDay ?? 6)) * 2;
      return s;
    }
  }

  function greedy(b: Board, u: Unit, relax = false) {
    let best = Infinity, bd = -1, bp = -1;
    for (let d = 0; d < DAYS; d++) for (let p = 1; p <= week.periodsPerDay[d]; p++) {
      if (!b.free(u, d, p, relax)) continue;
      const s = b.score(u, d, p);
      if (s < best) { best = s; bd = d; bp = p; }
    }
    if (bd < 0) return false;
    b.put(u, bd, bp); return true;
  }

  /** Make room for `u` by moving the one session that is in the way. If that session cannot go anywhere else,
   *  move the one blocking it, and so on (a chain up to 3 deep). `moved` holds sessions already shifted in this chain. */
  function eject(b: Board, u: Unit, depth = 0, moved: Set<number> = new Set()): boolean {
    const cands: { day: number; p: number; v: Unit }[] = [];
    for (let d = 0; d < DAYS; d++) for (let p = 1; p <= week.periodsPerDay[d]; p++) {
      if (!b.valid(u, d, p)) continue;
      const hit = new Set<number>();
      for (let i = 0; i < u.span; i++) {
        const s = sid(d, p + i);
        u.d.classIds.forEach(c => { const x = b.busy(b.cls, c)[s]; if (x !== -1) hit.add(x); });
        u.d.teacherIds.forEach(t => { const x = b.busy(b.tch, t)[s]; if (x !== -1) hit.add(x); });
        if (u.d.roomId) { const x = b.busy(b.room, u.d.roomId)[s]; if (x !== -1) hit.add(x); }
      }
      if (hit.size === 1) { const v = units[[...hit][0]]; if (!v.locked && !moved.has(v.idx)) cands.push({ day: d, p, v }); }
    }
    for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
    for (const c of cands.slice(0, depth === 0 ? 16 : 8)) {
      const old = { ...b.at[c.v.idx] };
      b.take(c.v);
      if (!b.free(u, c.day, c.p)) { b.put(c.v, old.day, old.period); continue; }
      b.put(u, c.day, c.p);
      if (greedy(b, c.v)) return true;
      if (depth < 2 && eject(b, c.v, depth + 1, new Set(moved).add(u.idx))) return true;
      b.take(u); b.put(c.v, old.day, old.period);
    }
    return false;
  }

  function attempt(n: number) {
    const b = new Board();
    for (const f of input.fixed ?? []) {
      const u = units.find(x => x.d.id === f.demandId && x.span === f.span && !b.placed(x));
      if (u && b.free(u, f.day, f.period)) { b.put(u, f.day, f.period); u.locked = true; }
    }
    const order = units.filter(u => !b.placed(u)).map(u => ({
      u,
      k: (u.d.classIds.length > 1 || u.d.teacherIds.length > 1 ? 1000 : 0) + (shared(u.d) ? 500 : 0) + (u.span === 2 ? 300 : 0)
        + Math.max(...u.d.teacherIds.map(t => tLoad.get(t) ?? 0)) * 2 + rand() * (20 + n * 8),
    })).sort((a, z) => z.k - a.k);
    let pending: Unit[] = [];
    for (const { u } of order) if (!greedy(b, u)) pending.push(u);
    for (let pass = 0; pass < 40 && pending.length; pass++) {
      const before = pending.length;
      pending = pending.filter(u => !eject(b, u));
      if (pending.length === before && pass > 3) break;
    }
    pending = pending.filter(u => !greedy(b, u, true));   // last resort: the per-day spread of a subject is a preference, so drop it rather than leave a session unplaced
    return { b, pending };
  }

  let best = attempt(0), attempts = 1;
  while (best.pending.length && Date.now() - t0 < maxMs) { yield; const r = attempt(attempts++); if (r.pending.length < best.pending.length) best = r; }

  const placements: Placement[] = units.filter(u => best.b.placed(u)).map(u => ({
    demandId: u.d.id, subject: u.d.subject, classIds: u.d.classIds, teacherIds: u.d.teacherIds, roomId: u.d.roomId,
    day: best.b.at[u.idx].day, period: best.b.at[u.idx].period, span: u.span,
  }));
  const unplaced: Unplaced[] = best.pending.map(u => {
    let reason: UnplacedReason = 'class-full', anyClass = false, anyTeacher = false;
    for (let d = 0; d < DAYS; d++) for (let p = 1; p <= week.periodsPerDay[d]; p++) {
      if (!best.b.valid(u, d, p)) continue;
      const s = sid(d, p);
      if (u.d.classIds.some(c => best.b.busy(best.b.cls, c)[s] !== -1)) continue;
      anyClass = true;
      if (u.d.teacherIds.some(t => best.b.busy(best.b.tch, t)[s] !== -1)) continue;
      anyTeacher = true;
    }
    if (anyClass) reason = anyTeacher ? (u.d.roomId ? 'room-busy' : 'no-fit') : 'teacher-busy';
    return { demandId: u.d.id, subject: u.d.subject, classIds: u.d.classIds, span: u.span, reason };
  });
  return { placements, unplaced, capacity: capacityReport(input), stats: { attempts, ms: Date.now() - t0 } };
}

/** Independent check of a result. Returns a list of problems; empty means clash-free. */
export function validate(input: Input, r: Result): string[] {
  const week = input.week ?? DHS_WEEK, bad: string[] = [], seen = new Map<string, string>();
  const tById = new Map(input.teachers.map(t => [t.id, t])), tDay = new Map<string, number>();
  const closed = new Set((week.blocked ?? []).map(b => `${b.day}.${b.period}`));
  for (const p of r.placements) {
    if (p.period < 1 || p.period + p.span - 1 > week.periodsPerDay[p.day]) bad.push(`${p.demandId}: outside the school day`);
    for (let i = 0; i < p.span; i++) {
      const slot = `${p.day}.${p.period + i}`;
      if (closed.has(slot)) bad.push(`${p.demandId}: placed in a closed period (${slot})`);
      const keys = [...p.classIds.map(c => `class ${c}`), ...p.teacherIds.map(t => `teacher ${t}`), ...(p.roomId ? [`room ${p.roomId}`] : [])];
      for (const k of keys) { const kk = `${k}@${slot}`; if (seen.has(kk)) bad.push(`CLASH ${k} at ${slot}: ${seen.get(kk)} and ${p.demandId}`); seen.set(kk, p.demandId); }
    }
    for (const t of p.teacherIds) {
      if (tById.get(t)?.offDays?.includes(p.day)) bad.push(`${t} placed on an off day`);
      const k = `${t}@${p.day}`; tDay.set(k, (tDay.get(k) ?? 0) + p.span);
      if ((tDay.get(k) ?? 0) > (tById.get(t)?.maxPerDay ?? 9)) bad.push(`${t} over max periods on day ${p.day}`);
    }
  }
  return bad;
}
