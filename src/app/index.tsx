import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, ScrollView, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSQLiteContext } from 'expo-sqlite';
import { router } from 'expo-router';
import { capacityReport, generateAsync, validate } from '../engine/engine';
import { COLS, DAY_SHORT, colIndex } from '../engine/layout';
import type { Level } from '../engine/types';
import { Logo } from '../components/Logo';
import { Dots, GeneratingOverlay, Pop, Pressy, Rise, Sheet, Tabs } from '../components/motion';
import { TimetableSheet, type Picked } from '../components/TimetableSheet';
import { exportExcel, exportPdf } from '../export/shareExport';
import type { PdfScope } from '../export/timetableExport';
import { sampleData } from '../data/sample';
import {
  REASON_TEXT, WEEK_SLOTS, classesLabel, classesOf, className, classLoad, emptyData, loadAppData, removeAllocation, removeTeacher,
  saveAllocation, saveClasses, saveTeacher, teacherLoad, toInput, type AppData, type ClassDraft,
} from '../data/model';
import { C } from '../theme';

const TABS = ['Teachers', 'Subjects', 'JSS', 'SS'] as const;
type Tab = (typeof TABS)[number];
const LEVEL_OF: Record<'JSS' | 'SS', Level> = { JSS: 'junior', SS: 'senior' };
const FILTERS = ['All', 'JSS', 'SS'] as const;
type Filter = (typeof FILTERS)[number];
type Form = { kind: 'teacher'; id?: string } | { kind: 'subject'; id?: string } | { kind: 'classes'; level: Level };
type Draft = ClassDraft & { key: string };

