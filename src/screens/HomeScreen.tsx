import { useEffectEvent, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  BackHandler, KeyboardAvoidingView, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import BalanceCard from '../components/BalanceCard';
import {ScreenLoader} from '../components/ScreenLoader';
import { BrandLoader, BrandMark } from '../components/Brand';
import HomeIcon from '../components/HomeIcon';
import HomeNotifications from '../components/HomeNotifications';
import BookingDetails, { canCancelBooking } from '../components/BookingDetails';
import GuestPass from '../components/GuestPass';
import {isArchivedBundle} from '../lib/memberApi';
import BundleDashboard from '../components/BundleDashboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CompanyRoomBooking from '../components/CompanyRoomBooking';
import MemberEvents from '../components/MemberEvents';
import MemberHelp, { OpenRequests, SharedChecks } from '../components/MemberHelp';
import WorkspaceSwitch from '../components/WorkspaceSwitch';
import { CentreGuide, HomeSection } from '../components/HomeSections';
import MemberProfilePanel from '../components/MemberProfilePanel';
import HomeShortcuts, { HomeDestinationContent, type HomeDestination } from '../components/HomeShortcuts';
import { getDashboardPasses, getDashboardRooms, getUpcomingEventTickets } from '../lib/homeData';
import {
  dateInKolkata, getCompanyCredits, getHomeBookings, getProfile, MemberApiError, unlockCompany,
  type DashboardRoomCatalogue, type HomeBooking, type MemberAccount, type MemberProfile,
} from '../lib/memberApi';

const navy = '#10273B';
const teal = '#006E81';
const muted = '#516677';
const visitWeekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const visitMonth = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });

// Some IMS centre labels end with a list of floors. Keep named qualifiers such as (BKT).
function shortCentre(centre: string) {
  return centre.replace(/\s+\((?:G|B\d+|\d+)(?:\s*,\s*(?:G|B\d+|\d+))+\)$/i, '').trim() || centre;
}
const expiryDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
type Tab = 'home' | 'rooms' | 'passes' | 'events' | 'help' | 'profile';
const accountKey = (account: MemberAccount) => account.kind + ':' + account.id;
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Please try again.';

function Action({ label, onPress, disabled = false, onDark = false }: {
  label: string; onPress: () => void; disabled?: boolean; onDark?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.action, onDark && styles.darkAction, (pressed || disabled) && styles.faded]}>
    <Text style={[styles.actionText, onDark && styles.darkActionText]}>{label}</Text>
  </Pressable>;
}

function useHomeResource<T>(load: (signal: AbortSignal) => Promise<T>, onError: (err: unknown) => void, enabled = true, refreshFor?: MemberAccount) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ data });
    }).catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setResult({ error: errorText(err) });
      onError(err);
    });
    return () => controller.abort();
  }, [load, retry, onError, enabled, refreshFor]);
  return { ...result, retry: () => { setResult({}); setRetry(n => n + 1); } };
}

