import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSQLiteContext } from 'expo-sqlite';
import { router } from 'expo-router';
import { generate, validate } from '../engine/engine';
import { DHS_WEEK, type Demand, type Input, type Result, type SchoolClass, type Teacher } from '../engine/types';
import { sampleSchool } from '../engine/sample';
import { Logo } from '../components/Logo';
import { exportExcel, exportPdf } from '../export/shareExport';
import { fileSafe, type PdfScope } from '../export/timetableExport';

type AppData = { classes: SchoolClass[]; teachers: Teacher[]; demands: Demand[]; result: Result | null };
type Tab = 'Home' | 'Classes' | 'Teachers' | 'Subjects' | 'Timetable';
type FormKind = 'class' | 'teacher' | 'subject' | null;
const COLORS = { ink: '#17212B', muted: '#73808C', line: '#E7EBEF', paper: '#FFFFFF', bg: '#F6F7F9', teal: '#159B83', tealLight: '#E6F5F1', navy: '#172D40', orange: '#E99A3C', red: '#D95C5C' };
const EMPTY: AppData = { classes: [], teachers: [], demands: [], result: null };
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
const PERIODS = [9, 9, 9, 9, 5];

export default function Home() {
  const db = useSQLiteContext();
  const [data, setData] = useState<AppData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('Home');
  const [form, setForm] = useState<FormKind>(null);
  const [name, setName] = useState('');
  const [level, setLevel] = useState<'junior' | 'senior'>('junior');
  const [maxDay, setMaxDay] = useState('6');
  const [periods, setPeriods] = useState('3');
  const [doubles, setDoubles] = useState('0');
  const [room, setRoom] = useState('');
  const [pickedClasses, setPickedClasses] = useState<string[]>([]);
  const [pickedTeachers, setPickedTeachers] = useState<string[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastNotice, setLastNotice] = useState('');
  const [exporting, setExporting] = useState<'' | 'pdf' | 'xlsx'>('');

  useEffect(() => {
    let alive = true;
    db.getFirstAsync<{ payload: string }>('SELECT payload FROM app_state WHERE id = 1')
      .then(row => {
        if (!alive) return;
        if (row?.payload) {
          const saved = JSON.parse(row.payload);
          setData({ ...EMPTY, ...saved });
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

  const selectedClass = data.classes.find(c => c.id === classFilter) ?? data.classes[0];
  const currentResult = data.result;
  const placedCount = currentResult?.placements.length ?? 0;
  const openForm = (kind: FormKind) => {
    setForm(kind); setName(''); setLevel('junior'); setMaxDay('6'); setPeriods('3'); setDoubles('0'); setRoom('');
    setPickedClasses(kind === 'subject' && data.classes[0] ? [data.classes[0].id] : []);
    setPickedTeachers(kind === 'subject' && data.teachers[0] ? [data.teachers[0].id] : []);
  };

  const saveForm = async () => {
    const clean = name.trim();
    if (!clean) { Alert.alert('Add a name', 'Enter a name before saving.'); return; }
    if (form === 'class') {
      if (data.classes.some(c => c.name.toLowerCase() === clean.toLowerCase())) { Alert.alert('Already exists', 'A class with that name already exists.'); return; }
      const item: SchoolClass = { id: 'class-' + Date.now(), name: clean, level };
      await persist({ ...data, classes: [...data.classes, item], result: null });
    } else if (form === 'teacher') {
      const item: Teacher = { id: 'teacher-' + Date.now(), name: clean, maxPerDay: Math.max(1, Math.min(9, Number(maxDay) || 6)) };
      await persist({ ...data, teachers: [...data.teachers, item], result: null });
    } else if (form === 'subject') {
      if (!pickedClasses.length || !pickedTeachers.length) { Alert.alert('Choose resources', 'Select at least one class and one teacher.'); return; }
      const count = Math.max(1, Math.min(41, Number(periods) || 1));
      const item: Demand = { id: 'subject-' + Date.now(), subject: clean, classIds: pickedClasses, teacherIds: pickedTeachers, periodsPerWeek: count, doubles: Math.max(0, Math.min(Math.floor(count / 2), Number(doubles) || 0)), roomId: room.trim() || undefined };
      await persist({ ...data, demands: [...data.demands, item], result: null });
    }
    setForm(null);
  };

  const removeItem = (kind: 'class' | 'teacher' | 'subject', id: string) => {
    Alert.alert('Remove item?', 'This will also remove the related timetable setup.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => {
        if (kind === 'class') persist({ ...data, classes: data.classes.filter(x => x.id !== id), demands: data.demands.filter(x => !x.classIds.includes(id)), result: null });
        if (kind === 'teacher') persist({ ...data, teachers: data.teachers.filter(x => x.id !== id), demands: data.demands.filter(x => !x.teacherIds.includes(id)), result: null });
        if (kind === 'subject') persist({ ...data, demands: data.demands.filter(x => x.id !== id), result: null });
      } },
    ]);
  };

  const loadSample = () => {
    Alert.alert('Load sample school?', 'This replaces the current setup with a sample DHS timetable structure. You can edit it afterwards.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Load sample', onPress: () => {
        const sample = sampleSchool();
        persist({ classes: sample.classes, teachers: sample.teachers, demands: sample.demands, result: null });
        setLastNotice('Sample school structure loaded');
      } },
    ]);
  };

  const runGenerator = async () => {
    if (!data.classes.length || !data.teachers.length || !data.demands.length) {
      Alert.alert('Setup incomplete', 'Add classes, teachers and subject allocations before generating a timetable.'); return;
    }
    setBusy(true);
    setTimeout(async () => {
      try {
        const input: Input = { classes: data.classes, teachers: data.teachers, demands: data.demands, week: DHS_WEEK, seed: Date.now() % 100000 };
        const generated = generate(input);
        const problems = validate(input, generated);
        await persist({ ...data, result: generated });
        setLastNotice(problems.length ? problems.length + ' timetable checks need attention' : 'Timetable generated and checked');
        setTab('Timetable');
        if (problems.length) Alert.alert('Review needed', problems.slice(0, 5).join('\n'));
      } catch {
        Alert.alert('Could not generate', 'Check your allocations and try again.');
      } finally { setBusy(false); }
    }, 30);
  };

  const runExport = async (kind: 'pdf' | 'xlsx', scope?: PdfScope) => {
    if (!currentResult) return;
    setExporting(kind);
    try {
      const input: Input = { classes: data.classes, teachers: data.teachers, demands: data.demands, week: DHS_WEEK };
      const base = 'DHS-Timetable-' + new Date().toISOString().slice(0, 10);
      if (kind === 'xlsx') await exportExcel(input, currentResult, base);
      else if (scope) await exportPdf(input, currentResult, scope, scope.classIds.length === 1 && selectedClass ? base + '-' + fileSafe(selectedClass.name) : base);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'The file could not be created.');
    } finally { setExporting(''); }
  };
  const askPdfScope = () => {
    if (!selectedClass) return;
    Alert.alert('Export PDF', 'What should the PDF include?', [
      { text: 'This class only', onPress: () => runExport('pdf', { classIds: [selectedClass.id], includeTeachers: false }) },
      { text: 'Whole school', onPress: () => runExport('pdf', { classIds: data.classes.map(c => c.id), includeTeachers: true }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const clsName = (id: string) => data.classes.find(c => c.id === id)?.name ?? id;
  const teacherName = (id: string) => data.teachers.find(t => t.id === id)?.name ?? id;
  const teacherSubjects = (id: string) => Array.from(new Set(data.demands.filter(d => d.teacherIds.includes(id)).map(d => d.subject))).join(', ');
  const placementsForClass = useMemo(() => currentResult?.placements.filter(p => selectedClass && p.classIds.includes(selectedClass.id)) ?? [], [currentResult, selectedClass]);
  const periodCell = (day: number, period: number) => placementsForClass.find(p => p.day === day && period >= p.period && period < p.period + p.span);
  const togglePick = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);

  if (!loaded) return <View style={s.loading}><Logo size={58} /><ActivityIndicator color={COLORS.teal} style={{ marginTop: 18 }} /><Text style={s.muted}>Opening your timetable…</Text></View>;

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="dark-content" />
      <View style={s.topbar}>
        <View style={s.brand}><Logo size={38} /><View><Text style={s.brandTitle}>DHS TABLE</Text><Text style={s.brandSub}>DAMILAND HIGH SCHOOL</Text></View></View>
        <View style={s.headerActions}><View style={s.offline}><View style={s.dot} /><Text style={s.offlineText}>OFFLINE READY</Text></View><Pressable onPress={() => router.push('/about')}><Text style={s.aboutLink}>About</Text></Pressable></View>
      </View>
      <View style={s.tabs}>
        {(['Home', 'Classes', 'Teachers', 'Subjects', 'Timetable'] as Tab[]).map(item => (
          <Pressable key={item} onPress={() => setTab(item)} style={[s.tab, tab === item && s.tabActive]}><Text numberOfLines={1} style={[s.tabText, tab === item && s.tabTextActive]}>{item}</Text></Pressable>
        ))}
      </View>
      <ScrollView style={s.content} contentContainerStyle={s.contentInner} keyboardShouldPersistTaps="handled">
        {tab === 'Home' && <>
          <Text style={s.eyebrow}>SCHOOL OVERVIEW</Text>
          <Text style={s.heading}>Your timetable,{"\n"}under control.</Text>
          <Text style={s.intro}>Set up classes, assign teachers and generate a balanced weekly timetable.</Text>
          <View style={s.stats}>
            <Stat label="CLASSES" value={data.classes.length} />
            <Stat label="TEACHERS" value={data.teachers.length} />
            <Stat label="SUBJECTS" value={data.demands.length} />
          </View>
          <View style={s.card}>
            <View style={s.rowBetween}><Text style={s.cardTitle}>Timetable status</Text><Text style={s.smallMuted}>MON – FRI</Text></View>
            <View style={s.statusLine}><View style={[s.statusIcon, { backgroundColor: currentResult ? COLORS.tealLight : '#FFF3E5' }]}><Text style={{ color: currentResult ? COLORS.teal : COLORS.orange, fontSize: 19 }}>{currentResult ? '✓' : '○'}</Text></View><View style={{ flex: 1 }}><Text style={s.statusTitle}>{currentResult ? 'Timetable generated' : 'No timetable generated yet'}</Text><Text style={s.muted}>{currentResult ? placedCount + ' sessions placed · ' + (currentResult.unplaced.length ? currentResult.unplaced.length + ' need attention' : 'No clashes found') : 'Complete your setup to get started.'}</Text></View></View>
            <Pressable onPress={runGenerator} disabled={busy} style={s.primaryBtn}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{currentResult ? 'Regenerate timetable' : 'Generate timetable'}</Text>}</Pressable>
          </View>
          <Text style={s.sectionTitle}>GET STARTED</Text>
          <View style={s.actionGrid}>
            <Action title="Add classes" sub="Set up school groups" icon="01" onPress={() => openForm('class')} />
            <Action title="Add teachers" sub="Set staff availability" icon="02" onPress={() => openForm('teacher')} />
            <Action title="Add subjects" sub="Allocate weekly periods" icon="03" onPress={() => openForm('subject')} />
            <Action title="View timetable" sub="See class schedules" icon="04" onPress={() => setTab('Timetable')} />
          </View>
          <Pressable onPress={loadSample} style={s.sampleBtn}><Text style={s.sampleText}>Load DHS sample setup</Text><Text style={s.smallMuted}>Start with sample classes and subject allocations</Text></Pressable>
          {lastNotice ? <Text style={s.notice}>{lastNotice}</Text> : null}
        </>}
        {tab === 'Classes' && <Section title="Classes" subtitle="Manage the groups that need a timetable." count={data.classes.length} onAdd={() => openForm('class')}>
          {data.classes.map(item => <ListRow key={item.id} title={item.name} detail={item.level === 'junior' ? 'Junior school' : 'Senior school'} onDelete={() => removeItem('class', item.id)} />)}
          {!data.classes.length && <Empty text="No classes yet. Add your first class to begin." />}
        </Section>}
        {tab === 'Teachers' && <Section title="Teachers" subtitle="Manage staff and their daily teaching limits." count={data.teachers.length} onAdd={() => openForm('teacher')}>
          {data.teachers.map(item => <ListRow key={item.id} title={item.name} detail={teacherSubjects(item.id) || 'No subject assigned yet'} extra={item.maxPerDay + ' max periods per day'} onDelete={() => removeItem('teacher', item.id)} />)}
          {!data.teachers.length && <Empty text="No teachers yet. Add teachers before assigning subjects." />}
        </Section>}
        {tab === 'Subjects' && <Section title="Subject allocation" subtitle="Assign subjects to classes and teachers, then set weekly periods." count={data.demands.length} onAdd={() => openForm('subject')}>
          {data.demands.map(item => <ListRow key={item.id} title={item.subject} detail={item.periodsPerWeek + ' periods / week · ' + item.classIds.map(clsName).join(', ')} onDelete={() => removeItem('subject', item.id)} extra={item.teacherIds.map(teacherName).join(', ')} />)}
          {!data.demands.length && <Empty text="No subject allocations yet. Add a subject to get started." />}
        </Section>}
        {tab === 'Timetable' && <>
          <Text style={s.eyebrow}>WEEKLY SCHEDULE</Text><Text style={s.heading}>Class timetable</Text><Text style={s.intro}>Choose a class to view its generated weekly schedule.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 14 }}>
            {data.classes.map(c => <Pressable key={c.id} onPress={() => setClassFilter(c.id)} style={[s.filterChip, selectedClass?.id === c.id && s.filterChipActive]}><Text style={[s.filterText, selectedClass?.id === c.id && s.filterTextActive]}>{c.name}</Text></Pressable>)}
          </ScrollView>
          {currentResult && selectedClass ? <>
            <View style={s.exportRow}>
              <Pressable onPress={askPdfScope} disabled={!!exporting} style={[s.exportBtn, !!exporting && s.exportBtnOff]}>{exporting === 'pdf' ? <ActivityIndicator color={COLORS.navy} /> : <Text style={s.exportText}>Export PDF</Text>}</Pressable>
              <Pressable onPress={() => runExport('xlsx')} disabled={!!exporting} style={[s.exportBtn, !!exporting && s.exportBtnOff]}>{exporting === 'xlsx' ? <ActivityIndicator color={COLORS.navy} /> : <Text style={s.exportText}>Export Excel</Text>}</Pressable>
            </View>
            <View style={s.tableWrap}>
              <View style={s.tableHeader}><Text style={[s.dayHead, { width: 44 }]}>PER</Text>{DAYS.map(d => <Text key={d} style={s.dayHead}>{d}</Text>)}</View>
              {Array.from({ length: 9 }, (_, i) => i + 1).map(p => <View key={p} style={s.tableRow}><Text style={s.periodLabel}>{'P' + p}</Text>{DAYS.map((day, d) => {
                const active = p <= PERIODS[d]; const found = active ? periodCell(d, p) : undefined;
                return <View key={day} style={[s.tableCell, !active && s.tableCellBreak, found && s.tableCellFilled]}>{found && found.period === p ? <Text numberOfLines={2} style={s.cellSubject}>{found.subject}</Text> : null}{found && found.period === p && found.span === 2 ? <Text style={s.cellSub}>DOUBLE</Text> : null}</View>;
              })}</View>)}
            </View>
            <Text style={s.smallMuted}>Friday ends after period 5. Double periods do not cross break times.</Text>
            {currentResult.unplaced.length ? <View style={s.warning}><Text style={s.warningTitle}>{currentResult.unplaced.length} sessions could not be placed</Text><Text style={s.muted}>Review teacher availability, class capacity and room conflicts.</Text></View> : <View style={s.success}><Text style={s.successText}>✓ All sessions placed without clashes</Text></View>}
          </> : <Empty text="Generate a timetable first. Your class schedules will appear here." />}
        </>}
      </ScrollView>
      <Modal visible={!!form} animationType="slide" transparent onRequestClose={() => setForm(null)}>
        <View style={s.modalShade}><View style={s.modalCard}>
          <View style={s.rowBetween}><Text style={s.modalTitle}>{form === 'class' ? 'Add a class' : form === 'teacher' ? 'Add a teacher' : 'Add subject allocation'}</Text><Pressable onPress={() => setForm(null)}><Text style={s.close}>✕</Text></Pressable></View>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={s.fieldLabel}>{form === 'class' ? 'CLASS NAME' : form === 'teacher' ? 'TEACHER NAME' : 'SUBJECT NAME'}</Text>
            <TextInput value={name} onChangeText={setName} placeholder={form === 'class' ? 'e.g. JSS 1 Emerald' : form === 'teacher' ? 'e.g. Mrs. Adebayo' : 'e.g. Mathematics'} placeholderTextColor="#9AA4AD" style={s.input} />
            {form === 'class' && <><Text style={s.fieldLabel}>SCHOOL LEVEL</Text><View style={s.choiceRow}><Choice label="Junior" active={level === 'junior'} onPress={() => setLevel('junior')} /><Choice label="Senior" active={level === 'senior'} onPress={() => setLevel('senior')} /></View></>}
            {form === 'teacher' && <><Text style={s.fieldLabel}>MAX PERIODS PER DAY</Text><TextInput value={maxDay} onChangeText={setMaxDay} keyboardType="number-pad" style={s.input} /></>}
            {form === 'subject' && <>
              <Text style={s.fieldLabel}>PERIODS PER WEEK</Text><TextInput value={periods} onChangeText={setPeriods} keyboardType="number-pad" style={s.input} />
              <Text style={s.fieldLabel}>DOUBLE SESSIONS</Text><TextInput value={doubles} onChangeText={setDoubles} keyboardType="number-pad" style={s.input} /><Text style={s.fieldLabel}>ROOM OR LAB (OPTIONAL)</Text><TextInput value={room} onChangeText={setRoom} placeholder="e.g. Physics Lab" placeholderTextColor="#9AA4AD" style={s.input} />
              <Text style={s.fieldLabel}>CLASSES</Text>
              {data.classes.map(c => <PickRow key={c.id} label={c.name} active={pickedClasses.includes(c.id)} onPress={() => togglePick(pickedClasses, setPickedClasses, c.id)} />)}
              <Text style={s.fieldLabel}>TEACHERS</Text>
              {data.teachers.map(t => <PickRow key={t.id} label={t.name} active={pickedTeachers.includes(t.id)} onPress={() => togglePick(pickedTeachers, setPickedTeachers, t.id)} />)}
            </>}
          </ScrollView>
          <Pressable onPress={saveForm} style={s.primaryBtn}><Text style={s.primaryText}>Save {form === 'subject' ? 'allocation' : form}</Text></Pressable>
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
function Section({ title, subtitle, count, onAdd, children }: { title: string; subtitle: string; count: number; onAdd: () => void; children: React.ReactNode }) {
  return <><Text style={s.eyebrow}>SETUP</Text><View style={s.rowBetween}><Text style={s.heading}>{title}</Text><View style={s.countPill}><Text style={s.countText}>{count}</Text></View></View><Text style={s.intro}>{subtitle}</Text><Pressable onPress={onAdd} style={s.addBtn}><Text style={s.addText}>＋ Add new</Text></Pressable><View style={{ gap: 9, marginTop: 14 }}>{children}</View></>;
}
function ListRow({ title, detail, extra, onDelete }: { title: string; detail: string; extra?: string; onDelete: () => void }) {
  return <View style={s.listRow}><View style={{ flex: 1 }}><Text style={s.listTitle}>{title}</Text><Text style={s.listDetail}>{detail}</Text>{extra ? <Text style={s.smallMuted}>{extra}</Text> : null}</View><Pressable onPress={onDelete} hitSlop={10} style={s.delete}><Text style={s.deleteText}>Remove</Text></Pressable></View>;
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
  sampleBtn: { backgroundColor: COLORS.tealLight, borderRadius: 14, padding: 15, marginTop: 17 }, sampleText: { color: COLORS.teal, fontWeight: '800', fontSize: 12, marginBottom: 4 }, notice: { color: COLORS.teal, fontSize: 11, marginTop: 12 },
  countPill: { backgroundColor: COLORS.tealLight, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6 }, countText: { color: COLORS.teal, fontWeight: '900' }, addBtn: { alignSelf: 'flex-start', borderWidth: 1, borderColor: COLORS.teal, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 }, addText: { color: COLORS.teal, fontWeight: '800', fontSize: 12 },
  listRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.paper, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 14, gap: 10 }, listTitle: { color: COLORS.ink, fontWeight: '800', fontSize: 13 }, listDetail: { color: COLORS.muted, fontSize: 11, marginTop: 4 }, delete: { padding: 8 }, deleteText: { color: COLORS.red, fontSize: 10, fontWeight: '800' },
  empty: { backgroundColor: COLORS.paper, borderRadius: 16, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: COLORS.line, borderStyle: 'dashed' }, emptyMark: { color: COLORS.teal, fontSize: 25, marginBottom: 8 }, emptyText: { color: COLORS.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  filterChip: { borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: '#EDEFF2' }, filterChipActive: { backgroundColor: COLORS.teal }, filterText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' }, filterTextActive: { color: '#fff' },
  tableWrap: { backgroundColor: COLORS.paper, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.line, marginBottom: 12 }, tableHeader: { flexDirection: 'row', backgroundColor: COLORS.navy, paddingVertical: 12, alignItems: 'center' }, dayHead: { flex: 1, color: '#fff', fontSize: 8, fontWeight: '900', textAlign: 'center' }, tableRow: { flexDirection: 'row', minHeight: 49, borderBottomWidth: 1, borderColor: COLORS.line }, periodLabel: { width: 44, textAlign: 'center', textAlignVertical: 'center', color: COLORS.muted, fontSize: 9, fontWeight: '800' }, tableCell: { flex: 1, borderLeftWidth: 1, borderColor: COLORS.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, backgroundColor: '#fff' }, tableCellBreak: { backgroundColor: '#F0F2F4' }, tableCellFilled: { backgroundColor: '#E8F5F1' }, cellSubject: { color: COLORS.navy, fontSize: 8, fontWeight: '800', textAlign: 'center' }, cellSub: { color: COLORS.teal, fontSize: 6, fontWeight: '900', marginTop: 2 }, warning: { backgroundColor: '#FFF3E5', borderRadius: 12, padding: 13, marginTop: 14 }, warningTitle: { color: '#9C641F', fontWeight: '800', fontSize: 12, marginBottom: 4 }, success: { backgroundColor: COLORS.tealLight, borderRadius: 12, padding: 13, marginTop: 14 }, successText: { color: COLORS.teal, fontWeight: '800', fontSize: 12 },
  exportRow: { flexDirection: 'row', gap: 10, marginBottom: 12 }, exportBtn: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: COLORS.navy, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper }, exportBtnOff: { opacity: .5 }, exportText: { color: COLORS.navy, fontWeight: '800', fontSize: 12 },
  modalShade: { flex: 1, backgroundColor: 'rgba(15,25,35,.42)', justifyContent: 'flex-end' }, modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, maxHeight: '92%' }, modalTitle: { color: COLORS.ink, fontSize: 19, fontWeight: '900' }, close: { color: COLORS.muted, fontSize: 20, padding: 5 }, fieldLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '900', letterSpacing: 1.2, marginTop: 17, marginBottom: 8 }, input: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: COLORS.ink, fontSize: 14 }, choiceRow: { flexDirection: 'row', gap: 8 }, choice: { padding: 12, borderRadius: 11, borderWidth: 1, borderColor: COLORS.line, flex: 1, alignItems: 'center' }, choiceActive: { backgroundColor: COLORS.tealLight, borderColor: COLORS.teal }, choiceText: { color: COLORS.muted, fontWeight: '700' }, choiceTextActive: { color: COLORS.teal }, pickRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderColor: COLORS.line }, pickLabel: { color: COLORS.ink, fontSize: 12, fontWeight: '600' }, check: { width: 21, height: 21, borderRadius: 7, borderWidth: 1, borderColor: COLORS.line, alignItems: 'center', justifyContent: 'center' }, checkActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal }, checkMark: { color: '#fff', fontWeight: '900', fontSize: 12 },
});
