// Pure builders for the PDF (HTML) and Excel exports. No native modules here, so this runs anywhere.
import * as XLSX from 'xlsx-js-style';
import { DHS_WEEK, type Input, type Result, type Week } from '../engine/types';

export const SCHOOL_NAME = 'Damiland High School';
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const NAVY = '172D40', TEAL = '159B83', TEAL_LIGHT = 'E8F5F1', GREY = 'F0F2F4', LINE = 'D5DBE0', AMBER = 'FFF3E5';

export type Who = { classId: string } | { teacherId: string };
export interface Cell { title: string; sub: string; span: 1 | 2 }
/** A cell, 'cont' for the second period of a double, or null for a free period. */
export type Slot = Cell | 'cont' | null;
export interface PdfScope { classIds: string[]; includeTeachers: boolean }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'timetable';

/** slots[period - 1][day] for one class or one teacher. */
export function cellsFor(input: Input, result: Result, who: Who): Slot[][] {
  const week = input.week ?? DHS_WEEK;
  const cls = new Map(input.classes.map(c => [c.id, c.name]));
  const tch = new Map(input.teachers.map(t => [t.id, t.name]));
  const g: Slot[][] = Array.from({ length: Math.max(...week.periodsPerDay) }, () => Array<Slot>(5).fill(null));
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
const teachersWithClasses = (input: Input, result: Result) => input.teachers.filter(t => result.placements.some(p => p.teacherIds.includes(t.id)));

// ───────────────────────────── PDF (HTML) ─────────────────────────────

const CSS = `
*{box-sizing:border-box}body{margin:0;font-family:Helvetica,Arial,sans-serif;color:#17212B}
.page{width:842px;height:595px;padding:26px 30px;page-break-after:always;position:relative;overflow:hidden}
.page:last-child{page-break-after:auto}
.head{border-bottom:2px solid #${TEAL};padding-bottom:8px;margin-bottom:10px}
.kicker{font-size:8px;font-weight:700;letter-spacing:1.6px;color:#${TEAL}}
h1{margin:3px 0 0;font-size:21px;letter-spacing:-.3px}
table{width:100%;border-collapse:collapse;table-layout:fixed}
th{background:#${NAVY};color:#fff;font-size:8px;padding:7px 4px;letter-spacing:1px}
th.per,td.per{width:46px}
td{border:1px solid #${LINE};height:38px;text-align:center;vertical-align:middle;padding:2px 4px}
td.per{background:#F6F7F9;color:#73808C;font-size:9px;font-weight:700}
td.fill{background:#${TEAL_LIGHT}}td.off{background:#${GREY}}
.t{font-size:10px;font-weight:700;color:#${NAVY}}.s{font-size:8px;color:#5B6B78;margin-top:2px}
tr.brk td{height:13px;background:#${AMBER};color:#9C641F;font-size:7px;font-weight:700;letter-spacing:3px;padding:0}
.foot{position:absolute;left:30px;right:30px;bottom:14px;font-size:7px;color:#9AA4AD}
`;

function tableHtml(slots: Slot[][], week: Week): string {
  const brk = breaksAfter(week);
  const rows = [`<tr><th class="per">PERIOD</th>${DAYS.map(d => `<th>${d.toUpperCase()}</th>`).join('')}</tr>`];
  for (let p = 1; p <= slots.length; p++) {
    const tds = [`<td class="per">P${p}</td>`];
    for (let d = 0; d < 5; d++) {
      if (p > week.periodsPerDay[d]) { tds.push('<td class="off"></td>'); continue; }
      const s = slots[p - 1][d];
      if (s === 'cont') continue; // covered by the rowspan above
      if (!s) { tds.push('<td></td>'); continue; }
      tds.push(`<td class="fill"${s.span === 2 ? ' rowspan="2"' : ''}><div class="t">${esc(s.title)}</div><div class="s">${esc(s.sub)}${s.span === 2 ? ' · DOUBLE' : ''}</div></td>`);
    }
    rows.push(`<tr>${tds.join('')}</tr>`);
    if (brk.has(p)) rows.push('<tr class="brk"><td colspan="6">BREAK</td></tr>');
  }
  return `<table>${rows.join('')}</table>`;
}

export function buildPdfHtml(input: Input, result: Result, scope: PdfScope): string {
  const week = input.week ?? DHS_WEEK;
  const when = new Date().toISOString().slice(0, 10);
  const pages: { kicker: string; title: string; slots: Slot[][] }[] = [];
  for (const c of input.classes.filter(c => scope.classIds.includes(c.id))) pages.push({ kicker: 'TIMETABLE', title: c.name + ' timetable', slots: cellsFor(input, result, { classId: c.id }) });
  if (scope.includeTeachers) for (const t of teachersWithClasses(input, result)) pages.push({ kicker: 'TEACHER TIMETABLE', title: t.name, slots: cellsFor(input, result, { teacherId: t.id }) });
  const body = pages.map((pg, i) => `<div class="page"><div class="head"><div class="kicker">${SCHOOL_NAME.toUpperCase()} · ${pg.kicker}</div><h1>${esc(pg.title)}</h1></div>${tableHtml(pg.slots, week)}<div class="foot">Generated with DHS Table · ${when} · Page ${i + 1} of ${pages.length}</div></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=842"><style>${CSS}</style></head><body>${body}</body></html>`;
}

// ───────────────────────────── Excel ─────────────────────────────

type Sty = Record<string, any>;
const border = { top: { style: 'thin', color: { rgb: LINE } }, bottom: { style: 'thin', color: { rgb: LINE } }, left: { style: 'thin', color: { rgb: LINE } }, right: { style: 'thin', color: { rgb: LINE } } };
const ST: Record<string, Sty> = {
  title: { font: { bold: true, sz: 14, color: { rgb: NAVY } }, alignment: { vertical: 'center' } },
  head: { font: { bold: true, sz: 10, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: NAVY } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  period: { font: { bold: true, sz: 10, color: { rgb: '73808C' } }, fill: { fgColor: { rgb: 'F6F7F9' } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  fill: { font: { sz: 10, color: { rgb: NAVY } }, fill: { fgColor: { rgb: TEAL_LIGHT } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border },
  empty: { border, alignment: { vertical: 'center' } },
  off: { fill: { fgColor: { rgb: GREY } }, border },
  brk: { font: { bold: true, sz: 8, color: { rgb: '9C641F' } }, fill: { fgColor: { rgb: AMBER } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
  bold: { font: { bold: true } },
};

interface Block { label: string; slots: Slot[][] }

/** One or more stacked timetables on a single sheet. */
function timetableSheet(blocks: Block[], week: Week): XLSX.WorkSheet {
  const rows: string[][] = [], styles: (Sty | undefined)[][] = [], heights: ({ hpt: number } | undefined)[] = [], merges: XLSX.Range[] = [];
  const push = (cells: string[], st: (Sty | undefined)[], hpt?: number) => { rows.push(cells); styles.push(st); heights.push(hpt ? { hpt } : undefined); return rows.length - 1; };
  const brk = breaksAfter(week);
  blocks.forEach((b, bi) => {
    if (bi) push(Array(6).fill(''), Array(6).fill(undefined), 14);
    const tr = push([b.label, '', '', '', '', ''], [ST.title, ...Array(5).fill(ST.title)], 26);
    merges.push({ s: { r: tr, c: 0 }, e: { r: tr, c: 5 } });
    push(['Period', ...DAYS], Array(6).fill(ST.head), 22);
    for (let p = 1; p <= b.slots.length; p++) {
      const cells = ['P' + p], st: (Sty | undefined)[] = [ST.period];
      const r = rows.length;
      for (let d = 0; d < 5; d++) {
        const s = b.slots[p - 1][d];
        if (p > week.periodsPerDay[d]) { cells.push(''); st.push(ST.off); }
        else if (s === 'cont') { cells.push(''); st.push(ST.fill); }
        else if (!s) { cells.push(''); st.push(ST.empty); }
        else {
          cells.push(s.title + '\n' + s.sub + (s.span === 2 ? ' · DOUBLE' : '')); st.push(ST.fill);
          if (s.span === 2) merges.push({ s: { r, c: d + 1 }, e: { r: r + 1, c: d + 1 } });
        }
      }
      push(cells, st, 36);
      if (brk.has(p)) { const br = push(['BREAK', '', '', '', '', ''], Array(6).fill(ST.brk), 13); merges.push({ s: { r: br, c: 0 }, e: { r: br, c: 5 } }); }
    }
  });
  const ws = XLSX.utils.aoa_to_sheet(rows);
  styles.forEach((rowSt, r) => rowSt.forEach((st, c) => {
    if (!st) return;
    const a = XLSX.utils.encode_cell({ r, c });
    ws[a] = ws[a] ?? { t: 's', v: '' };
    ws[a].s = st;
  }));
  ws['!merges'] = merges;
  ws['!rows'] = heights as XLSX.RowInfo[];
  ws['!cols'] = [{ wch: 9 }, ...DAYS.map(() => ({ wch: 26 }))];
  return ws;
}

function summarySheet(input: Input, result: Result): XLSX.WorkSheet {
  const cls = new Map(input.classes.map(c => [c.id, c.name]));
  const rows: (string | number)[][] = [
    ['DHS Table · Timetable export'], [SCHOOL_NAME], ['Generated ' + new Date().toISOString().slice(0, 10)], [],
    ['Timetables', input.classes.map(c => c.name).join(' + ')], ['Teachers', input.teachers.length], ['Subject allocations', input.demands.length],
    ['Sessions placed', result.placements.length], ['Sessions not placed', result.unplaced.length],
  ];
  if (result.unplaced.length) { rows.push([], ['Not placed: subject', 'Class', 'Reason']); for (const u of result.unplaced) rows.push([u.subject, u.classIds.map(c => cls.get(c) ?? c).join(' + '), u.reason]); }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['A1'].s = ST.title;
  for (let r = 4; r <= 8; r++) ws['A' + (r + 1)].s = ST.bold;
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

/** The finished .xlsx file as bytes: Summary, one sheet each for the JSS and SS timetables, and a Teachers sheet. */
export function buildWorkbookBytes(input: Input, result: Result): Uint8Array {
  const week = input.week ?? DHS_WEEK, wb = XLSX.utils.book_new(), used = new Set<string>();
  XLSX.utils.book_append_sheet(wb, summarySheet(input, result), sheetName('Summary', used));
  for (const c of input.classes) XLSX.utils.book_append_sheet(wb, timetableSheet([{ label: c.name, slots: cellsFor(input, result, { classId: c.id }) }], week), sheetName(c.name, used));
  const ts = teachersWithClasses(input, result);
  if (ts.length) XLSX.utils.book_append_sheet(wb, timetableSheet(ts.map(t => ({ label: t.name, slots: cellsFor(input, result, { teacherId: t.id }) })), week), sheetName('Teachers', used));
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array', bookSST: true }));
}