export default function Home() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [data, setData] = useState<AppData>(emptyData);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('Teachers');
  const [filter, setFilter] = useState<Filter>('All');
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState(0);
  const [exporting, setExporting] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);

  // Forms. `form` stays set while a sheet slides away; `open` says whether it is showing.
  const [form, setForm] = useState<Form | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [maxDay, setMaxDay] = useState(6);
  const [offDays, setOffDays] = useState<number[]>([]);
  const [teacherId, setTeacherId] = useState('');
  const [periods, setPeriods] = useState(3);
  const [doubles, setDoubles] = useState(0);
  const [room, setRoom] = useState('');
  const [core, setCore] = useState(false);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [together, setTogether] = useState(false);
  const [partnerId, setPartnerId] = useState<string | undefined>(undefined);
  const [more, setMore] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);

  useEffect(() => {
    let alive = true;
    db.getFirstAsync<{ payload: string }>('SELECT payload FROM app_state WHERE id = 1')
      .then(async row => {
        if (!alive || !row?.payload) return;
        const { data: saved, migrated } = loadAppData(JSON.parse(row.payload));
        setData(saved);
        if (migrated) {
          await db.runAsync('UPDATE app_state SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1', JSON.stringify(saved));
          Alert.alert('Updated', 'Your saved setup was converted to the new format. Check Subjects, then Generate.');
        }
      })
      .catch(() => Alert.alert('Storage issue', 'Your timetable data could not be loaded.'))
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [db]);

  useEffect(() => {
    if (!picked) return;
    const t = setTimeout(() => setPicked(null), 4000);
    return () => clearTimeout(t);
  }, [picked]);

  const persist = async (next: AppData) => {
    setData(next);
    try { await db.runAsync('UPDATE app_state SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1', JSON.stringify(next)); }
    catch { Alert.alert('Save failed', 'Your changes could not be saved on this device.'); }
  };

  const result = data.result;
  const input = useMemo(() => toInput(data), [data]);
  const capacity = useMemo(() => capacityReport(input), [input]);
  const problems = useMemo(() => (result ? validate(input, result) : []), [input, result]);
  const teacherName = (id: string) => data.teachers.find(t => t.id === id)?.name ?? '';
  const overClasses = capacity.classes.filter(c => c.over > 0);
  const canGenerate = data.teachers.length > 0 && data.allocations.length > 0;
  const levelTab = tab === 'JSS' || tab === 'SS' ? LEVEL_OF[tab] : null;

  // ───────── opening forms ─────────
  const show = (f: Form) => { setForm(f); setOpen(true); };
  const close = () => setOpen(false);
  const openTeacher = (id?: string) => {
    const t = data.teachers.find(x => x.id === id);
    setName(t?.name ?? ''); setMaxDay(t?.maxPerDay ?? 6); setOffDays(t?.offDays ?? []);
    show({ kind: 'teacher', id });
  };
  const openSubject = (opts: { id?: string; teacherId?: string } = {}) => {
    if (!data.teachers.length) { Alert.alert('Add a teacher first'); setTab('Teachers'); return; }
    const a = data.allocations.find(x => x.id === opts.id);
    const lvl: Level = tab === 'SS' || filter === 'SS' ? 'senior' : 'junior';
    setName(a?.subject ?? ''); setTeacherId(a?.teacherId ?? opts.teacherId ?? '');
    setPeriods(a?.periods ?? 3); setDoubles(a?.doubles ?? 0); setRoom(a?.room ?? ''); setCore(a?.core ?? false);
    setClassIds(a?.classIds ?? classesOf(data, lvl).map(c => c.id));
    setTogether(!!a?.together);
    setPartnerId(a?.group ? data.allocations.find(x => x.id !== a.id && x.group === a.group)?.id : undefined);
    setMore(!!(a && (a.doubles || a.room || a.core || a.together || a.group)));
    show({ kind: 'subject', id: opts.id });
  };
  const openClasses = (level: Level) => {
    setDrafts(classesOf(data, level).map(c => ({ id: c.id, name: c.name, key: c.id })));
    show({ kind: 'classes', level });
  };

  const applyClasses = async (level: Level) => {
    const res = saveClasses(data, level, drafts);
    if ('error' in res) { Alert.alert('Check this', res.error); return; }
    await persist(res.data); close();
  };
  const saveForm = async () => {
    if (!form) return;
    if (form.kind === 'classes') {
      const keep = new Set(drafts.map(d => d.id));
      const dropped = classesOf(data, form.level).filter(c => !keep.has(c.id));
      if (dropped.length) {
        Alert.alert(`Remove ${dropped.length === 1 ? dropped[0].name : dropped.length + ' classes'}?`, 'They are taken out of their subjects.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => applyClasses(form.level) },
        ]);
      } else await applyClasses(form.level);
      return;
    }
    const res = form.kind === 'teacher'
      ? saveTeacher(data, { id: form.id, name, maxPerDay: maxDay, offDays })
      : saveAllocation(data, { id: form.id, subject: name, teacherId, periods, doubles, room, core, classIds, together, partnerId });
    if ('error' in res) { Alert.alert('Check this', res.error); return; }
    await persist(res.data); close();
  };

  const confirmRemoveTeacher = (id: string) => {
    const n = data.allocations.filter(a => a.teacherId === id).length;
    Alert.alert(`Remove ${teacherName(id)}?`, n ? `Their ${n} subject${n > 1 ? 's' : ''} will be removed too.` : undefined, [
      { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => { close(); persist(removeTeacher(data, id)); } },
    ]);
  };
  const confirmRemoveSubject = (id: string) => {
    const a = data.allocations.find(x => x.id === id);
    Alert.alert(`Remove ${a?.subject ?? 'subject'}?`, undefined, [
      { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => { close(); persist(removeAllocation(data, id)); } },
    ]);
  };
  const loadSample = () => {
    const go = () => { persist(sampleData()); };
    if (!data.teachers.length && !data.allocations.length) go();
    else Alert.alert('Replace your setup with the sample?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Replace', style: 'destructive', onPress: go }]);
  };

  // ───────── generate and export ─────────
  const runGenerator = () => {
    if (!canGenerate || busy) return;
    setBusy(true);
    const started = Date.now();
    requestAnimationFrame(() => {
      setTimeout(async () => {   // let the native-driven overlay mount and spin before the JS solver starts
        try {
          const nextResult = await generateAsync(toInput(data, Date.now() % 100000));
          const wait = Math.max(0, 450 - (Date.now() - started));
          if (wait) await new Promise<void>(res => setTimeout(res, wait));
          await persist({ ...data, result: nextResult });
          setGen(g => g + 1);
          if (!levelTab) setTab('JSS');
        } catch { Alert.alert('Could not generate', 'Check your subjects and try again.'); }
        finally { setBusy(false); }
      }, 80);
    });
  };
  const runExport = async (kind: 'pdf' | 'xlsx', scope?: PdfScope) => {
    if (!result) return;
    setExporting(kind);
    try {
      const base = 'DHS-Timetable-' + new Date().toISOString().slice(0, 10);
      const out = kind === 'xlsx'
        ? await exportExcel(input, result, base)
        : scope
          ? await exportPdf(input, result, scope, scope.levels.length === 1 && !scope.includeTeachers ? base + '-' + (scope.levels[0] === 'junior' ? 'JSS' : 'SS') : base)
          : null;
      if (out?.saved) Alert.alert('Saved', `${out.fileName} saved${out.folder ? ` to ${out.folder}` : ' to your phone'}.`);
    } catch (e) { Alert.alert('Export failed', e instanceof Error ? e.message : 'The file could not be saved.'); }
    finally { setExporting(''); }
  };
  const askPdf = () => Alert.alert('Export PDF', undefined, [
    { text: `${tab} only`, onPress: () => runExport('pdf', { levels: [levelTab!], includeTeachers: false }) },
    { text: 'JSS, SS and teachers', onPress: () => runExport('pdf', { levels: ['junior', 'senior'], includeTeachers: true }) },
    { text: 'Cancel', style: 'cancel' },
  ]);

  // ───────── status line on the JSS and SS tabs ─────────
  const levelStatus = (level: Level) => {
    if (!result) return null;
    const ids = new Set(classesOf(data, level).map(c => c.id));
    const missed = result.unplaced.filter(u => ids.has(u.classIds[0]));
    if (problems.length) return { text: `${problems.length} clash${problems.length > 1 ? 'es' : ''}`, ok: false, lines: problems.slice(0, 8) };
    if (missed.length) return { text: `${missed.length} not placed`, ok: false, lines: missed.slice(0, 10).map(u => `${u.subject}, ${className(data, u.classIds[0])}: ${REASON_TEXT[u.reason]}`) };
    return { text: 'No clashes', ok: true, lines: [] };
  };

  if (!loaded) return <View style={s.loading}><Logo size={52} /><ActivityIndicator color={C.teal} style={{ marginTop: 18 }} /></View>;

  const subjects = data.allocations
    .filter(a => filter === 'All' || a.classIds.some(id => data.classes.find(c => c.id === id)?.level === LEVEL_OF[filter]))
    .sort((a, b) => a.subject.localeCompare(b.subject));

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />
      <View style={s.top}>
        <Logo size={28} /><Text style={s.brand}>DHS Table</Text><View style={{ flex: 1 }} />
        <Pressy onPress={() => router.push('/about')} style={s.iconBtn}><Text style={s.iconText}>⋯</Text></Pressy>
      </View>
      <View style={s.tabs}><Tabs items={TABS} value={tab} onChange={setTab} color={C.teal} muted={C.muted} ink={C.ink} /></View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 130 }} keyboardShouldPersistTaps="handled">
        {tab === 'Teachers' && <View key="t" style={s.pad}>
          <View style={s.bar}><View style={{ flex: 1 }} /><Plus onPress={() => openTeacher()} /></View>
          {data.teachers.map((t, i) => {
            const mine = data.allocations.filter(a => a.teacherId === t.id).sort((a, b) => a.subject.localeCompare(b.subject));
            const over = (capacity.teachers.find(x => x.teacherId === t.id)?.over ?? 0) > 0;
            return (
              <Rise key={t.id} i={i} style={s.card}>
                <Pressy onPress={() => openTeacher(t.id)} scale={0.985} style={s.row}>
                  <Text style={s.name}>{t.name}</Text>
                  <Text style={[s.num, over && { color: C.red }]}>{teacherLoad(data, t.id)}</Text>
                </Pressy>
                <View style={s.chips}>
                  {mine.map(a => <Chip key={a.id} label={a.subject} on onPress={() => openSubject({ id: a.id })} />)}
                  <Chip label="+" onPress={() => openSubject({ teacherId: t.id })} />
                </View>
              </Rise>
            );
          })}
          {!data.teachers.length && <Empty text="No teachers" action="Load sample" onPress={loadSample} />}
        </View>}

        {tab === 'Subjects' && <View key="s" style={s.pad}>
          <View style={s.bar}>
            <View style={s.chips}>{FILTERS.map(f => <Chip key={f} label={f} on={filter === f} onPress={() => setFilter(f)} />)}</View>
            <View style={{ flex: 1 }} /><Plus onPress={() => openSubject()} />
          </View>
          {overClasses.map(c => <Text key={c.classId} style={s.over}>{className(data, c.classId)}: {c.over} too many</Text>)}
          {subjects.map((a, i) => (
            <Rise key={a.id} i={i} style={s.card}>
              <Pressy onPress={() => openSubject({ id: a.id })} scale={0.985} style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{a.subject}</Text>
                  <Text style={s.sub} numberOfLines={1}>{teacherName(a.teacherId)} · {classesLabel(data, a.classIds)}{a.together ? ' · together' : ''}{a.group ? ' · with ' + data.allocations.filter(x => x.group === a.group && x.id !== a.id).map(x => x.subject).join(', ') : ''}</Text>
                </View>
                <Text style={s.num}>{a.periods}</Text>
              </Pressy>
            </Rise>
          ))}
          {!subjects.length && <Empty text="No subjects" action={data.allocations.length ? undefined : 'Load sample'} onPress={loadSample} />}
        </View>}

        {levelTab && <View key={tab}>
          <View style={[s.bar, s.pad]}>
            {(() => {
              const st = levelStatus(levelTab);
              return st
                ? <Pressy disabled={st.ok} onPress={() => Alert.alert(st.text, st.lines.join('\n'))} style={[s.status, { backgroundColor: st.ok ? C.tealSoft : C.amber }]}><Text style={[s.statusText, { color: st.ok ? C.teal : C.amberInk }]}>{st.ok ? '✓ ' : ''}{st.text}</Text></Pressy>
                : <View />;
            })()}
            <View style={{ flex: 1 }} />
            <TextBtn label="Classes" onPress={() => openClasses(levelTab)} />
            <TextBtn label="PDF" disabled={!result || !!exporting} onPress={askPdf} />
            <TextBtn label="Excel" disabled={!result || !!exporting} onPress={() => runExport('xlsx')} />
          </View>
          {classesOf(data, levelTab).length
            ? <TimetableSheet key={`${tab}-${gen}`} classes={classesOf(data, levelTab)} result={result} onPick={setPicked} />
            : <Empty text="No classes" action="Add classes" onPress={() => openClasses(levelTab)} />}
        </View>}
      </ScrollView>

      {picked && (
        <Rise key={picked.placement.demandId + picked.placement.period} distance={10} style={[s.toast, { bottom: insets.bottom + 84 }]}>
          <Pressy onPress={() => setPicked(null)} scale={0.98} style={s.toastBox}>
            <Text style={s.toastTitle}>{picked.placement.subject}</Text>
            <Text style={s.toastSub}>{picked.placement.teacherIds.map(teacherName).join(', ')} · {picked.className} · {DAY_SHORT[picked.placement.day]} {COLS[colIndex(picked.placement.period)].label}</Text>
          </Pressy>
        </Rise>
      )}

      {canGenerate && (
        <Rise distance={24} style={[s.pillWrap, { bottom: insets.bottom + 16 }]}>
          <Pressy disabled={busy} onPress={runGenerator} style={[s.pill, result ? s.pillQuiet : null]}>
            {busy ? <Dots color={result ? C.navy : '#fff'} /> : <Text style={[s.pillText, result ? { color: C.navy } : null]}>{result ? 'Regenerate' : 'Generate'}</Text>}
          </Pressy>
        </Rise>
      )}

      <GeneratingOverlay visible={busy} color={C.teal} bg={C.bg} ink={C.navy} />

      <Sheet visible={open} onClose={close}>
        <View style={[s.sheet, { paddingBottom: insets.bottom + 18 }]}>
          <View style={s.grab} />
          <ScrollView style={{ maxHeight: height * 0.74 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {form?.kind === 'teacher' && <>
              <TextInput value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={C.muted} style={s.input} />
              <Stepper label="Per day" value={maxDay} min={1} max={9} onChange={setMaxDay} />
              <Text style={s.label}>Off</Text>
              <View style={s.chips}>{DAY_SHORT.map((d, i) => <Chip key={d} label={d} on={offDays.includes(i)} tone="red" onPress={() => setOffDays(offDays.includes(i) ? offDays.filter(x => x !== i) : [...offDays, i])} />)}</View>
            </>}

            {form?.kind === 'subject' && <>
              <TextInput value={name} onChangeText={setName} placeholder="Subject" placeholderTextColor={C.muted} style={s.input} />
              <Text style={s.label}>Teacher</Text>
              <View style={s.chips}>{data.teachers.map(t => <Chip key={t.id} label={t.name} on={teacherId === t.id} onPress={() => setTeacherId(t.id)} />)}</View>
              <Stepper label="Periods" value={periods} min={1} max={WEEK_SLOTS} onChange={setPeriods} />
              <Text style={s.label}>Classes</Text>
              {(['junior', 'senior'] as Level[]).map(level => {
                const all = classesOf(data, level), ids = all.map(c => c.id), every = ids.length > 0 && ids.every(id => classIds.includes(id));
                return (
                  <View key={level} style={[s.chips, { marginBottom: 8 }]}>
                    <Chip label={level === 'junior' ? 'JSS' : 'SS'} on={every} tone="navy" onPress={() => setClassIds(every ? classIds.filter(id => !ids.includes(id)) : [...new Set([...classIds, ...ids])])} />
                    {all.map(c => <Chip key={c.id} label={c.name} on={classIds.includes(c.id)} onPress={() => setClassIds(classIds.includes(c.id) ? classIds.filter(x => x !== c.id) : [...classIds, c.id])} />)}
                  </View>
                );
              })}
              <Pressy onPress={() => setMore(!more)} style={{ paddingVertical: 8 }}><Text style={s.link}>{more ? 'Less' : 'More'}</Text></Pressy>
              {more && <Rise distance={8}>
                <Stepper label="Doubles" value={doubles} min={0} max={Math.floor(periods / 2)} onChange={setDoubles} />
                <TextInput value={room} onChangeText={setRoom} placeholder="Lab (optional)" placeholderTextColor={C.muted} style={[s.input, { marginTop: 10 }]} />
                <View style={[s.chips, { marginTop: 10 }]}>
                  <Chip label="Mornings first" on={core} onPress={() => setCore(!core)} />
                  {classIds.length > 1 && !partnerId && <Chip label="Classes together" on={together} onPress={() => setTogether(!together)} />}
                </View>
                {(() => {
                  const mates = data.allocations.filter(x => x.id !== form?.id && x.classIds.some(c => classIds.includes(c)));
                  if (!mates.length) return null;
                  return <>
                    <Text style={[s.label, { marginTop: 12 }]}>Same time as</Text>
                    <View style={s.chips}>{mates.map(x => <Chip key={x.id} label={`${x.subject} · ${classesLabel(data, x.classIds)}`} on={partnerId === x.id} onPress={() => {
                      if (partnerId === x.id) { setPartnerId(undefined); return; }
                      setPartnerId(x.id); setClassIds(x.classIds); setPeriods(x.periods); setDoubles(x.doubles); setTogether(!!x.together);
                    }} />)}</View>
                  </>;
                })()}
              </Rise>}
            </>}

            {form?.kind === 'classes' && <>
              {drafts.map((d, i) => (
                <View key={d.key} style={s.classRow}>
                  <TextInput value={d.name} onChangeText={v => setDrafts(drafts.map((x, j) => (j === i ? { ...x, name: v } : x)))} placeholder="Class name" placeholderTextColor={C.muted} style={[s.input, { flex: 1 }]} />
                  <Pressy onPress={() => setDrafts(drafts.filter((_, j) => j !== i))} style={s.x}><Text style={{ color: C.red, fontSize: 16 }}>✕</Text></Pressy>
                </View>
              ))}
              <Pressy onPress={() => setDrafts([...drafts, { name: '', key: 'new' + Date.now() + drafts.length }])} style={{ paddingVertical: 10 }}><Text style={s.link}>+ Add class</Text></Pressy>
            </>}
          </ScrollView>

          <Pressy onPress={saveForm} style={s.save}><Text style={s.saveText}>{form?.kind === 'classes' ? 'Done' : 'Save'}</Text></Pressy>
          {form?.kind === 'teacher' && form.id ? <TextBtn label="Remove" danger onPress={() => confirmRemoveTeacher(form.id!)} center /> : null}
          {form?.kind === 'subject' && form.id ? <TextBtn label="Remove" danger onPress={() => confirmRemoveSubject(form.id!)} center /> : null}
        </View>
      </Sheet>
    </View>
  );
}

