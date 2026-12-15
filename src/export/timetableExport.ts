// Pure builders for the PDF (HTML) and Excel exports. No native modules here, so this runs anywhere.
//
// The JSS and SS sheets follow the printed layout (see engine/layout.ts): a block per day, a row per class,
// a column per period, the three breaks as vertical columns, GAMES on Wednesday and extra curriculum
// activities on Friday. Teachers get a plain days-by-periods page each.
import * as XLSX from 'xlsx-js-style';
import { COLS, DAY_LONG, ECA_LABEL, LEVEL_TITLE, colIndex, fitLabel } from '../engine/layout';
import { DHS_WEEK, type Input, type Level, type Result, type SchoolClass, type Week } from '../engine/types';

export const SCHOOL_NAME = 'Damiland High School';
const NAVY = '172D40', TEAL = '159B83', TEAL_LIGHT = 'E8F5F1', GREY = 'F0F2F4', LINE = 'D5DBE0', AMBER = 'FFF1DC', AMBER_INK = 'B7791F';

export interface PdfScope { levels: Level[]; includeTeachers: boolean }
const LEVEL_NAME: Record<Level, string> = { junior: 'JSS', senior: 'SS' };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'timetable';
const classesOfLevel = (input: Input, level: Level) => input.classes.filter(c => c.level === level);
const teachersWithClasses = (input: Input, result: Result) => input.teachers.filter(t => result.placements.some(p => p.teacherIds.includes(t.id)));

// ───────────────────────────── the sheet layout, as data ─────────────────────────────

/** What goes in one cell of a level sheet. The first row of a merged area holds the content, the rest are 'skip'. */
export type Spec =
  | { k: 'skip' }
  | { k: 'empty' }
  | { k: 'lesson'; text: string; cols: number; rows: number }
  | { k: 'break'; text: string; rows: number }
  | { k: 'closed'; text: string; rows: number; cols: number; eca: boolean };

export interface DayBlock { day: string; classes: SchoolClass[]; cells: Spec[][] }   // cells[row][column index in COLS]

export function levelBlocks(input: Input, result: Result, level: Level): DayBlock[] {
  const week = input.week ?? DHS_WEEK, classes = classesOfLevel(input, level), n = classes.length;
  return DAY_LONG.map((day, d) => {
    const cells: Spec[][] = classes.map(() => COLS.map((): Spec => ({ k: 'empty' })));
    if (!n) return { day, classes, cells };
    const cover = (r: number, c: number, rows: number, cols: number, spec: Spec) => {
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) cells[r + i][c + j] = i === 0 && j === 0 ? spec : { k: 'skip' };
    };
    COLS.forEach((col, i) => { if (col.kind === 'break') cover(0, i, n, 1, { k: 'break', text: col.label, rows: n }); });

    const runs: { from: number; to: number; label: string }[] = [];
    for (const b of [...(week.blocked ?? [])].filter(x => x.day === d).sort((a, z) => a.period - z.period)) {
      const last = runs[runs.length - 1], i = colIndex(b.period);
      if (last && i === last.to + 1) last.to = i; else runs.push({ from: i, to: i, label: b.label });
    }
    for (const r of runs) cover(0, r.from, n, r.to - r.from + 1, { k: 'closed', text: r.label, rows: n, cols: r.to - r.from + 1, eca: false });

    if (week.periodsPerDay[d] < 9) {
      const from = colIndex(week.periodsPerDay[d] + 1);
      cover(0, from, n, COLS.length - from, { k: 'closed', text: ECA_LABEL, rows: n, cols: COLS.length - from, eca: true });
    }
    // A lesson shared by several classes (taught together) is one cell across their neighbouring rows.
    for (const p of result.placements) {
      if (p.day !== d) continue;
      const rows = classes.map((c, r) => (p.classIds.includes(c.id) ? r : -1)).filter(r => r >= 0);
      const i = colIndex(p.period);
      for (let k = 0; k < rows.length;) {
        let len = 1;
        while (k + len < rows.length && rows[k + len] === rows[k] + len) len++;
        cover(rows[k], i, len, p.span, { k: 'lesson', text: p.subject, cols: p.span, rows: len });
        k += len;
      }
    }
    return { day, classes, cells };
  });
}

// ───────────────────────────── teacher pages ─────────────────────────────

