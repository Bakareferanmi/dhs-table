// The JSS or SS sheet, laid out like the printed one: a block per day, a row per class, a column per period,
// the three breaks as narrow vertical columns, GAMES on Wednesday, and extra curriculum activities on Friday.
// The class names stay in place while the periods scroll sideways.
import { memo, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Rise } from './motion';
import { COLS, DAY_LONG, ECA_LABEL, colIndex } from '../engine/layout';
import { DHS_WEEK, type Placement, type Result, type SchoolClass } from '../engine/types';
import { C } from '../theme';

const CLASS_W = 92, CELL_W = 86, BREAK_W = 26, ROW_H = 36, DAY_H = 22, HEAD_H = 46;
const colW = (i: number) => (COLS[i].kind === 'break' ? BREAK_W : CELL_W);
const X: number[] = [];
let TOTAL_W = 0;
COLS.forEach((_, i) => { X[i] = TOTAL_W; TOTAL_W += colW(i); });
const widthBetween = (from: number, to: number) => X[to] + colW(to) - X[from];

export interface Picked { placement: Placement; className: string }

/** Runs of neighbouring closed periods on a day, e.g. Wednesday 4TH + 5TH become one GAMES block. */
function closedRuns(day: number) {
  const mine = (DHS_WEEK.blocked ?? []).filter(b => b.day === day).sort((a, b) => a.period - b.period);
  const runs: { from: number; to: number; label: string }[] = [];
  for (const b of mine) {
    const last = runs[runs.length - 1];
    if (last && colIndex(b.period) === last.to + 1) last.to = colIndex(b.period);
    else runs.push({ from: colIndex(b.period), to: colIndex(b.period), label: b.label });
  }
  return runs;
}