// ───────────────────────────── small parts ─────────────────────────────

function Plus({ onPress }: { onPress: () => void }) {
  return <Pressy onPress={onPress} style={s.plus}><Text style={s.plusText}>+</Text></Pressy>;
}
function Chip({ label, on, onPress, tone = 'teal' }: { label: string; on?: boolean; onPress?: () => void; tone?: 'teal' | 'red' | 'navy' }) {
  const col = tone === 'red' ? C.red : tone === 'navy' ? C.navy : C.teal, bg = tone === 'red' ? C.redSoft : tone === 'navy' ? '#E4E9EE' : C.tealSoft;
  return <Pressy onPress={onPress} scale={0.93} style={[s.chip, on && { backgroundColor: bg, borderColor: col }]}><Text style={[s.chipText, on && { color: col }]}>{label}</Text></Pressy>;
}
function TextBtn({ label, onPress, disabled, danger, center }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean; center?: boolean }) {
  return <Pressy onPress={onPress} disabled={disabled} style={[{ paddingVertical: 8, paddingHorizontal: 8, opacity: disabled ? 0.4 : 1 }, center && { alignItems: 'center', marginTop: 4 }]}><Text style={{ color: danger ? C.red : C.teal, fontWeight: '800', fontSize: 13 }}>{label}</Text></Pressy>;
}
function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const btn = (txt: string, to: number, off: boolean) => <Pressy disabled={off} onPress={() => onChange(to)} scale={0.88} style={[s.step, off && { opacity: 0.35 }]}><Text style={s.stepText}>{txt}</Text></Pressy>;
  return (
    <View style={[s.row, { marginTop: 14 }]}>
      <Text style={s.label2}>{label}</Text>
      <View style={s.stepWrap}>{btn('−', Math.max(min, value - 1), value <= min)}<Pop key={value}><Text style={s.stepValue}>{value}</Text></Pop>{btn('+', Math.min(max, value + 1), value >= max)}</View>
    </View>
  );
}
function Empty({ text, action, onPress }: { text: string; action?: string; onPress?: () => void }): ReactNode {
  return <Rise style={s.empty}><Text style={s.emptyText}>{text}</Text>{action ? <TextBtn label={action} onPress={onPress!} /> : null}</Rise>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 },
  brand: { fontSize: 16, fontWeight: '800', color: C.ink, letterSpacing: -0.2 },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }, iconText: { fontSize: 22, color: C.muted, fontWeight: '900' },
  tabs: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line, marginHorizontal: 8 },
  pad: { paddingHorizontal: 16 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 4 },
  card: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: 15, fontWeight: '800', color: C.ink }, sub: { fontSize: 12, color: C.muted, marginTop: 3 },
  num: { fontSize: 15, fontWeight: '800', color: C.muted, marginLeft: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 4 },
  chip: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: C.soft, borderWidth: 1, borderColor: 'transparent' }, chipText: { fontSize: 12, fontWeight: '700', color: C.muted },
  plus: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' }, plusText: { color: '#fff', fontSize: 22, fontWeight: '600', marginTop: -2 },
  over: { color: C.red, fontSize: 12, marginBottom: 6 },
  status: { borderRadius: 14, paddingHorizontal: 11, paddingVertical: 6 }, statusText: { fontSize: 12, fontWeight: '800' },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 6 }, emptyText: { color: C.muted, fontSize: 14 },
  pillWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { height: 50, minWidth: 150, paddingHorizontal: 28, borderRadius: 25, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  pillQuiet: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.line }, pillText: { color: '#fff', fontWeight: '800', fontSize: 14, letterSpacing: 0.3 },
  toast: { position: 'absolute', left: 16, right: 16 },
  toastBox: { backgroundColor: C.navy, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12 }, toastTitle: { color: '#fff', fontWeight: '800', fontSize: 14 }, toastSub: { color: '#B9C4CE', fontSize: 12, marginTop: 3 },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 10 },
  grab: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: 14 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: C.ink },
  label: { fontSize: 11, fontWeight: '800', color: C.muted, marginTop: 16, marginBottom: 6, letterSpacing: 0.6 }, label2: { fontSize: 14, fontWeight: '700', color: C.ink },
  link: { color: C.teal, fontWeight: '800', fontSize: 13 },
  stepWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 }, step: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' }, stepText: { fontSize: 20, color: C.ink, fontWeight: '600', marginTop: -2 }, stepValue: { minWidth: 34, textAlign: 'center', fontSize: 17, fontWeight: '800', color: C.ink },
  classRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }, x: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  save: { height: 50, borderRadius: 14, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', marginTop: 16 }, saveText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