export type Who = { classId: string } | { teacherId: string };
export interface Cell { title: string; sub: string; span: 1 | 2; closed?: boolean }
/** A cell, 'cont' for the second period of a double, or null for a free period. */
export type Slot = Cell | 'cont' | null;

/** slots[period - 1][day] for one class or one teacher. Closed periods (Games) are filled in. */
export function cellsFor(input: Input, result: Result, who: Who): Slot[][] {
  const week = input.week ?? DHS_WEEK;
  const cls = new Map(input.classes.map(c => [c.id, c.name]));
  const tch = new Map(input.teachers.map(t => [t.id, t.name]));
  const g: Slot[][] = Array.from({ length: Math.max(...week.periodsPerDay) }, () => Array<Slot>(5).fill(null));
  for (const b of week.blocked ?? []) if (g[b.period - 1]) g[b.period - 1][b.day] = { title: b.label, sub: '', span: 1, closed: true };
  for (const p of result.placements) {
    const mine = 'classId' in who ? p.classIds.includes(who.classId) : p.teacherIds.includes(who.teacherId);
    if (!mine || !g[p.period - 1]) continue;
    const sub = 'classId' in who ? p.teacherIds.map(t => tch.get(t) ?? t).join(' / ') : p.classIds.map(c => cls.get(c) ?? c).join(' + ');
    g[p.period - 1][p.day] = { title: p.subject, sub: sub + (p.roomId ? ' · ' + p.roomId : ''), span: p.span };
    if (p.span === 2 && g[p.period]) g[p.period][p.day] = 'cont';
  }
  return g;
}

/** Periods that a break follows: the last period of every block except the final one. */
const breaksAfter = (week: Week) => new Set(week.blocks.slice(0, -1).map(b => b[b.length - 1]));

// ───────────────────────────── PDF (HTML) ─────────────────────────────

const CSS = `
*{box-sizing:border-box}body{margin:0;font-family:Helvetica,Arial,sans-serif;color:#17212B}
.page{width:842px;height:595px;padding:20px 22px;page-break-after:always;position:relative;overflow:hidden}
.page:last-child{page-break-after:auto}
.foot{position:absolute;left:22px;right:22px;bottom:8px;font-size:6.5px;color:#9AA4AD}
table{width:100%;border-collapse:collapse;table-layout:fixed}
/* level sheets */
.sheet th{background:#${NAVY};color:#fff;font-size:5.5px;padding:2px 1px;letter-spacing:.4px;font-weight:700;line-height:1.25}
.sheet th.title{font-size:9px;letter-spacing:1.5px;padding:4px}
.sheet th .tm{font-weight:400;opacity:.85}
.sheet td{border:.5px solid #${LINE};text-align:center;vertical-align:middle;padding:0 1px;overflow:hidden;white-space:nowrap;text-transform:uppercase;font-weight:700;color:#${NAVY}}
.sheet td.day{font-size:6.5px;letter-spacing:.4px;background:#F6F7F9;text-transform:none}
.sheet td.cls{text-align:left;padding-left:3px;color:#17212B;text-transform:none}
.sheet td.l{background:#${TEAL_LIGHT};white-space:normal;word-break:break-word;overflow-wrap:anywhere;line-height:1.1;padding:1px 2px}
.sheet td.brk{background:#${GREY};padding:0}
.sheet td.brk .v{writing-mode:vertical-rl;transform:rotate(180deg);font-size:5.5px;letter-spacing:2.5px;color:#73808C;margin:auto;white-space:nowrap}
.sheet td.gm{background:#${AMBER};color:#${AMBER_INK};font-size:15px;letter-spacing:5px;font-weight:900}
.sheet td.eca{background:#F1F3F5;color:#73808C;font-size:11px;letter-spacing:3px;font-weight:900;white-space:normal}
.sheet tr.first td{border-top:1.2px solid #${NAVY}}
/* teacher pages */
.head{border-bottom:2px solid #${TEAL};padding-bottom:8px;margin-bottom:10px}
.kicker{font-size:8px;font-weight:700;letter-spacing:1.6px;color:#${TEAL}}
h1{margin:3px 0 0;font-size:21px;letter-spacing:-.3px}
.tt th{background:#${NAVY};color:#fff;font-size:8px;padding:7px 4px;letter-spacing:1px}
.tt th.per,.tt td.per{width:46px}
.tt td{border:1px solid #${LINE};height:38px;text-align:center;vertical-align:middle;padding:2px 4px}
.tt td.per{background:#F6F7F9;color:#73808C;font-size:9px;font-weight:700}
.tt td.fill{background:#${TEAL_LIGHT}}.tt td.off{background:#${GREY}}.tt td.closed{background:#${AMBER};color:#${AMBER_INK};font-weight:900;letter-spacing:3px;font-size:10px}
.t{font-size:10px;font-weight:700;color:#${NAVY}}.s{font-size:8px;color:#5B6B78;margin-top:2px}
.tt tr.brk td{height:13px;background:#FFF3E5;color:#9C641F;font-size:7px;font-weight:700;letter-spacing:3px;padding:0}
`;

