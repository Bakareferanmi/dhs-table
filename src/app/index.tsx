import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSQLiteContext } from 'expo-sqlite';
import { router } from 'expo-router';
import { capacityReport, generate, validate } from '../engine/engine';
import { DHS_WEEK } from '../engine/types';
import { sampleSchool } from '../engine/sample';
import { Logo } from '../components/Logo';
import { exportExcel, exportPdf } from '../export/shareExport';
import { fileSafe, type PdfScope } from '../export/timetableExport';
import {
  DAY_NAMES, EMPTY, LEVELS, REASON_TEXT, WEEK_SLOTS, entriesOf, levelOf, levelTotals, loadAppData, ownerOf,
  removeAllocation, removeEntry, removeTeacher, saveEntry, saveTeacher, teacherLoad, toInput,
  type AppData, type EntryRef, type LevelId, type SubjectEntry,
} from '../data/model';

type Tab = 'Home' | 'Teachers' | 'Subjects' | 'Timetable';
type Form = { kind: 'teacher'; id?: string } | { kind: 'subject'; original?: EntryRef } | null;
const COLORS = { ink: '#17212B', muted: '#73808C', line: '#E7EBEF', paper: '#FFFFFF', bg: '#F6F7F9', teal: '#159B83', tealLight: '#E6F5F1', navy: '#172D40', orange: '#E99A3C', red: '#D95C5C' };
const DAYS = DAY_NAMES.map(d => d.toUpperCase());
const PERIODS = DHS_WEEK.periodsPerDay;
const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));
const levelText = (e: SubjectEntry) => LEVELS.filter(l => e.load[l].periods > 0).map(l => l + ' ' + e.load[l].periods).join(' · ');

