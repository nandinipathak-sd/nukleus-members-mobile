import { BrandLoader } from './Brand';
import { useEffect, useState } from 'react';
import {
  Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getDashboardEvents, getDashboardPasses, getDashboardRooms, type DashboardVisit,
} from '../lib/homeData';
import { MemberApiError, type MemberAccount } from '../lib/memberApi';
import HomeIcon from './HomeIcon';

export type HomeDestination = 'rooms' | 'passes' | 'events' | 'help';
type Catalog = Awaited<ReturnType<typeof getDashboardRooms>>;
type Props = {
  account: MemberAccount;
  onExpired: () => void;
  onLocked?: () => void;
  rooms?: Catalog;
  passes?: DashboardVisit[];
};

const shortcuts = {
  rooms: { label: 'Book a room', title: 'Meeting rooms', color: '#244ADE', tileColor: '#1D4ED8', hint: 'Browse rooms at your centre' },
  passes: { label: 'Guest pass', title: 'Your upcoming passes', color: '#00AFD0', tileColor: '#00ADD8', hint: 'View upcoming passes' },
  events: { label: 'Events', title: 'Events', color: '#117D76', tileColor: '#0F766E', hint: 'Browse upcoming events' },
  help: { label: 'Get help', title: 'Help at your centre', color: '#8257C9', tileColor: '#7C5AC7', hint: 'View reception guidance' },
};
const homeSections: HomeDestination[] = ['rooms', 'passes', 'events', 'help'];
const bundleSections: HomeDestination[] = ['passes', 'events'];
const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function labelFor(section: HomeDestination, account: MemberAccount) {
  if (section === 'passes' && account.kind === 'personal') return 'Day pass';
  if (section === 'passes' && account.kind === 'bundle') return 'Team passes';
  return shortcuts[section].label;
}

function titleFor(section: HomeDestination, account: MemberAccount) {
  return section === 'passes' && account.kind === 'bundle' ? 'Team passes' : shortcuts[section].title;
}

function ShortcutIcon({ section, tile = false }: { section: HomeDestination; tile?: boolean }) {
  const { color, tileColor } = shortcuts[section];
  return <View style={[styles.icon, tile && styles.tileIcon, { backgroundColor: tile ? tileColor : color }]}>
    <HomeIcon name={tile && section === 'passes' ? 'passCard' : section} color="white" size={tile ? 20 : 18} />
  </View>;
}

function visitDate(date: string) {
  if (!date) return '';
  const value = new Date(date + 'T12:00:00Z');
  return Number.isNaN(value.getTime()) ? date : day.format(value);
}

type SheetRow = { id: string; title: string; detail: string };
type SheetContent = { rows: SheetRow[]; scope: string; empty: string };

function roomContent(catalog: Catalog): SheetContent {
  return {
    scope: catalog.centre, empty: 'No meeting rooms are listed for this centre.',
    rows: catalog.rooms.map(room => ({
      id: room.code, title: room.name,
      detail: room.capacity === null ? '' : room.capacity + (room.capacity === 1 ? ' seat' : ' seats'),
    })),
  };
}

function visitContent(visits: DashboardVisit[], section: 'passes' | 'events', account: MemberAccount): SheetContent {
  const isPass = section === 'passes';
  return {
    scope: isPass ? (account.kind === 'bundle' ? account.name : 'Passes linked to your member profile.') : '',
    empty: isPass ? 'No upcoming passes.' : 'No upcoming events are listed.',
    rows: visits.map(visit => ({
      id: visit.code, title: visit.title,
      detail: [visitDate(visit.date), visit.centre, visit.detail].filter(Boolean).join(' · '),
    })),
  };
}

type DestinationProps = Props & { section: HomeDestination };

function DestinationRows({ section, account, rooms, passes, onExpired, onLocked }: DestinationProps) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<SheetContent | { error: string } | null>(null);
  const suppliedRooms = section === 'rooms' ? rooms : undefined;
  const suppliedPasses = section === 'passes' ? passes : undefined;

  useEffect(() => {
    if (section === 'help' || suppliedRooms !== undefined || suppliedPasses !== undefined) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function load(): Promise<SheetContent> {
      if (section === 'rooms') return roomContent(await getDashboardRooms(account, signal));
      if (section === 'passes') return visitContent(await getDashboardPasses(account, signal), 'passes', account);
      return visitContent(await getDashboardEvents(account, signal), 'events', account);
    }
    load().then(content => {
      if (!signal.aborted) setResult(content);
    }).catch((err: unknown) => {
      if (signal.aborted) return;
      if (err instanceof MemberApiError) {
        if (err.code === 'NOT_SIGNED_IN') { onExpired(); return; }
        if (err.code === 'PASSWORD_NEEDED' && account.kind === 'company' && onLocked) { onLocked(); return; }
      }
      setResult({ error: err instanceof Error ? err.message : 'Could not load this list. Please try again.' });
    });
    return () => controller.abort();
  }, [account, section, attempt, suppliedRooms, suppliedPasses, onExpired, onLocked]);

  let content = result;
  if (suppliedRooms) content = roomContent(suppliedRooms);
  if (suppliedPasses) content = visitContent(suppliedPasses, 'passes', account);
  if (section === 'help') return <>
    <Text style={styles.rowTitle}>{account.centre ? 'Reception · ' + account.centre : 'Reception'}</Text>
    <Text style={styles.detail}>Speak with reception about access, facilities or seating. If you already have a ticket, share its number.</Text>
  </>;
  if (content === null) return <BrandLoader accessibilityLabel={'Loading ' + titleFor(section, account)} style={styles.loader} />;
  if ('error' in content) return <>
    <Text accessibilityRole="alert" style={styles.detail}>{content.error}</Text>
    <Pressable accessibilityRole="button" onPress={() => { setResult(null); setAttempt(n => n + 1); }}
      style={({ pressed }) => [styles.retry, pressed && styles.pressed]}><Text style={styles.buttonText}>Try again</Text></Pressable>
  </>;
  return <>
    {content.scope ? <Text style={styles.scope}>{content.scope}</Text> : null}
    {!content.rows.length && <Text style={styles.detail}>{content.empty}</Text>}
    {content.rows.map((row, index) => <View key={row.id} style={[styles.listRow, index > 0 && styles.separator]}>
      <Text style={styles.rowTitle}>{row.title}</Text>
      {row.detail ? <Text style={styles.detail}>{row.detail}</Text> : null}
    </View>)}
  </>;
}