function levelPage(input: Input, result: Result, level: Level, foot: string): string {
  const blocks = levelBlocks(input, result, level), n = classesOfLevel(input, level).length;
  const rowH = Math.max(8, Math.min(22, Math.floor(470 / Math.max(1, n * 5))));
  const fs = Math.max(5.5, Math.min(8, rowH - 3.5));
  const cols = `<colgroup><col style="width:56px"><col style="width:62px">${COLS.map(c => `<col${c.kind === 'break' ? ' style="width:15px"' : ''}>`).join('')}</colgroup>`;
  const head = `<tr><th class="title" colspan="${COLS.length + 2}">${esc(LEVEL_TITLE[level])}</th></tr>`
    + `<tr><th>DAYS</th><th>CLASS</th>${COLS.map(c => (c.kind === 'period' ? `<th>${c.label}<br><span class="tm">${c.time}</span></th>` : '<th></th>')).join('')}</tr>`;
  const rows = blocks.flatMap(b => b.classes.map((c, r) => {
    const tds: string[] = [];
    if (r === 0) tds.push(`<td class="day" rowspan="${n}">${b.day}</td>`);
    tds.push(`<td class="cls">${esc(c.name)}</td>`);
    for (const sp of b.cells[r]) {
      if (sp.k === 'skip') continue;
      if (sp.k === 'empty') tds.push('<td></td>');
      else if (sp.k === 'lesson') {
        const label = fitLabel(sp.text, sp.cols * 15);
        const small = label.length > sp.cols * 15 && sp.rows === 1 ? ` style="font-size:${Math.max(4.5, fs - 1.5)}px"` : '';
        tds.push(`<td class="l"${sp.cols === 2 ? ' colspan="2"' : ''}${sp.rows > 1 ? ` rowspan="${sp.rows}"` : ''}${small}>${esc(label)}</td>`);
      }
      else if (sp.k === 'break') tds.push(`<td class="brk" rowspan="${sp.rows}"><div class="v">${sp.text}</div></td>`);
      else tds.push(`<td class="${sp.eca ? 'eca' : 'gm'}" rowspan="${sp.rows}"${sp.cols > 1 ? ` colspan="${sp.cols}"` : ''}>${esc(sp.text)}</td>`);
    }
    return `<tr${r === 0 ? ' class="first"' : ''} style="height:${rowH}px;font-size:${fs}px">${tds.join('')}</tr>`;
  }));
  return `<div class="page"><table class="sheet">${cols}${head}${rows.join('')}</table><div class="foot">${foot}</div></div>`;
}

function teacherTable(slots: Slot[][], week: Week): string {
  const brk = breaksAfter(week);
  const rows = [`<tr><th class="per">PERIOD</th>${DAY_LONG.map(d => `<th>${d}</th>`).join('')}</tr>`];
  for (let p = 1; p <= slots.length; p++) {
    const tds = [`<td class="per">P${p}</td>`];
    for (let d = 0; d < 5; d++) {
      if (p > week.periodsPerDay[d]) { tds.push('<td class="off"></td>'); continue; }
      const s = slots[p - 1][d];
      if (s === 'cont') continue; // covered by the rowspan above
      if (!s) { tds.push('<td></td>'); continue; }
      if (s.closed) { tds.push(`<td class="closed">${esc(s.title)}</td>`); continue; }
      tds.push(`<td class="fill"${s.span === 2 ? ' rowspan="2"' : ''}><div class="t">${esc(s.title)}</div><div class="s">${esc(s.sub)}${s.span === 2 ? ' · DOUBLE' : ''}</div></td>`);
    }
    rows.push(`<tr>${tds.join('')}</tr>`);
    if (brk.has(p)) rows.push('<tr class="brk"><td colspan="6">BREAK</td></tr>');
  }
  return `<table class="tt">${rows.join('')}</table>`;
}