function bookingTime(start: number) {
  const minutes = ((start % 1440) + 1440) % 1440;
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

type Visit = HomeBooking & { kind: 'Room' | 'Pass' | 'Event'; detail?: string };

function BookingRow({ booking, first, open }: { booking: Visit; first: boolean; open:(cancel:boolean)=>void }) {
  const [expanded, setExpanded] = useState(false);
  const day = new Date(booking.date + 'T12:00:00Z');
  const validDay = Number.isFinite(day.getTime());
  const time = booking.start === null ? '' : bookingTime(booking.start) +
    (booking.mins === null ? '' : '–' + bookingTime(booking.start + booking.mins));
  const when = [validDay ? visitWeekday.format(day) : booking.date, booking.kind === 'Pass' ? booking.detail : time || booking.detail].filter(Boolean).join(' · ');
  const centre = shortCentre(booking.centre);
  const abridged = centre !== booking.centre;
  const title = booking.kind === 'Room' ? booking.title.replace(/_+/g, ' ') : booking.title;
  const status = booking.status.replaceAll('_', ' ');
  const visitLabel = !status || status.toLowerCase() === 'upcoming' ? booking.kind : status;
  const tag = booking.kind === 'Event' ? '1 ticket' : booking.kind === 'Room' ? status : visitLabel;
  const Content = booking.kind === 'Room' ? Pressable : View;
  return <View style={[styles.visitRow, !first && styles.visitDivider]}>
    <Content style={{flex:1, flexDirection:'row',alignItems:'center',gap:10}} {...(booking.kind==='Room' ? {accessibilityRole:'button' as const,accessibilityLabel:'View booking '+title,onPress:()=>open(false)} : {})}>
    <View style={styles.visitDate} accessibilityLabel={booking.date}>
      {validDay ? <><Text style={styles.dateMonth}>{visitMonth.format(day).toUpperCase()}</Text>
        <Text style={styles.dateNumber}>{day.getUTCDate()}</Text></> : <HomeIcon name="calendar" size={18}/>}
    </View>
    <View style={styles.visitCopy}>
      <View style={styles.visitHeading}>
        <Text style={styles.visitTitle}>{title}</Text>
        {booking.kind!=='Room' && <View style={[styles.visitTag, booking.kind === 'Event' && styles.eventTag]}>
          <Text style={[styles.tagText, booking.kind === 'Event' && styles.eventTagText]}>{tag.charAt(0).toUpperCase() + tag.slice(1)}</Text>
        </View>}
      </View>
      {when ? <Text style={styles.visitTime}>{when}</Text> : null}
      {abridged && booking.kind!=='Room' ? <Pressable accessibilityRole="button" accessibilityLabel={'Centre details, ' + booking.centre}
        accessibilityState={{ expanded }} aria-expanded={expanded} hitSlop={4} onPress={() => setExpanded(!expanded)} style={styles.centreLine}>
        <Text style={styles.visitLocation}>{expanded ? booking.centre : centre}</Text>
        <View style={expanded ? styles.arrowUp : styles.pillArrow}><HomeIcon name="chevron" size={10} color={muted}/></View>
      </Pressable> : centre ? <Text style={styles.visitLocation}>{centre}</Text> : null}
    </View>
    </Content>
    {booking.kind==='Room' && <View style={styles.roomBadges}>
      <Pressable accessibilityRole="button" accessibilityLabel={'View booking '+title} onPress={()=>open(false)} style={styles.roomBadge}>
        <Text style={styles.tagText}>{tag.charAt(0).toUpperCase()+tag.slice(1)}</Text>
      </Pressable>
      {canCancelBooking(booking) && <Pressable accessibilityRole="button" accessibilityLabel={'Cancel '+title} hitSlop={4}
        onPress={()=>open(true)} style={[styles.roomBadge,styles.cancelBadge]}>
        <Text accessible={false} importantForAccessibility="no" style={[styles.tagText,styles.badgeSizer]}>Upcoming</Text>
        <View pointerEvents="none" style={styles.badgeOverlay}><Text style={[styles.tagText,styles.cancelText]}>Cancel</Text></View>
      </Pressable>}
    </View>}
  </View>;
}

type Hero = { count: number; caption: string; catalogue?: DashboardRoomCatalogue };

function Dashboard({ account, onExpired, onLocked, onError, onNavigate, helpRefresh }: {
  helpRefresh: number;
  account: MemberAccount; onExpired: () => void; onLocked: () => void; onError: (error: unknown) => void;
  onNavigate: (destination: HomeDestination) => void;
}) {
  const router=useRouter();
  const loadHero = useCallback(async (signal: AbortSignal): Promise<Hero> => {
    if (account.kind === 'company') {
      const balance = await getCompanyCredits(account, signal);
      const expiry = new Date(dateInKolkata().slice(0, 7) + '-01T00:00:00Z');
      expiry.setUTCMonth(expiry.getUTCMonth() + 1);
      return {
        count: balance.left,
        caption: `${balance.used} used of ${balance.allowance}, as authorised by Nukleus. They lapse on ${expiryDay.format(expiry)}; unused credits do not carry over.`,
      };
    }
    const catalogue = await getDashboardRooms(account, signal);
    return { count: catalogue.rooms.length, caption: shortCentre(catalogue.centre || account.centre || 'Your centre'), catalogue };
  }, [account]);
  const hero = useHomeResource(loadHero, onError);
  const loadBookings = useCallback((signal: AbortSignal) => getHomeBookings(account, signal), [account]);
  const loadPasses = useCallback((signal: AbortSignal) => getDashboardPasses(account, signal), [account]);
  const bookings = useHomeResource(loadBookings, onError);
  const passes = useHomeResource(loadPasses, onError);
  const tickets = useHomeResource(getUpcomingEventTickets, onError, true, account);
  const [detail,setDetail]=useState<{code:string;cancel:boolean}>();
  const [showAll, setShowAll] = useState(false);
  const sources = [
    { kind: 'Room', label: 'room bookings', result: bookings },
    { kind: 'Pass', label: 'passes', result: passes },
    { kind: 'Event', label: 'event tickets', result: tickets },
  ] as const;
  const visits: Visit[] = sources.flatMap(({ kind, result }) => (result.data ?? []).map(row => ({ ...row, kind })));
  visits.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? -1) - (b.start ?? -1));
  const loading = sources.some(({ result }) => !result.data && !result.error);
  const complete = sources.every(({ result }) => result.data);
  const showsCredits = account.kind === 'company';
  const heroTitle = showsCredits ? 'Meeting room credits left this month' : 'Meeting rooms listed';
  if(!hero.data && !hero.error && sources.every(({result})=>!result.data && !result.error))
    return <ScreenLoader label="Loading your workspace"/>;
  return <>
    <BalanceCard title={heroTitle} compact={!showsCredits} value={hero.data?.count} detail={hero.data?.caption}>
      {!hero.data && (hero.error ? <>
        <Text accessibilityRole="alert" style={[styles.heroCaption,showsCredits && styles.creditCaption]}>{hero.error}</Text>
        <Action label="Try again" onDark onPress={hero.retry}/>
      </> : <BrandLoader accessibilityLabel={'Loading ' + heroTitle} style={styles.spinner}/>)}
    </BalanceCard>
    {detail && <BookingDetails code={detail.code} directCancel={detail.cancel} onClose={()=>setDetail(undefined)} onError={onError}
      onChanged={()=>{bookings.retry();hero.retry();}}/>}
    <HomeShortcuts account={account} onExpired={onExpired} onLocked={onLocked} onNavigate={onNavigate} rooms={hero.data?.catalogue} passes={passes.data}/>
      <HomeSection title="Coming up" note={complete ? String(visits.length) : undefined}>
        {(showAll ? visits : visits.slice(0, 3)).map((visit, index) =>
          <BookingRow key={visit.kind + visit.code} first={index === 0} booking={visit} open={cancel=>setDetail({code:visit.code,cancel})}/>)}
        {visits.length > 3 && <Action label={showAll ? 'Show fewer' : 'Show all ' + visits.length + ' visits'} onPress={() => setShowAll(!showAll)}/>}
        {loading && <BrandLoader accessibilityLabel="Loading upcoming visits" style={styles.spinner}/>}
        {complete && !visits.length && <Text style={styles.detail}>No upcoming bookings, passes or event tickets.</Text>}
        {sources.map(({ kind, label, result }) => result.error ? <View key={kind}>
          <Text accessibilityRole="alert" style={styles.error}>{'Couldn’t load ' + label + '. ' + result.error}</Text>
          <Action label={'Retry ' + label} onPress={result.retry}/>
        </View> : null)}
      </HomeSection>
      <CentreGuide floorDetails={account.kind==='company' && <SharedChecks home client={account.id} onError={onError}/>}
        requestDetails={account.kind==='company' && <OpenRequests refreshVersion={helpRefresh} client={account.id} centre={account.centre} onError={onError} open={ticket=>router.setParams({tab:'help',ticket})}/>}/>
  </>;
}