function Vertical({ w, h, children }: { w: number; h: number; children: string }) {
  return (
    <View style={{ position: 'absolute', width: h, height: w, left: (w - h) / 2, top: (h - w) / 2, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-90deg' }] }}>
      <Text numberOfLines={1} style={s.vertical}>{children}</Text>
    </View>
  );
}

function SheetImpl({ classes, result, onPick }: { classes: SchoolClass[]; result: Result | null; onPick: (p: Picked) => void }) {
  // Lessons per day. A lesson taught to several classes is one box across their neighbouring rows.
  const byDay = useMemo(() => {
    const m = new Map<number, { p: Placement; r: number; rows: number; names: string }[]>();
    for (const p of result?.placements ?? []) {
      const rows = classes.map((c, r) => (p.classIds.includes(c.id) ? r : -1)).filter(r => r >= 0);
      for (let k = 0; k < rows.length;) {
        let len = 1;
        while (k + len < rows.length && rows[k + len] === rows[k] + len) len++;
        const names = classes.slice(rows[k], rows[k] + len).map(c => c.name).join(', ');
        (m.get(p.day) ?? m.set(p.day, []).get(p.day)!).push({ p, r: rows[k], rows: len, names });
        k += len;
      }
    }
    return m;
  }, [result, classes]);
  const bodyH = classes.length * ROW_H;

  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={{ width: CLASS_W }}>
        <View style={{ height: HEAD_H }} />
        {DAY_LONG.map((day, d) => (
          <Rise key={day} i={d}>
            <View style={s.dayBar}><Text style={s.dayText}>{day}</Text></View>
            {classes.map(c => <View key={c.id} style={s.classCell}><Text numberOfLines={1} style={s.className}>{c.name}</Text></View>)}
          </Rise>
        ))}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ width: TOTAL_W }}>
          <View style={{ height: HEAD_H, flexDirection: 'row' }}>
            {COLS.map((col, i) => col.kind === 'period'
              ? <View key={i} style={{ width: CELL_W, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 6 }}><Text style={s.headLabel}>{col.label}</Text><Text style={s.headTime}>{col.time}</Text></View>
              : <View key={i} style={{ width: BREAK_W }} />)}
          </View>

          {DAY_LONG.map((day, d) => {
            const ECA_FROM = DHS_WEEK.periodsPerDay[d] < 9 ? colIndex(DHS_WEEK.periodsPerDay[d] + 1) : -1;
            return (
              <Rise key={day} i={d}>
                <View style={[s.dayBar, { width: TOTAL_W }]} />
                <View style={{ height: bodyH, width: TOTAL_W }}>
                  {classes.map((c, r) => (
                    <View key={c.id} style={{ position: 'absolute', top: r * ROW_H, left: 0, height: ROW_H, width: TOTAL_W, flexDirection: 'row' }}>
                      {COLS.map((_, i) => <View key={i} style={[s.gridCell, { width: colW(i) }]} />)}
                    </View>
                  ))}

                  {COLS.map((col, i) => col.kind === 'break'
                    ? <View key={'b' + i} style={[s.breakCol, { left: X[i], height: bodyH }]}><Vertical w={BREAK_W} h={bodyH}>{col.label}</Vertical></View>
                    : null)}

                  {closedRuns(d).map(run => (
                    <View key={'x' + run.from} style={[s.closed, { left: X[run.from], width: widthBetween(run.from, run.to), height: bodyH }]}><Text style={s.closedText}>{run.label}</Text></View>
                  ))}

                  {ECA_FROM >= 0 && <View style={[s.closed, { left: X[ECA_FROM], width: TOTAL_W - X[ECA_FROM], height: bodyH, backgroundColor: C.soft }]}><Text style={[s.closedText, { color: C.muted, fontSize: 13 }]}>{ECA_LABEL}</Text></View>}

                  {(byDay.get(d) ?? []).map(({ p, r, rows, names }) => {
                    const compact = p.span === 1 && rows === 1;
                    const textStyle = p.subject.includes(' / ')
                      ? { fontSize: 7.5, lineHeight: 9 }
                      : compact && p.subject.length > 26
                        ? { fontSize: 7.5, lineHeight: 9 }
                        : compact && p.subject.length > 16
                          ? { fontSize: 8.5, lineHeight: 10 }
                          : null;
                    return (
                      <Pressable key={p.demandId + p.period + r} onPress={() => onPick({ placement: p, className: names })}
                        style={[s.lesson, { left: X[colIndex(p.period)] + 1, top: r * ROW_H + 1, width: CELL_W * p.span - 2, height: ROW_H * rows - 2 }]}>
                        <Text numberOfLines={rows * 3} style={[s.lessonText, textStyle]}>{p.subject.replace(/ \/ /g, '\n')}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </Rise>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

export const TimetableSheet = memo(SheetImpl);

const s = StyleSheet.create({
  dayBar: { height: DAY_H, backgroundColor: C.soft, justifyContent: 'center', paddingLeft: 6 },
  dayText: { fontSize: 9, fontWeight: '900', letterSpacing: 1.4, color: C.navy },
  classCell: { height: ROW_H, justifyContent: 'center', paddingLeft: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  className: { fontSize: 10, fontWeight: '700', color: C.ink },
  headLabel: { fontSize: 10, fontWeight: '900', color: C.ink, letterSpacing: 0.6 },
  headTime: { fontSize: 8, color: C.muted, marginTop: 2 },
  gridCell: { height: ROW_H, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  breakCol: { position: 'absolute', top: 0, width: BREAK_W, backgroundColor: C.soft },
  vertical: { fontSize: 9, fontWeight: '900', letterSpacing: 3, color: C.muted },
  closed: { position: 'absolute', top: 0, backgroundColor: C.amber, alignItems: 'center', justifyContent: 'center' },
  closedText: { fontSize: 18, fontWeight: '900', letterSpacing: 5, color: C.amberInk, textAlign: 'center', paddingHorizontal: 8 },
  lesson: { position: 'absolute', backgroundColor: C.tealSoft, borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, paddingVertical: 2, overflow: 'hidden' },
  lessonText: { width: '100%', fontSize: 9.5, lineHeight: 11, fontWeight: '700', color: C.navy, textAlign: 'center' },
});