export function buildPdfHtml(input: Input, result: Result, scope: PdfScope): string {
  const week = input.week ?? DHS_WEEK, when = new Date().toISOString().slice(0, 10);
  const levels = (['junior', 'senior'] as Level[]).filter(l => scope.levels.includes(l) && classesOfLevel(input, l).length);
  const teachers = scope.includeTeachers ? teachersWithClasses(input, result) : [];
  const total = levels.length + teachers.length;
  const foot = (i: number) => `${SCHOOL_NAME} · DHS Table · ${when} · ${i + 1} of ${total}`;
  const pages = [
    ...levels.map((l, i) => levelPage(input, result, l, foot(i))),
    ...teachers.map((t, i) => `<div class="page"><div class="head"><div class="kicker">${SCHOOL_NAME.toUpperCase()} · TEACHER TIMETABLE</div><h1>${esc(t.name)}</h1></div>${teacherTable(cellsFor(input, result, { teacherId: t.id }), week)}<div class="foot">${foot(levels.length + i)}</div></div>`),
  ];
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=842"><style>${CSS}</style></head><body>${pages.join('')}</body></html>`;
}

// ───────────────────────────── Excel ─────────────────────────────

type Sty = Record<string, any>;
const border = { top: { style: 'thin', color: { rgb: LINE } }, bottom: { style: 'thin', color: { rgb: LINE } }, left: { style: 'thin', color: { rgb: LINE } }, right: { style: 'thin', color: { rgb: LINE } } };
const ST: Record<string, Sty> = {
  title: { font: { bold: true, sz: 14, color: { rgb: NAVY } }, alignment: { horizontal: 'center', vertical: 'center' } },
  titleLeft: { font: { bold: true, sz: 14, color: { rgb: NAVY } }, alignment: { vertical: 'center' } },
  head: { font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: NAVY } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border },
  time: { font: { sz: 8, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: NAVY } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  day: { font: { bold: true, sz: 10, color: { rgb: NAVY } }, fill: { fgColor: { rgb: 'F6F7F9' } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  cls: { font: { bold: true, sz: 10 }, alignment: { vertical: 'center' }, border },
  lesson: { font: { bold: true, sz: 10, color: { rgb: NAVY } }, fill: { fgColor: { rgb: TEAL_LIGHT } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border },
  brk: { font: { bold: true, sz: 9, color: { rgb: '73808C' } }, fill: { fgColor: { rgb: GREY } }, alignment: { horizontal: 'center', vertical: 'center', textRotation: 90 }, border },
  games: { font: { bold: true, sz: 20, color: { rgb: AMBER_INK } }, fill: { fgColor: { rgb: AMBER } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  eca: { font: { bold: true, sz: 14, color: { rgb: '73808C' } }, fill: { fgColor: { rgb: 'F1F3F5' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border },
  empty: { border, alignment: { vertical: 'center' } },
  period: { font: { bold: true, sz: 10, color: { rgb: '73808C' } }, fill: { fgColor: { rgb: 'F6F7F9' } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  fill: { font: { sz: 10, color: { rgb: NAVY } }, fill: { fgColor: { rgb: TEAL_LIGHT } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border },
  off: { fill: { fgColor: { rgb: GREY } }, border },
  tbrk: { font: { bold: true, sz: 8, color: { rgb: '9C641F' } }, fill: { fgColor: { rgb: 'FFF3E5' } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  bold: { font: { bold: true } },
};

/** Turns rows of values and styles, plus merged areas, into a worksheet. */
function sheetFrom(rows: string[][], styles: (Sty | undefined)[][], merges: XLSX.Range[], heights: (number | undefined)[], widths: number[]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  styles.forEach((rowSt, r) => rowSt.forEach((st, c) => {
    if (!st) return;
    const a = XLSX.utils.encode_cell({ r, c });
    ws[a] = ws[a] ?? { t: 's', v: '' };
    ws[a].s = st;
  }));
  ws['!merges'] = merges;
  ws['!rows'] = heights.map(h => (h ? { hpt: h } : {})) as XLSX.RowInfo[];
  ws['!cols'] = widths.map(wch => ({ wch }));
  return ws;
}

/** One level on one sheet, laid out like the printed sheet. */
function levelSheet(input: Input, result: Result, level: Level): XLSX.WorkSheet {
  const W = COLS.length + 2, rows: string[][] = [], styles: (Sty | undefined)[][] = [], merges: XLSX.Range[] = [], heights: (number | undefined)[] = [];
  const push = (cells: string[], st: (Sty | undefined)[], h?: number) => { rows.push(cells); styles.push(st); heights.push(h); return rows.length - 1; };
  const t = push([LEVEL_TITLE[level], ...Array(W - 1).fill('')], Array(W).fill(ST.title), 28);
  merges.push({ s: { r: t, c: 0 }, e: { r: t, c: W - 1 } });
  push(['PERIOD', 'CLASS', ...COLS.map(c => (c.kind === 'period' ? c.label : ''))], Array(W).fill(ST.head), 20);
  push(['DAYS', '', ...COLS.map(c => c.time)], Array(W).fill(ST.time), 16);
  for (const b of levelBlocks(input, result, level)) {
    const n = b.classes.length;
    if (!n) continue;
    const r0 = rows.length;
    b.classes.forEach((c, r) => {
      const cells: string[] = [r === 0 ? b.day : '', c.name], st: (Sty | undefined)[] = [ST.day, ST.cls];
      b.cells[r].forEach((sp, i) => {
        if (sp.k === 'skip') { cells.push(''); st.push(i && COLS[i].kind === 'break' ? ST.brk : ST.empty); return; }
        if (sp.k === 'empty') { cells.push(''); st.push(ST.empty); return; }
        if (sp.k === 'lesson') { cells.push(fitLabel(sp.text, sp.cols * 22)); st.push(ST.lesson); if (sp.cols === 2 || sp.rows > 1) merges.push({ s: { r: r0 + r, c: i + 2 }, e: { r: r0 + r + sp.rows - 1, c: i + 1 + sp.cols } }); return; }
        if (sp.k === 'break') { cells.push(sp.text); st.push(ST.brk); merges.push({ s: { r: r0, c: i + 2 }, e: { r: r0 + sp.rows - 1, c: i + 2 } }); return; }
        cells.push(sp.text); st.push(sp.eca ? ST.eca : ST.games);
        merges.push({ s: { r: r0, c: i + 2 }, e: { r: r0 + sp.rows - 1, c: i + sp.cols + 1 } });
      });
      push(cells, st, 26);
    });
    merges.push({ s: { r: r0, c: 0 }, e: { r: r0 + n - 1, c: 0 } });
    // Merged areas keep the look of their top-left cell, so give the covered cells the same style.
    for (let r = 0; r < n; r++) b.cells[r].forEach((sp, i) => {
      if (sp.k !== 'skip') return;
      const above = (() => { for (let rr = r; rr >= 0; rr--) for (let ii = i; ii >= 0; ii--) { const x = b.cells[rr][ii]; if (x.k === 'closed' || x.k === 'break') return x; if (x.k === 'lesson') return x; } return null; })();
      if (above?.k === 'closed') styles[r0 + r][i + 2] = above.eca ? ST.eca : ST.games;
      else if (above?.k === 'break' && COLS[i].kind === 'break') styles[r0 + r][i + 2] = ST.brk;
      else if (above?.k === 'lesson') styles[r0 + r][i + 2] = ST.lesson;
    });
  }
  return sheetFrom(rows, styles, merges, heights, [12, 16, ...COLS.map(c => (c.kind === 'break' ? 5 : 15))]);
}

interface TBlock { label: string; slots: Slot[][] }

/** One or more stacked teacher timetables on a single sheet. */
function teachersSheet(blocks: TBlock[], week: Week): XLSX.WorkSheet {
  const rows: string[][] = [], styles: (Sty | undefined)[][] = [], heights: (number | undefined)[] = [], merges: XLSX.Range[] = [];
  const push = (cells: string[], st: (Sty | undefined)[], h?: number) => { rows.push(cells); styles.push(st); heights.push(h); return rows.length - 1; };
  const brk = breaksAfter(week);
  blocks.forEach((b, bi) => {
    if (bi) push(Array(6).fill(''), Array(6).fill(undefined), 14);
    const tr = push([b.label, '', '', '', '', ''], Array(6).fill(ST.titleLeft), 26);
    merges.push({ s: { r: tr, c: 0 }, e: { r: tr, c: 5 } });
    push(['Period', ...DAY_LONG.map(d => d[0] + d.slice(1).toLowerCase())], Array(6).fill(ST.head), 22);
    for (let p = 1; p <= b.slots.length; p++) {
      const cells = ['P' + p], st: (Sty | undefined)[] = [ST.period], r = rows.length;
      for (let d = 0; d < 5; d++) {
        const s = b.slots[p - 1][d];
        if (p > week.periodsPerDay[d]) { cells.push(''); st.push(ST.off); }
        else if (s === 'cont') { cells.push(''); st.push(ST.fill); }
        else if (!s) { cells.push(''); st.push(ST.empty); }
        else if (s.closed) { cells.push(s.title); st.push({ ...ST.games, font: { bold: true, sz: 10, color: { rgb: AMBER_INK } } }); }
        else {
          cells.push(s.title + '\n' + s.sub + (s.span === 2 ? ' · DOUBLE' : '')); st.push(ST.fill);
          if (s.span === 2) merges.push({ s: { r, c: d + 1 }, e: { r: r + 1, c: d + 1 } });
        }
      }
      push(cells, st, 36);
      if (brk.has(p)) { const br = push(['BREAK', '', '', '', '', ''], Array(6).fill(ST.tbrk), 13); merges.push({ s: { r: br, c: 0 }, e: { r: br, c: 5 } }); }
    }
  });
  return sheetFrom(rows, styles, merges, heights, [9, ...DAY_LONG.map(() => 26)]);
}

function summarySheet(input: Input, result: Result): XLSX.WorkSheet {
  const cls = new Map(input.classes.map(c => [c.id, c.name]));
  const rows: (string | number)[][] = [
    ['DHS Table · Timetable export'], [SCHOOL_NAME], ['Generated ' + new Date().toISOString().slice(0, 10)], [],
    ['Classes', input.classes.length], ['Teachers', input.teachers.length],
    ['Lessons placed', result.placements.length], ['Lessons not placed', result.unplaced.length],
  ];
  if (result.unplaced.length) { rows.push([], ['Not placed: subject', 'Class', 'Reason']); for (const u of result.unplaced) rows.push([u.subject, u.classIds.map(c => cls.get(c) ?? c).join(' + '), u.reason]); }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['A1'].s = ST.titleLeft;
  for (let r = 5; r <= 8; r++) ws['A' + r].s = ST.bold;
  ws['!cols'] = [{ wch: 30 }, { wch: 28 }, { wch: 16 }];
  return ws;
}

/** Excel limits sheet names to 31 characters, no \ / ? * [ ] :, and unique ignoring case. */
function sheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[\\/?*[\]:]/g, '-').trim().slice(0, 31) || 'Sheet';
  let name = base, n = 2;
  while (used.has(name.toLowerCase())) { const suffix = ` (${n++})`; name = base.slice(0, 31 - suffix.length) + suffix; }
  used.add(name.toLowerCase());
  return name;
}

/** The finished .xlsx file as bytes: Summary, a JSS sheet and an SS sheet in the printed layout, and a Teachers sheet. */
export function buildWorkbookBytes(input: Input, result: Result): Uint8Array {
  const week = input.week ?? DHS_WEEK, wb = XLSX.utils.book_new(), used = new Set<string>();
  XLSX.utils.book_append_sheet(wb, summarySheet(input, result), sheetName('Summary', used));
  for (const level of ['junior', 'senior'] as Level[]) if (classesOfLevel(input, level).length) XLSX.utils.book_append_sheet(wb, levelSheet(input, result, level), sheetName(LEVEL_NAME[level], used));
  const ts = teachersWithClasses(input, result);
  if (ts.length) XLSX.utils.book_append_sheet(wb, teachersSheet(ts.map(t => ({ label: t.name, slots: cellsFor(input, result, { teacherId: t.id }) })), week), sheetName('Teachers', used));
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array', bookSST: true }));
}