function WorkspaceContent({ member,memberName,account, tab, onNavigate, onExpired, onProfileChanged, onUnlock, helpRefresh }: {
  helpRefresh: number;
  tab: Exclude<Tab, 'profile'>; onNavigate: (destination: HomeDestination) => void;
  member:string; memberName:string; account: MemberAccount; onExpired: () => void; onProfileChanged: (profile: MemberProfile) => void;
  onUnlock: (password: string) => Promise<MemberProfile>;
}) {
  const [needsUnlock, setNeedsUnlock] = useState(false);
  const params=useLocalSearchParams<{ticket?:string}>();
  const router=useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const handleError = useCallback((err: unknown) => {
    if (!(err instanceof MemberApiError)) return;
    if (err.code === 'NOT_SIGNED_IN') onExpired();
    if (err.code === 'PASSWORD_NEEDED' && account.kind === 'company') setNeedsUnlock(true);
  }, [account.kind, onExpired]);
  const onLocked = useCallback(() => setNeedsUnlock(true), []);
  async function unlock() {
    if (pending.current || !password) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const updated = await onUnlock(password);
      if (!active.current) return;
      setPassword('');
      const company = updated.accounts.find(item => accountKey(item) === accountKey(account));
      if (company?.requiresPassword) setError('Your company account is still locked. Check with your centre.');
      setNeedsUnlock(false);
      onProfileChanged(updated);
    } catch (err) {
      if (active.current) { setError(errorText(err)); handleError(err); }
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }
  if (account.requiresPassword || needsUnlock) return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.sectionTitle}>Unlock company account</Text>
    <Text style={styles.detail}>Enter your member password to see this workspace.</Text>
    <Text style={styles.label}>Password</Text>
    <TextInput accessibilityLabel="Member password" secureTextEntry autoComplete="current-password"
      autoCapitalize="none" autoCorrect={false} editable={!busy} value={password}
      onChangeText={setPassword} onSubmitEditing={unlock} returnKeyType="go" style={styles.input}/>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || !password }} disabled={busy || !password}
      onPress={unlock} style={({ pressed }) => [styles.unlock, (pressed || busy || !password) && styles.faded]}>
      <Text style={styles.unlockText}>{busy ? 'Unlocking…' : 'Unlock account'}</Text>
    </Pressable>
  </View>;
  if (account.kind==='bundle' && (tab==='home' || tab==='passes')) return <BundleDashboard account={account} onError={handleError} refreshVersion={helpRefresh}/>;
  if (tab === 'rooms') return <CompanyRoomBooking memberName={memberName} memberId={member} account={account} onError={handleError}/>;
  if (tab === 'events') return <MemberEvents member={member} onExpired={onExpired} key={accountKey(account)} account={account} onError={handleError}/>;
  if (tab === 'help') return <MemberHelp refreshVersion={helpRefresh} account={account} onError={handleError} initialRef={params.ticket} clearRef={()=>router.setParams({ticket:''})}/>;
  if (tab !== 'home') return <HomeDestinationContent section={tab} account={account} onExpired={onExpired} onLocked={onLocked}/>;
  return <Dashboard helpRefresh={helpRefresh} account={account} onExpired={onExpired} onLocked={onLocked} onError={handleError} onNavigate={onNavigate}/>;
}