export default function Home() {
  const db = useSQLiteContext();
  const [data, setData] = useState<AppData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('Home');
  const [form, setForm] = useState<Form>(null);
  // Teacher form
  const [name, setName] = useState('');
  const [maxDay, setMaxDay] = useState('6');
  const [offDays, setOffDays] = useState<number[]>([]);
  // Subject form (the name field is shared with the teacher form)
  const [teacherId, setTeacherId] = useState('');
  const [jssPeriods, setJssPeriods] = useState('0');
  const [jssDoubles, setJssDoubles] = useState('0');
  const [ssPeriods, setSsPeriods] = useState('0');
  const [ssDoubles, setSsDoubles] = useState('0');
  const [room, setRoom] = useState('');
  const [core, setCore] = useState(false);
  const [viewLevel, setViewLevel] = useState<LevelId>('JSS');
  const [busy, setBusy] = useState(false);
  const [lastNotice, setLastNotice] = useState('');
  const [exporting, setExporting] = useState<'' | 'pdf' | 'xlsx'>('');

  useEffect(() => {
    let alive = true;
    db.getFirstAsync<{ payload: string }>('SELECT payload FROM app_state WHERE id = 1')
      .then(async row => {
        if (!alive || !row?.payload) return;
        const { data: saved, migrated } = loadAppData(JSON.parse(row.payload));
        setData(saved);
        if (migrated) {
          setLastNotice('Your earlier class-by-class setup was converted to one JSS and one SS timetable. Check the subject totals, then generate again.');
          await db.runAsync('UPDATE app_state SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1', JSON.stringify(saved));
        }
      })
      .catch(() => Alert.alert('Storage issue', 'Your timetable data could not be loaded.'))
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [db]);

  const persist = async (next: AppData) => {
    setData(next);
    try {
      await db.runAsync('UPDATE app_state SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1', JSON.stringify(next));
    } catch {
      Alert.alert('Save failed', 'Your changes could not be saved on this device.');
    }
  };

  const result = data.result;
  const entries = useMemo(() => entriesOf(data.demands), [data.demands]);
  const totals = useMemo(() => levelTotals(data.demands), [data.demands]);
  const capacity = useMemo(() => capacityReport(toInput(data)), [data]);
  const problems = useMemo(() => (result ? validate(toInput(data), result) : []), [data, result]);
  const editing = form?.kind === 'subject' && form.original ? entries.find(e => e.teacherId === form.original!.teacherId && e.subject === form.original!.subject) : undefined;

  const openTeacherForm = (id?: string) => {
    const t = data.teachers.find(x => x.id === id);
    setName(t?.name ?? ''); setMaxDay(String(t?.maxPerDay ?? 6)); setOffDays(t?.offDays ?? []);
    setForm({ kind: 'teacher', id });
  };
  const openSubjectForm = (opts: { teacherId?: string; original?: EntryRef } = {}) => {
    if (!data.teachers.length) { Alert.alert('Add a teacher first', 'Every subject is taught by one teacher. Add the teacher, then add their subjects.'); setTab('Teachers'); return; }
    const e = opts.original ? entries.find(x => x.teacherId === opts.original!.teacherId && x.subject === opts.original!.subject) : undefined;
    setName(e?.subject ?? ''); setTeacherId(e?.teacherId ?? opts.teacherId ?? '');
    setJssPeriods(String(e?.load.JSS.periods ?? 0)); setJssDoubles(String(e?.load.JSS.doubles ?? 0));
    setSsPeriods(String(e?.load.SS.periods ?? 0)); setSsDoubles(String(e?.load.SS.doubles ?? 0));
    setRoom(e?.room ?? ''); setCore(e?.core ?? false);
    setForm({ kind: 'subject', original: e ? { teacherId: e.teacherId, subject: e.subject } : undefined });
  };

  const saveForm = async () => {
    if (!form) return;
    const res = form.kind === 'teacher'
      ? saveTeacher(data, { id: form.id, name, maxPerDay: Number(maxDay), offDays })
      : saveEntry(data, { teacherId, subject: name, room, core, load: { JSS: { periods: num(jssPeriods), doubles: num(jssDoubles) }, SS: { periods: num(ssPeriods), doubles: num(ssDoubles) } } }, form.original);
    if ('error' in res) { Alert.alert('Check this', res.error); return; }
    await persist(res.data);
    setForm(null);
  };

  const confirmRemoveTeacher = (id: string) => {
    const t = data.teachers.find(x => x.id === id);
    const n = entries.filter(e => e.teacherId === id).length;
    Alert.alert('Remove ' + (t?.name ?? 'teacher') + '?', n ? `This also removes their ${n} subject${n > 1 ? 's' : ''} from the timetables.` : 'This teacher has no subjects yet.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { setForm(null); persist(removeTeacher(data, id)); } },
    ]);
  };
  const confirmRemoveEntry = (ref: EntryRef) => {
    Alert.alert('Remove ' + ref.subject + '?', 'It is removed from both JSS and SS for this teacher.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { setForm(null); persist(removeEntry(data, ref)); } },
    ]);
  };
  const confirmRemoveAllocation = (id: string, subject: string, level: LevelId) => {
    Alert.alert(`Remove ${subject} from ${level}?`, 'The subject stays in the other timetable if it is taught there.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => persist(removeAllocation(data, id)) },
    ]);
  };

  const loadSample = () => {
    Alert.alert('Load sample school?', 'This replaces the current setup with a sample JSS and SS timetable setup. You can edit it afterwards.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Load sample', onPress: () => {
        const sample = sampleSchool();
        persist({ version: 2, teachers: sample.teachers, demands: sample.demands, result: null });
        setLastNotice('Sample school loaded');
      } },
    ]);
  };

  const runGenerator = async () => {
    if (!data.teachers.length || !data.demands.length) {
      Alert.alert('Setup incomplete', 'Add teachers and their subjects before generating the timetables.'); return;
    }
    setBusy(true);
    setTimeout(async () => {
      try {
        const input = toInput(data, Date.now() % 100000);
        const generated = generate(input);
        const issues = validate(input, generated);
        await persist({ ...data, result: generated });
        setLastNotice(issues.length ? issues.length + ' timetable checks need attention' : 'Timetables generated and checked');
        setTab('Timetable');
        if (issues.length) Alert.alert('Review needed', issues.slice(0, 5).join('\n'));
      } catch {
        Alert.alert('Could not generate', 'Check your subjects and try again.');
      } finally { setBusy(false); }
    }, 30);
  };

  const runExport = async (kind: 'pdf' | 'xlsx', scope?: PdfScope) => {
    if (!result) return;
    setExporting(kind);
    try {
      const input = toInput(data);
      const base = 'DHS-Timetable-' + new Date().toISOString().slice(0, 10);
      if (kind === 'xlsx') await exportExcel(input, result, base);
      else if (scope) await exportPdf(input, result, scope, scope.classIds.length === 1 ? base + '-' + fileSafe(scope.classIds[0]) : base);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'The file could not be created.');
    } finally { setExporting(''); }
  };
  const askPdfScope = () => {
    Alert.alert('Export PDF', 'What should the PDF include?', [
      { text: viewLevel + ' only', onPress: () => runExport('pdf', { classIds: [viewLevel], includeTeachers: false }) },
      { text: 'JSS, SS and teachers', onPress: () => runExport('pdf', { classIds: [...LEVELS], includeTeachers: true }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const teacherName = (id: string) => data.teachers.find(t => t.id === id)?.name ?? id;
  const placementsForLevel = useMemo(() => result?.placements.filter(p => p.classIds.includes(viewLevel)) ?? [], [result, viewLevel]);
  const periodCell = (day: number, period: number) => placementsForLevel.find(p => p.day === day && period >= p.period && period < p.period + p.span);
  const toggleDay = (d: number) => setOffDays(offDays.includes(d) ? offDays.filter(x => x !== d) : [...offDays, d]);
  const weekHint = (l: LevelId, typed: string) => {
    const used = totals[l] - (editing?.load[l].periods ?? 0) + num(typed);
    return `${l} week: ${used} of ${WEEK_SLOTS} periods`;
  };
  const overLevel = (l: LevelId) => (capacity.classes.find(c => c.classId === l)?.over ?? 0) > 0;

  if (!loaded) return <View style={s.loading}><Logo size={58} /><ActivityIndicator color={COLORS.teal} style={{ marginTop: 18 }} /><Text style={s.muted}>Opening your timetable…</Text></View>;

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="dark-content" />
      <View style={s.topbar}>
        <View style={s.brand}><Logo size={38} /><View><Text style={s.brandTitle}>DHS TABLE</Text><Text style={s.brandSub}>DAMILAND HIGH SCHOOL</Text></View></View>
        <View style={s.headerActions}><View style={s.offline}><View style={s.dot} /><Text style={s.offlineText}>OFFLINE READY</Text></View><Pressable onPress={() => router.push('/about')}><Text style={s.aboutLink}>About</Text></Pressable></View>
      </View>
      <View style={s.tabs}>
        {(['Home', 'Teachers', 'Subjects', 'Timetable'] as Tab[]).map(item => (
          <Pressable key={item} onPress={() => setTab(item)} style={[s.tab, tab === item && s.tabActive]}><Text numberOfLines={1} style={[s.tabText, tab === item && s.tabTextActive]}>{item}</Text></Pressable>
        ))}
      </View>
      <ScrollView style={s.content} contentContainerStyle={s.contentInner} keyboardShouldPersistTaps="handled">
        {tab === 'Home' && <>
          <Text style={s.eyebrow}>SCHOOL OVERVIEW</Text>
          <Text style={s.heading}>Your timetable,{"\n"}under control.</Text>
          <Text style={s.intro}>Add teachers and their subjects, then generate one JSS timetable and one SS timetable with no clashes.</Text>
          <View style={s.stats}>
            <Stat label="TEACHERS" value={data.teachers.length} />
            <Stat label="JSS SUBJECTS" value={data.demands.filter(d => levelOf(d) === 'JSS').length} />
            <Stat label="SS SUBJECTS" value={data.demands.filter(d => levelOf(d) === 'SS').length} />
          </View>
          <View style={s.card}>
            <View style={s.rowBetween}><Text style={s.cardTitle}>Timetable status</Text><Text style={s.smallMuted}>MON – FRI</Text></View>
            <View style={s.statusLine}><View style={[s.statusIcon, { backgroundColor: result ? COLORS.tealLight : '#FFF3E5' }]}><Text style={{ color: result ? COLORS.teal : COLORS.orange, fontSize: 19 }}>{result ? '✓' : '○'}</Text></View><View style={{ flex: 1 }}><Text style={s.statusTitle}>{result ? 'Timetables generated' : 'No timetable generated yet'}</Text><Text style={s.muted}>{result ? result.placements.length + ' sessions placed · ' + (result.unplaced.length ? result.unplaced.length + ' need attention' : problems.length ? problems.length + ' clashes to review' : 'No clashes found') : 'Complete your setup to get started.'}</Text></View></View>
            <Text style={[s.smallMuted, { marginBottom: 2 }]}>{`JSS ${totals.JSS} of ${WEEK_SLOTS} periods · SS ${totals.SS} of ${WEEK_SLOTS} periods`}</Text>
            <Pressable onPress={runGenerator} disabled={busy} style={s.primaryBtn}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{result ? 'Regenerate timetables' : 'Generate timetables'}</Text>}</Pressable>
          </View>
          <Text style={s.sectionTitle}>GET STARTED</Text>
          <View style={s.actionGrid}>
            <Action title="Add teachers" sub="Name, daily limit, days off" icon="01" onPress={() => { openTeacherForm(); }} />
            <Action title="Add subjects" sub="Give each to one teacher" icon="02" onPress={() => openSubjectForm()} />
            <Action title="JSS timetable" sub="All junior classes" icon="03" onPress={() => { setViewLevel('JSS'); setTab('Timetable'); }} />
            <Action title="SS timetable" sub="All senior classes" icon="04" onPress={() => { setViewLevel('SS'); setTab('Timetable'); }} />
          </View>
          <Pressable onPress={loadSample} style={s.sampleBtn}><Text style={s.sampleText}>Load DHS sample setup</Text><Text style={s.smallMuted}>Start with sample teachers and subjects for JSS and SS</Text></Pressable>
          {lastNotice ? <Text style={s.notice}>{lastNotice}</Text> : null}
        </>}

        {tab === 'Teachers' && <Section title="Teachers" subtitle="Each teacher has a name and the subjects they teach. One teacher can take several subjects in JSS and SS." count={data.teachers.length} onAdd={() => openTeacherForm()} addLabel="＋ Add teacher">
          {data.teachers.map(t => {
            const mine = entries.filter(e => e.teacherId === t.id);
            const over = capacity.teachers.find(x => x.teacherId === t.id)?.over ?? 0;
            return <View key={t.id} style={s.teacherCard}>
              <View style={s.rowBetween}><Text style={s.listTitle}>{t.name}</Text><Text style={s.smallMuted}>{teacherLoad(data.demands, t.id)} periods / week</Text></View>
              <Text style={s.listDetail}>{'Up to ' + t.maxPerDay + ' a day' + (t.offDays?.length ? ' · off ' + t.offDays.map(d => DAY_NAMES[d]).join(', ') : '')}</Text>
              {over > 0 ? <Text style={s.overText}>{`${over} more period${over > 1 ? 's' : ''} than they can fit. Remove a subject or raise the daily limit.`}</Text> : null}
              <View style={s.chipWrap}>
                {mine.map(e => <Pressable key={e.subject} onPress={() => openSubjectForm({ original: { teacherId: e.teacherId, subject: e.subject } })} style={s.subjChip}><Text style={s.subjChipText}>{e.subject}</Text><Text style={s.subjChipSub}>{levelText(e)}</Text></Pressable>)}
                {!mine.length ? <Text style={s.smallMuted}>No subjects yet</Text> : null}
              </View>
              <View style={s.cardActions}>
                <Pressable onPress={() => openSubjectForm({ teacherId: t.id })} hitSlop={6} style={s.linkBtn}><Text style={s.linkText}>＋ Subject</Text></Pressable>
                <Pressable onPress={() => openTeacherForm(t.id)} hitSlop={6} style={s.linkBtn}><Text style={s.linkText}>Edit</Text></Pressable>
                <Pressable onPress={() => confirmRemoveTeacher(t.id)} hitSlop={6} style={s.linkBtn}><Text style={s.deleteText}>Remove</Text></Pressable>
              </View>
            </View>;
          })}
          {!data.teachers.length && <Empty text="No teachers yet. Add a teacher, then give them their subjects." />}
        </Section>}

        {tab === 'Subjects' && <Section title="Subjects" subtitle="Each subject has one teacher in each timetable. Tap a subject to change its teacher, periods or lab." count={entries.length} onAdd={() => openSubjectForm()} addLabel="＋ Add subject">
          {LEVELS.map(l => {
            const rows = data.demands.filter(d => levelOf(d) === l).sort((a, b) => a.subject.localeCompare(b.subject));
            return <View key={l} style={{ gap: 9 }}>
              <View style={[s.rowBetween, { marginTop: 8 }]}><Text style={s.sectionTitle}>{l} TIMETABLE</Text><Text style={[s.smallMuted, overLevel(l) && { color: COLORS.red, fontWeight: '800' }]}>{`${totals[l]} of ${WEEK_SLOTS} periods`}</Text></View>
              {overLevel(l) ? <Text style={s.overText}>{l} has more periods than the week has. Reduce some subjects before generating.</Text> : null}
              {rows.map(d => <ListRow key={d.id} title={d.subject} detail={teacherName(ownerOf(d))} extra={d.periodsPerWeek + ' periods / week' + (d.doubles ? ' · ' + d.doubles + ' double' : '') + (d.roomId ? ' · ' + d.roomId : '')} onPress={() => openSubjectForm({ original: { teacherId: ownerOf(d), subject: d.subject } })} onDelete={() => confirmRemoveAllocation(d.id, d.subject, l)} />)}
              {!rows.length && <Text style={s.smallMuted}>{'No ' + l + ' subjects yet.'}</Text>}
            </View>;
          })}
        </Section>}

        {tab === 'Timetable' && <>
          <Text style={s.eyebrow}>WEEKLY SCHEDULE</Text><Text style={s.heading}>{viewLevel} timetable</Text><Text style={s.intro}>{`Every ${viewLevel} class follows this timetable. Teachers who also teach in ${viewLevel === 'JSS' ? 'SS' : 'JSS'} never clash across the two.`}</Text>
          <View style={s.choiceRow}>{LEVELS.map(l => <Choice key={l} label={l} active={viewLevel === l} onPress={() => setViewLevel(l)} />)}</View>
          {result ? <>
            <View style={[s.exportRow, { marginTop: 14 }]}>
              <Pressable onPress={askPdfScope} disabled={!!exporting} style={[s.exportBtn, !!exporting && s.exportBtnOff]}>{exporting === 'pdf' ? <ActivityIndicator color={COLORS.navy} /> : <Text style={s.exportText}>Export PDF</Text>}</Pressable>
              <Pressable onPress={() => runExport('xlsx')} disabled={!!exporting} style={[s.exportBtn, !!exporting && s.exportBtnOff]}>{exporting === 'xlsx' ? <ActivityIndicator color={COLORS.navy} /> : <Text style={s.exportText}>Export Excel</Text>}</Pressable>
            </View>
            <View style={s.tableWrap}>
              <View style={s.tableHeader}><Text style={[s.dayHead, { width: 44 }]}>PER</Text>{DAYS.map(d => <Text key={d} style={s.dayHead}>{d}</Text>)}</View>
              {Array.from({ length: 9 }, (_, i) => i + 1).map(p => <View key={p} style={s.tableRow}><Text style={s.periodLabel}>{'P' + p}</Text>{DAYS.map((day, d) => {
                const active = p <= PERIODS[d]; const found = active ? periodCell(d, p) : undefined;
                return <View key={day} style={[s.tableCell, !active && s.tableCellBreak, found && s.tableCellFilled]}>{found && found.period === p ? <Text numberOfLines={2} style={s.cellSubject}>{found.subject}</Text> : null}{found && found.period === p ? <Text numberOfLines={1} style={s.cellTeacher}>{found.teacherIds.map(teacherName).join(', ')}</Text> : null}{found && found.period === p && found.span === 2 ? <Text style={s.cellSub}>DOUBLE</Text> : null}</View>;
              })}</View>)}
            </View>
            <Text style={s.smallMuted}>Friday ends after period 5. Double periods do not cross break times.</Text>
            {result.unplaced.length ? <View style={s.warning}><Text style={s.warningTitle}>{result.unplaced.length} session{result.unplaced.length > 1 ? 's' : ''} could not be placed</Text>{result.unplaced.slice(0, 8).map((u, i) => <Text key={i} style={s.muted}>{`• ${u.subject} (${u.classIds.join(' + ')}): ${REASON_TEXT[u.reason]}`}</Text>)}</View>
              : problems.length ? <View style={s.warning}><Text style={s.warningTitle}>{problems.length} clash{problems.length > 1 ? 'es' : ''} found</Text>{problems.slice(0, 5).map((p, i) => <Text key={i} style={s.muted}>{'• ' + p}</Text>)}</View>
              : <View style={s.success}><Text style={s.successText}>✓ All sessions placed. No clashes in JSS, SS or between teachers.</Text></View>}
          </> : <Empty text="Generate the timetables first. The JSS and SS schedules will appear here." />}
        </>}
      </ScrollView>

      <Modal visible={!!form} animationType="slide" transparent onRequestClose={() => setForm(null)}>
        <View style={s.modalShade}><View style={s.modalCard}>
          <View style={s.rowBetween}><Text style={s.modalTitle}>{form?.kind === 'teacher' ? (form.id ? 'Edit teacher' : 'Add a teacher') : form?.original ? 'Edit subject' : 'Add a subject'}</Text><Pressable onPress={() => setForm(null)}><Text style={s.close}>✕</Text></Pressable></View>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={s.fieldLabel}>{form?.kind === 'teacher' ? 'TEACHER NAME' : 'SUBJECT NAME'}</Text>
            <TextInput value={name} onChangeText={setName} placeholder={form?.kind === 'teacher' ? 'e.g. Mrs. Adebayo' : 'e.g. Mathematics'} placeholderTextColor="#9AA4AD" style={s.input} />
            {form?.kind === 'teacher' && <>
              <Text style={s.fieldLabel}>MAX PERIODS PER DAY</Text><TextInput value={maxDay} onChangeText={setMaxDay} keyboardType="number-pad" style={s.input} />
              <Text style={s.fieldLabel}>DAYS OFF (OPTIONAL)</Text>
              <View style={s.chipWrap}>{DAY_NAMES.map((d, i) => <Pressable key={d} onPress={() => toggleDay(i)} style={[s.dayChip, offDays.includes(i) && s.dayChipActive]}><Text style={[s.dayChipText, offDays.includes(i) && s.dayChipTextActive]}>{d}</Text></Pressable>)}</View>
              <Text style={[s.smallMuted, { marginTop: 8 }]}>Subjects are added from the teacher’s card after saving.</Text>
              {form.id ? <Pressable onPress={() => confirmRemoveTeacher(form.id!)} style={s.dangerBtn}><Text style={s.deleteText}>Remove this teacher</Text></Pressable> : null}
            </>}
            {form?.kind === 'subject' && <>
              <Text style={s.fieldLabel}>TEACHER</Text>
              {data.teachers.map(t => <PickRow key={t.id} label={t.name} active={teacherId === t.id} onPress={() => setTeacherId(t.id)} />)}
              <Text style={s.fieldLabel}>PERIODS PER WEEK</Text>
              <View style={s.twoCol}>
                <View style={s.col}><Text style={s.colLabel}>JSS</Text><TextInput value={jssPeriods} onChangeText={setJssPeriods} keyboardType="number-pad" style={s.input} /></View>
                <View style={s.col}><Text style={s.colLabel}>SS</Text><TextInput value={ssPeriods} onChangeText={setSsPeriods} keyboardType="number-pad" style={s.input} /></View>
              </View>
              <Text style={[s.smallMuted, { marginTop: 7 }]}>Use 0 where the subject is not taught.</Text>
              <Text style={[s.smallMuted, num(jssPeriods) + totals.JSS - (editing?.load.JSS.periods ?? 0) > WEEK_SLOTS && { color: COLORS.red }]}>{weekHint('JSS', jssPeriods)}</Text>
              <Text style={[s.smallMuted, num(ssPeriods) + totals.SS - (editing?.load.SS.periods ?? 0) > WEEK_SLOTS && { color: COLORS.red }]}>{weekHint('SS', ssPeriods)}</Text>
              <Text style={s.fieldLabel}>DOUBLE PERIODS (OPTIONAL)</Text>
              <View style={s.twoCol}>
                <View style={s.col}><Text style={s.colLabel}>JSS</Text><TextInput value={jssDoubles} onChangeText={setJssDoubles} keyboardType="number-pad" style={s.input} /></View>
                <View style={s.col}><Text style={s.colLabel}>SS</Text><TextInput value={ssDoubles} onChangeText={setSsDoubles} keyboardType="number-pad" style={s.input} /></View>
              </View>
              <Text style={s.fieldLabel}>ROOM OR LAB (OPTIONAL)</Text>
              <TextInput value={room} onChangeText={setRoom} placeholder="e.g. Physics Lab" placeholderTextColor="#9AA4AD" style={s.input} />
              <Text style={s.fieldLabel}>PLACEMENT</Text>
              <View style={s.choiceRow}><Choice label="Any period" active={!core} onPress={() => setCore(false)} /><Choice label="Early periods" active={core} onPress={() => setCore(true)} /></View>
              {form.original ? <Pressable onPress={() => confirmRemoveEntry(form.original!)} style={s.dangerBtn}><Text style={s.deleteText}>Remove this subject</Text></Pressable> : null}
            </>}
          </ScrollView>
          <Pressable onPress={saveForm} style={s.primaryBtn}><Text style={s.primaryText}>{form?.kind === 'teacher' ? (form.id ? 'Save changes' : 'Add teacher') : form?.original ? 'Save changes' : 'Add subject'}</Text></Pressable>
        </View></View>
      </Modal>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <View style={s.stat}><Text style={s.statValue}>{value}</Text><Text style={s.statLabel}>{label}</Text></View>;
}
function Action({ title, sub, icon, onPress }: { title: string; sub: string; icon: string; onPress: () => void }) {
  return <Pressable onPress={onPress} style={s.action}><Text style={s.actionIcon}>{icon}</Text><Text style={s.actionTitle}>{title}</Text><Text style={s.actionSub}>{sub}</Text></Pressable>;
}
function Section({ title, subtitle, count, onAdd, addLabel, children }: { title: string; subtitle: string; count: number; onAdd: () => void; addLabel: string; children: React.ReactNode }) {
  return <><Text style={s.eyebrow}>SETUP</Text><View style={s.rowBetween}><Text style={s.heading}>{title}</Text><View style={s.countPill}><Text style={s.countText}>{count}</Text></View></View><Text style={s.intro}>{subtitle}</Text><Pressable onPress={onAdd} style={s.addBtn}><Text style={s.addText}>{addLabel}</Text></Pressable><View style={{ gap: 9, marginTop: 14 }}>{children}</View></>;
}
function ListRow({ title, detail, extra, onPress, onDelete }: { title: string; detail: string; extra?: string; onPress: () => void; onDelete: () => void }) {
  return <Pressable onPress={onPress} style={s.listRow}><View style={{ flex: 1 }}><Text style={s.listTitle}>{title}</Text><Text style={s.listDetail}>{detail}</Text>{extra ? <Text style={s.smallMuted}>{extra}</Text> : null}</View><Pressable onPress={onDelete} hitSlop={10} style={s.delete}><Text style={s.deleteText}>Remove</Text></Pressable></Pressable>;
}
function Empty({ text }: { text: string }) {
  return <View style={s.empty}><Text style={s.emptyMark}>＋</Text><Text style={s.emptyText}>{text}</Text></View>;
}
function Choice({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[s.choice, active && s.choiceActive]}><Text style={[s.choiceText, active && s.choiceTextActive]}>{label}</Text></Pressable>;
}
function PickRow({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={s.pickRow}><Text style={s.pickLabel}>{label}</Text><View style={[s.check, active && s.checkActive]}>{active ? <Text style={s.checkMark}>✓</Text> : null}</View></Pressable>;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },
  topbar: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 }, brandTitle: { color: COLORS.ink, fontWeight: '900', fontSize: 13, letterSpacing: 1.5 }, brandSub: { color: COLORS.muted, fontSize: 9, letterSpacing: 1.1, marginTop: 3 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.tealLight, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 20 }, dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.teal }, offlineText: { color: COLORS.teal, fontSize: 9, fontWeight: '800', letterSpacing: .6 }, headerActions: { alignItems: 'flex-end', gap: 8 }, aboutLink: { color: COLORS.muted, fontSize: 10, fontWeight: '700', paddingRight: 4 },
  tabs: { flexDirection: 'row', marginHorizontal: 20, marginBottom: 12, borderBottomWidth: 1, borderColor: COLORS.line }, tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderBottomWidth: 2, borderColor: 'transparent', marginBottom: -1 }, tabActive: { borderColor: COLORS.teal }, tabText: { color: COLORS.muted, fontSize: 11, fontWeight: '600' }, tabTextActive: { color: COLORS.navy, fontWeight: '800' },
  content: { flex: 1 }, contentInner: { paddingHorizontal: 20, paddingBottom: 40 }, eyebrow: { color: COLORS.teal, fontSize: 10, fontWeight: '900', letterSpacing: 1.5, marginTop: 9, marginBottom: 9 },
  heading: { color: COLORS.ink, fontSize: 28, fontWeight: '800', letterSpacing: -.7, lineHeight: 34 }, intro: { color: COLORS.muted, fontSize: 13, lineHeight: 20, marginTop: 8, marginBottom: 18 },
  stats: { flexDirection: 'row', gap: 10, marginBottom: 16 }, stat: { flex: 1, backgroundColor: COLORS.paper, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: COLORS.line }, statValue: { color: COLORS.ink, fontSize: 25, fontWeight: '800' }, statLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1, marginTop: 4 },
  card: { backgroundColor: COLORS.paper, borderRadius: 18, padding: 17, borderWidth: 1, borderColor: COLORS.line, marginBottom: 22 }, rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, cardTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '800' }, smallMuted: { color: COLORS.muted, fontSize: 10, lineHeight: 15 }, statusLine: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 17 }, statusIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, statusTitle: { color: COLORS.ink, fontWeight: '800', fontSize: 13, marginBottom: 3 }, muted: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  primaryBtn: { backgroundColor: COLORS.navy, borderRadius: 13, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12 }, primaryText: { color: '#fff', fontSize: 13, fontWeight: '800' }, sectionTitle: { color: COLORS.ink, fontSize: 11, fontWeight: '900', letterSpacing: 1.2, marginBottom: 10 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, action: { width: '48%', flexGrow: 1, backgroundColor: COLORS.paper, borderWidth: 1, borderColor: COLORS.line, borderRadius: 15, padding: 14, minHeight: 112 }, actionIcon: { color: COLORS.teal, fontSize: 10, fontWeight: '900', marginBottom: 11 }, actionTitle: { color: COLORS.ink, fontWeight: '800', fontSize: 13 }, actionSub: { color: COLORS.muted, fontSize: 10, marginTop: 5 },
  sampleBtn: { backgroundColor: COLORS.tealLight, borderRadius: 14, padding: 15, marginTop: 17 }, sampleText: { color: COLORS.teal, fontWeight: '800', fontSize: 12, marginBottom: 4 }, notice: { color: COLORS.teal, fontSize: 11, marginTop: 12, lineHeight: 16 },
  countPill: { backgroundColor: COLORS.tealLight, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6 }, countText: { color: COLORS.teal, fontWeight: '900' }, addBtn: { alignSelf: 'flex-start', borderWidth: 1, borderColor: COLORS.teal, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 }, addText: { color: COLORS.teal, fontWeight: '800', fontSize: 12 },
  listRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.paper, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 14, gap: 10 }, listTitle: { color: COLORS.ink, fontWeight: '800', fontSize: 13 }, listDetail: { color: COLORS.muted, fontSize: 11, marginTop: 4 }, delete: { padding: 8 }, deleteText: { color: COLORS.red, fontSize: 10, fontWeight: '800' },
  empty: { backgroundColor: COLORS.paper, borderRadius: 16, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: COLORS.line, borderStyle: 'dashed' }, emptyMark: { color: COLORS.teal, fontSize: 25, marginBottom: 8 }, emptyText: { color: COLORS.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  filterChip: { borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: '#EDEFF2' }, filterChipActive: { backgroundColor: COLORS.teal }, filterText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' }, filterTextActive: { color: '#fff' },
  tableWrap: { backgroundColor: COLORS.paper, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.line, marginBottom: 12 }, tableHeader: { flexDirection: 'row', backgroundColor: COLORS.navy, paddingVertical: 12, alignItems: 'center' }, dayHead: { flex: 1, color: '#fff', fontSize: 8, fontWeight: '900', textAlign: 'center' }, tableRow: { flexDirection: 'row', minHeight: 49, borderBottomWidth: 1, borderColor: COLORS.line }, periodLabel: { width: 44, textAlign: 'center', textAlignVertical: 'center', color: COLORS.muted, fontSize: 9, fontWeight: '800' }, tableCell: { flex: 1, borderLeftWidth: 1, borderColor: COLORS.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, backgroundColor: '#fff' }, tableCellBreak: { backgroundColor: '#F0F2F4' }, tableCellFilled: { backgroundColor: '#E8F5F1' }, cellSubject: { color: COLORS.navy, fontSize: 8, fontWeight: '800', textAlign: 'center' }, cellTeacher: { color: COLORS.muted, fontSize: 6.5, textAlign: 'center', marginTop: 1 }, cellSub: { color: COLORS.teal, fontSize: 6, fontWeight: '900', marginTop: 2 }, warning: { backgroundColor: '#FFF3E5', borderRadius: 12, padding: 13, marginTop: 14, gap: 3 }, warningTitle: { color: '#9C641F', fontWeight: '800', fontSize: 12, marginBottom: 4 }, success: { backgroundColor: COLORS.tealLight, borderRadius: 12, padding: 13, marginTop: 14 }, successText: { color: COLORS.teal, fontWeight: '800', fontSize: 12 },
  exportRow: { flexDirection: 'row', gap: 10, marginBottom: 12 }, exportBtn: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: COLORS.navy, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper }, exportBtnOff: { opacity: .5 }, exportText: { color: COLORS.navy, fontWeight: '800', fontSize: 12 },
  modalShade: { flex: 1, backgroundColor: 'rgba(15,25,35,.42)', justifyContent: 'flex-end' }, modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, maxHeight: '92%' }, modalTitle: { color: COLORS.ink, fontSize: 19, fontWeight: '900' }, close: { color: COLORS.muted, fontSize: 20, padding: 5 }, fieldLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '900', letterSpacing: 1.2, marginTop: 17, marginBottom: 8 }, input: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: COLORS.ink, fontSize: 14 }, choiceRow: { flexDirection: 'row', gap: 8 }, choice: { padding: 12, borderRadius: 11, borderWidth: 1, borderColor: COLORS.line, flex: 1, alignItems: 'center' }, choiceActive: { backgroundColor: COLORS.tealLight, borderColor: COLORS.teal }, choiceText: { color: COLORS.muted, fontWeight: '700' }, choiceTextActive: { color: COLORS.teal }, pickRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderColor: COLORS.line }, pickLabel: { color: COLORS.ink, fontSize: 12, fontWeight: '600' }, check: { width: 21, height: 21, borderRadius: 7, borderWidth: 1, borderColor: COLORS.line, alignItems: 'center', justifyContent: 'center' }, checkActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal }, checkMark: { color: '#fff', fontWeight: '900', fontSize: 12 },
  teacherCard: { backgroundColor: COLORS.paper, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 14 }, overText: { color: COLORS.red, fontSize: 10, lineHeight: 15, marginTop: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 11 }, subjChip: { backgroundColor: COLORS.tealLight, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 }, subjChipText: { color: COLORS.navy, fontSize: 11, fontWeight: '800' }, subjChipSub: { color: COLORS.teal, fontSize: 9, fontWeight: '700', marginTop: 2 },
  cardActions: { flexDirection: 'row', gap: 18, marginTop: 14, paddingTop: 11, borderTopWidth: 1, borderColor: COLORS.line }, linkBtn: { paddingVertical: 2 }, linkText: { color: COLORS.teal, fontSize: 11, fontWeight: '800' },
  dayChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: COLORS.line }, dayChipActive: { backgroundColor: '#FDECEC', borderColor: COLORS.red }, dayChipText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' }, dayChipTextActive: { color: COLORS.red },
  twoCol: { flexDirection: 'row', gap: 10 }, col: { flex: 1 }, colLabel: { color: COLORS.navy, fontSize: 10, fontWeight: '900', letterSpacing: 1, marginBottom: 6 }, dangerBtn: { marginTop: 26, marginBottom: 6, alignItems: 'center', padding: 10 },
});