export function HomeDestinationContent(props: DestinationProps) {
  return <View style={styles.pageCard}>
    <View style={styles.pageHeader}>
      <ShortcutIcon section={props.section} />
      <Text accessibilityRole="header" style={styles.title}>{titleFor(props.section, props.account)}</Text>
    </View>
    <DestinationRows key={[props.account.kind, props.account.id, props.section].join(':')} {...props} />
  </View>;
}

function ShortcutSheet({ onClose, ...props }: DestinationProps & { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.overlay}>
      <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View accessibilityViewIsModal onAccessibilityEscape={onClose}
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.grip} />
        <View style={styles.sheetHeader}>
          <ShortcutIcon section={props.section} />
          <Text accessibilityRole="header" style={styles.title}>{titleFor(props.section, props.account)}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <Text style={styles.buttonText}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}><DestinationRows {...props} /></ScrollView>
      </View>
    </View>
  </Modal>;
}

export default function HomeShortcuts({ onNavigate, ...props }: Props & { onNavigate?: (section: HomeDestination) => void }) {
  const { account } = props;
  const { width } = useWindowDimensions();
  const accountKey = account.kind + ':' + account.id;
  const [selection, setSelection] = useState<{ accountKey: string; section: HomeDestination } | null>(null);
  const sections = account.kind === 'bundle' ? bundleSections : homeSections;
  return <View style={[styles.grid, width < 360 && styles.narrowGrid]}>
    {sections.map(section => <Pressable key={section} accessibilityRole="button" accessibilityLabel={labelFor(section, account)}
      accessibilityHint={shortcuts[section].hint} onPress={() => {
        if ((section !== 'passes' || account.kind === 'company') && onNavigate) onNavigate(section);
        else setSelection({ accountKey, section });
      }}
      style={({ pressed }) => [styles.tile, pressed && styles.activeTile]}>
      <ShortcutIcon section={section} tile />
      <Text style={styles.tileText}>{labelFor(section, account)}</Text>
    </Pressable>)}
    {selection?.accountKey === accountKey &&
      <ShortcutSheet key={accountKey + selection.section} {...props} section={selection.section} onClose={() => setSelection(null)} />}
  </View>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', alignItems: 'stretch', marginHorizontal: -4, gap: 6 },
  narrowGrid: { gap: 4 },
  tile: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 104,
    paddingHorizontal: 2, paddingVertical: 16, borderRadius: 16, backgroundColor: '#FFFFFF',
    boxShadow: '0 2px 4px rgba(16, 39, 59, 0.06)' },
  tileText: { textAlign: 'center', fontSize: 13, lineHeight: 18, fontWeight: '700', color: '#111B2B' },
  activeTile: { backgroundColor: '#F2F6F8' },
  pressed: { opacity: 0.72 },
  icon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tileIcon: { width: 36, height: 36 },
  pageCard: { backgroundColor: '#FFFFFF', borderRadius: 19, padding: 16, gap: 5 },
  pageHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(14, 30, 46, 0.47)' },
  sheet: { width: '100%', maxWidth: 590, maxHeight: '85%', borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#FFFFFF' },
  grip: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#D5DFE6', marginTop: 10, alignSelf: 'center' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingVertical: 12 },
  title: { flex: 1, color: '#10273B', fontSize: 19, fontWeight: '800', letterSpacing: -0.4 },
  close: { paddingHorizontal: 6, minHeight: 44, justifyContent: 'center' }, buttonText: { fontSize: 14, fontWeight: '700', color: '#006E81' },
  body: { flexGrow: 0, flexShrink: 1 }, bodyContent: { paddingHorizontal: 20, paddingBottom: 12, gap: 5 },
  loader: { padding: 18 }, scope: { color: '#526776', fontSize: 13, marginBottom: 4 },
  listRow: { paddingVertical: 9, gap: 3 }, separator: { borderTopColor: '#E3E9EE', borderTopWidth: 1 },
  rowTitle: { color: '#142D42', fontWeight: '700', fontSize: 15 }, detail: { color: '#506577', fontSize: 14, lineHeight: 21 },
  retry: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
});