const homeTabs = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'rooms', label: 'Book', icon: 'calendar' },
  { key: 'events', label: 'Events', icon: 'events' },
  { key: 'help', label: 'Ticket', icon: 'help' },
  { key: 'profile', label: 'Profile', icon: 'profile' },
] as const;
const bundleTabs = [
  { key: 'home', label: 'Team passes', icon: 'passCard' }, {key:'rooms',label:'Rooms',icon:'calendar'}, homeTabs[2], homeTabs[4],
] as const;
const personalTabs = [
  {key:'home',label:'Day pass',icon:'passCard'},
  {key:'rooms',label:'Rooms',icon:'rooms'},homeTabs[2],homeTabs[3],homeTabs[4],
] as const;

type HomeProps = {
  profile: MemberProfile; onProfileChanged: (profile: MemberProfile) => void;
  onSignOut: () => Promise<void>; onExpired: () => void;
};

export default function HomeScreen({ profile, onProfileChanged, onSignOut, onExpired }: HomeProps) {
  const [showBadge, setShowBadge] = useState<boolean>();
  const [badgeSaving, setBadgeSaving] = useState(false);
  const [badgeError, setBadgeError] = useState('');
  const badgePending = useRef(false);
  const badgeKey = 'nukleus:show-notification-badge';
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(badgeKey).then(value => { if (active) setShowBadge(value !== 'off'); })
      .catch(() => { if (active) {setShowBadge(true); setBadgeError('Could not read the saved preference.');} });
    return () => { active = false; };
  }, []);
  async function saveBadge(enabled: boolean) {
    if (badgePending.current || showBadge === undefined) return;
    badgePending.current = true;
    setBadgeSaving(true);
    setBadgeError('');
    try {
      await AsyncStorage.setItem(badgeKey, enabled ? 'on' : 'off');
      setShowBadge(enabled);
    } catch { setBadgeError('Could not save this preference. Please try again.'); }
    finally { badgePending.current = false; setBadgeSaving(false); }
  }
  const [selection, setSelection] = useState('');
  const [switching, setSwitching] = useState(false);
  const [helpRefresh,setHelpRefresh]=useState(0);
  const [busy, setBusy] = useState<'refresh' | 'logout' | 'unlock' | null>(null);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const workspaces=profile.accounts.filter(item=>!isArchivedBundle(item));
  const account = workspaces.find(item => accountKey(item) === selection) ?? workspaces[0];
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const tabs = account?.kind === 'bundle' ? bundleTabs : account?.kind==='personal' ? personalTabs : account ? homeTabs : [homeTabs[0], homeTabs[4]];
  const guestPass = params.tab === 'passes' && account?.kind === 'company' && !account.requiresPassword;
  const tab: Tab = guestPass ? 'passes' : params.tab==='help' && account ? 'help' : tabs.find(item => item.key === params.tab)?.key ?? 'home';
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const names = profile.member.name.trim().split(/\s+/).filter(Boolean);
  const initials = (names.length > 1 ? names[0][0] + names[names.length - 1][0] : names[0]?.slice(0, 2) || 'M').toUpperCase();
  const centreName = shortCentre(account?.centre || '');
  const sameName = account?.name.toLowerCase() === names[0]?.toLowerCase();
  const workspaceLabel = account?.kind==='bundle' ? account.name+' · '+(account.role==='primary-manager'?'Primary bundle manager':'Bundle manager') :
    account ? [sameName && centreName ? '' : account.name, centreName].filter(Boolean).join(' · ') : profile.member.email;
  const canSwitch = !!account && workspaces.length > 1;
  const history=useRef<{account:string;tabs:Tab[]}>({account:'',tabs:[]});
  const workspace=account?accountKey(account):'';
  const moveTo = useCallback((destination: Tab) => {
    setSwitching(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
    router.setParams({ tab: destination,ticket:'' });
  }, [router]);
  function selectTab(destination:Tab){
    if(history.current.account!==workspace)history.current={account:workspace,tabs:[]};
    if(destination!==tab)history.current.tabs.push(tab);
    moveTo(destination);
  }
  function goBack(){
    const previous=history.current.account===workspace?history.current.tabs.pop():undefined;
    if(previous===undefined && tab==='home')return false;
    moveTo(previous ?? 'home');return true;
  }
  const hardwareBack=useEffectEvent(goBack);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', ()=>hardwareBack());
    return () => sub.remove();
  }, []);
  async function unlock(password: string) {
    if (inFlight.current) throw new Error('Please wait for the current request to finish.');
    inFlight.current = true;
    setBusy('unlock');
    setSwitching(false);
    try {
      return await unlockCompany(password);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }
  async function run(action: 'refresh' | 'logout') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(action);
    setError('');
    try {
      if (action === 'logout') await onSignOut();
      else {setHelpRefresh(n=>n+1);onProfileChanged(await getProfile());}
    } catch (err) {
      if (err instanceof MemberApiError && err.code === 'NOT_SIGNED_IN') onExpired();
      else setError(errorText(err));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }
  async function openTeamPasses(){
    if(inFlight.current)throw new Error('A profile update is in progress. Try again in a moment.');
    inFlight.current=true;
    setBusy('refresh');
    try {
      const updated=await getProfile();
      if(updated.member.id!==profile.member.id){onExpired();return false;}
      onProfileChanged(updated);
      const linked=updated.accounts.filter(item=>item.kind==='bundle' && !isArchivedBundle(item));
      if(linked.length===1){setSelection(accountKey(linked[0]));selectTab('home');}
      else if(linked.length>1)setSwitching(true);
      else if(updated.accounts.some(isArchivedBundle)){selectTab('profile');return true;}
      return linked.length>0;
    } finally {inFlight.current=false;setBusy(null);}
  }
  const memberIdentity = (
    <View style={styles.identity}>
      {names[0] && <Text accessibilityRole="header" numberOfLines={1} style={styles.memberName}>{names[0]}</Text>}
      {canSwitch ? <Pressable accessibilityRole="button" accessibilityLabel="Switch workspace"
        accessibilityValue={{ text: [account.name, account.centre].filter(Boolean).join(' · ') }}
        disabled={!!busy} onPress={() => setSwitching(true)} hitSlop={4} style={styles.workspaceLink}>
        <Text numberOfLines={1} style={styles.subtitle}>{workspaceLabel}</Text>
        <View style={styles.pillArrow}><HomeIcon name="chevron" size={11} color={teal}/></View>
      </Pressable> : <Text numberOfLines={1} style={styles.subtitle}>{workspaceLabel}</Text>}
    </View>
  );
  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={styles.header}>
      <View style={styles.headerInner}>
        <View style={styles.headerStart}>
          <BrandMark size={36}/>
          {memberIdentity}
        </View>
        <HomeNotifications key={profile.member.id} profile={profile} showBadge={showBadge === true} onExpired={onExpired} onTicket={ticket=>router.setParams({tab:'help',ticket})}/>
        <Pressable accessibilityRole="button" accessibilityLabel="Open profile" hitSlop={3} onPress={() => selectTab('profile')} style={styles.avatar}>
          <Text style={styles.initials}>{initials}</Text>
        </Pressable>
      </View>
    </View>
    <ScrollView ref={scroll} style={styles.scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}
      refreshControl={<RefreshControl refreshing={busy === 'refresh'} onRefresh={() => void run('refresh')} colors={[teal]} tintColor={teal}/>}>
      <View style={styles.column}>
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        {(guestPass || (account?.kind==='personal' && tab==='home')) && account ? <GuestPass onRoom={()=>selectTab('rooms')} key={accountKey(account)} memberId={profile.member.id} holder={account.kind==='personal'?profile.member:undefined} account={account} onBack={goBack} onExpired={onExpired} onOpenBundle={openTeamPasses}/> :
        tab === 'profile' ? <MemberProfilePanel key={profile.member.id} profile={profile} account={account}
          showBadge={showBadge === true} badgeDisabled={badgeSaving || showBadge === undefined} badgeError={badgeError} onBadgeChange={saveBadge}
          initials={initials} busy={!!busy} onUpdated={onProfileChanged} onExpired={onExpired}
          onSelect={item => { setSelection(accountKey(item)); selectTab('home'); }}
          onSwitch={() => setSwitching(true)} onSignOut={() => void run('logout')}/> : account ? <WorkspaceContent helpRefresh={helpRefresh} memberName={profile.member.name} member={profile.member.id} key={profile.member.id + '/' + accountKey(account)} account={account}
          tab={tab} onNavigate={selectTab} onExpired={onExpired} onProfileChanged={onProfileChanged} onUnlock={unlock}/>
        : profile.accounts.some(isArchivedBundle) ? <Action label="View pass history in Profile" onPress={()=>selectTab('profile')}/> : <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>No linked workspace</Text>
          <Text style={styles.detail}>Contact reception to link a workspace to your membership.</Text>
          <Action label="Refresh" disabled={!!busy} onPress={() => void run('refresh')}/>
        </View>}
      </View>
    </ScrollView>
    <View style={styles.nav}>
      <View accessibilityRole="tablist" style={styles.navInner}>{tabs.map(item => {
        const active = tab === item.key || (guestPass && item.key === 'home');
        const color = active ? '#0084A6' : '#536882';
        return <Pressable key={item.key} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: active }} aria-selected={active}
          onPress={() => selectTab(item.key)} style={({ pressed }) => [styles.navItem, pressed && styles.faded]}>
          <HomeIcon name={item.icon} color={color} size={19}/><Text style={[styles.navLabel, { color }]}>{item.label}</Text>
        </Pressable>;
      })}</View>
    </View>
    {switching && account && <WorkspaceSwitch accounts={workspaces} current={account}
      onSelect={item => { setSelection(accountKey(item)); selectTab('home'); }} onClose={() => setSwitching(false)}/>}
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F7F8' },
  header: { alignItems: 'center', backgroundColor: '#FFFFFF', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E3E9ED' },
  headerInner: { width: '100%', maxWidth: 600, minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 9 },
  headerStart: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  identity: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  memberName: { color: '#10273B', fontWeight: '700', fontSize: 22, lineHeight: 28, letterSpacing: -0.7 },
  subtitle: { color: '#416377', fontSize: 13, lineHeight: 19, flexShrink: 1, fontWeight: '500' },
  workspaceLink: { alignSelf: 'flex-start', maxWidth: '100%', minHeight: 25, flexDirection: 'row', alignItems: 'center', gap: 5 },
  pillArrow: { transform: [{ rotate: '90deg' }] },
  arrowUp: { transform: [{ rotate: '-90deg' }] },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#D9EEF1', borderWidth: 1, borderColor: '#C5E2E6', justifyContent: 'center', alignItems: 'center' },
  initials: { color: '#145865', fontWeight: '700', fontSize: 14 },
  scroller: { flex: 1 },
  scroll: { flexGrow: 1, alignItems: 'center' },
  column: { width: '100%', maxWidth: 600, paddingHorizontal: 16, paddingTop: 15, paddingBottom: 24, gap: 14 },
  creditCaption: { fontSize: 16, lineHeight: 25 },
  heroCaption: { color: '#C2DDFA', fontSize: 13, lineHeight: 16, fontWeight: '400' },
  card: { alignItems: 'stretch', backgroundColor: 'white', borderRadius: 18, padding: 17, gap: 9 },
  sectionTitle: { color: navy, fontSize: 17, fontWeight: '700' },
  nav: { backgroundColor: 'white', borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#DBE3ED', alignItems: 'center' },
  navInner: { width: '100%', maxWidth: 600, flexDirection: 'row', minHeight: 62 },
  navItem: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 3 },
  navLabel: { fontSize: 11, fontWeight: '500', textAlign: 'center' },
  action: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 12 },
  darkAction: { backgroundColor: '#203E52' },
  actionText: { color: teal, fontWeight: '700', fontSize: 14 }, darkActionText: { color: '#EEFEFF' },
  faded: { opacity: 0.55 }, spinner: { alignSelf: 'flex-start', marginVertical: 6 },
  error: { color: '#A73038', fontSize: 14, lineHeight: 21 }, detail: { color: muted, fontSize: 14, lineHeight: 21 },
  visitRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 15 },
  visitDivider: { borderTopWidth: 1, borderColor: '#DEE6EB' },
  visitDate: { minWidth: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderRadius: 10, backgroundColor: '#EAF2F3' },
  dateMonth: { fontSize: 10, lineHeight: 14, fontWeight: '700', color: '#41616C', letterSpacing: 0.65 },
  dateNumber: { fontSize: 21, lineHeight: 24, fontWeight: '700', color: '#143B47' },
  visitCopy: { flex: 1, minWidth: 0, gap: 2 },
  visitHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' },
  visitTitle: { flex: 1, minWidth: 0, color: '#0D1A2B', fontSize: 17, lineHeight: 23, fontWeight: '800' },
  roomBadges:{flexDirection:'row',alignItems:'center',gap:5},
  roomBadge:{alignItems:'center',justifyContent:'center',backgroundColor:'#CDE7EB',paddingHorizontal:7,paddingVertical:2,borderRadius:6},
  badgeSizer:{opacity:0},badgeOverlay:{...StyleSheet.absoluteFill,alignItems:'center',justifyContent:'center'},
  cancelBadge:{backgroundColor:'#F6CBD4'},cancelText:{color:'#88132E'},
  visitTag: { maxWidth: '36%', backgroundColor: '#CDE7EB', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  eventTag: { backgroundColor: '#DFD3F2' },
  tagText: { color: '#164E5A', fontSize: 11, lineHeight: 16, fontWeight: '600' }, eventTagText: { color: '#503078' },
  visitTime: { color: '#2E4859', fontSize: 13, lineHeight: 18, fontWeight: '500' },
  centreLine: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 20 },
  visitLocation: { color: '#526B78', fontSize: 12, lineHeight: 17, flexShrink: 1 },
  label: { fontSize: 14, color: navy, fontWeight: '600', marginTop: 4 },
  input: { fontSize: 16, paddingVertical: 12, paddingHorizontal: 14, minHeight: 49, borderWidth: 1, borderColor: '#AABDC3', borderRadius: 12, color: navy },
  unlock: { minHeight: 48, borderRadius: 12, backgroundColor: teal, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  unlockText: { color: 'white', fontWeight: '700', fontSize: 16 },
});
