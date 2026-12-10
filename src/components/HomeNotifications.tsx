import {CenteredLoader} from './ScreenLoader';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { memberMessage, MemberApiError, type MemberProfile } from '../lib/memberApi';
import {
  allNotifications, getNotifications, markNotificationsRead, noticeTime, isTicketUpdate, ticketNoticeStatus, type MemberNotice, type NotificationId,
} from '../lib/notificationData';
import HomeIcon from './HomeIcon';

type Props = {profile: MemberProfile; onExpired: () => void; showBadge: boolean;onTicket:(ref:string)=>void};
type Feed = {rows: MemberNotice[]};

function sessionExpired(error: unknown) {
  return error instanceof MemberApiError && error.code === 'NOT_SIGNED_IN';
}

function NoticeRow({notice, busy, onRead}: {notice: MemberNotice; busy: boolean; onRead: () => void}) {
  const update=isTicketUpdate(notice) && !!(notice.comment?.trim() || notice.statusText?.trim());
  const title = update ? notice.comment?.trim() || notice.body?.trim() || notice.title || 'Request update' :
    memberMessage(notice.title || notice.body,'Account update');
  const detail=update?[notice.ref?.kind==='ticket' && notice.ref.code,ticketNoticeStatus(notice)].filter(Boolean).join(' · '):
    notice.body && notice.body!==title ? memberMessage(notice.body,'There is an update to your account.') : '';
  const time = noticeTime(notice.at);
  const contents = <>
    <View style={[styles.rowIcon, !notice.read && styles.newIcon]}>
      <HomeIcon name="bell" size={16} color={notice.read ? '#657487' : '#008EA8'}/>
    </View>
    <View style={styles.copy}>
      <View style={styles.titleLine}>
        <Text style={[styles.rowTitle, !notice.read && styles.newTitle]}>{title}</Text>
        <Text style={[styles.status, !notice.read && styles.newStatus]}>{notice.read ? 'Read' : 'Unread'}</Text>
      </View>
      {!!detail && <Text style={styles.body}>{detail}</Text>}
      {time ? <Text style={styles.time}>{time}</Text> : null}
    </View>
  </>;
  if (notice.read && notice.ref?.kind!=='ticket') return <View style={styles.row}>{contents}</View>;
  return <Pressable accessibilityRole="button" accessibilityHint="Marks this notification as read"
    disabled={busy} onPress={onRead} style={({pressed}) => [styles.row, styles.newRow, pressed && styles.pressed]}>
    {contents}
  </Pressable>;
}

function NotificationSheet({email, unread, onCount, onClose, onExpired,onTicket}: {
   email: string; unread?: number; onCount: (n: number) => void; onClose: () => void; onExpired: () => void;onTicket:(ref:string)=>void;
}) {
  const insets = useSafeAreaInsets();
  const [feed, setFeed] = useState<Feed>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const operation = useRef<AbortController | null>(null);
  const background = useRef<AbortController | null>(null);
  const latest = useRef<{id?: NotificationId; unread: number} | null>(null);

  const load = useCallback(async () => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    try {
      const page = await allNotifications(controller.signal);
      if (controller.signal.aborted) return;
      setError('');
      onCount(page.unread);
      latest.current = {id:page.notifications[0]?.id, unread:page.unread};
      setFeed({rows:page.notifications});
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (sessionExpired(failure)) onExpired();
      else {
        
        setError(failure instanceof Error ? failure.message : 'Could not load notifications.');
      }
    } finally {
      if (!controller.signal.aborted) { operation.current = null; setBusy(false); }
    }
  }, [onCount, onExpired]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    async function refresh() {
      if (operation.current || background.current) return;
      const controller = new AbortController();
      background.current = controller;
      try {
        const head = await getNotifications(1, controller.signal);
        if (controller.signal.aborted) return;
        if (latest.current && head.notifications[0]?.id === latest.current.id && head.unread === latest.current.unread) return;
        const page = await allNotifications(controller.signal);
        if (controller.signal.aborted) return;
        latest.current = {id:page.notifications[0]?.id, unread:page.unread};
        setFeed({rows:page.notifications});
        onCount(page.unread);
        setError('');
      } catch (failure) {
        if (!controller.signal.aborted && sessionExpired(failure)) onExpired();
      } finally {
        if (background.current === controller) background.current = null;
      }
    }
    const resume = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 15_000);
    return () => {
      active = false;
      clearInterval(timer);
      resume.remove();
      background.current?.abort();
      background.current = null;
      operation.current?.abort();
      operation.current = null;
    };
  }, [load, onCount, onExpired]);

  function fetchPage() {
    if (operation.current) return;
    background.current?.abort();
    setBusy(true);
    setError('');
    void load();
  }

  async function read(id?: NotificationId) {
    if (operation.current) return;
    background.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError('');
    try {
      const remaining=await markNotificationsRead(id===undefined ? {all:true} : {ids:[id]},controller.signal);
      if(controller.signal.aborted)return;
      const updated=feed?.rows.map(n=>id===undefined || n.id===id?{...n,read:true}:n) ?? [];
      latest.current = {id:updated[0]?.id, unread:remaining};
      onCount(remaining);
      setFeed({rows:updated});
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (sessionExpired(failure)) onExpired();
      else setError(failure instanceof Error ? failure.message : 'Could not update notifications.');
    } finally {
      if (!controller.signal.aborted) { operation.current = null; setBusy(false); }
    }
  }

  return <Modal transparent visible animationType="fade" onRequestClose={onClose}>
    <View accessibilityViewIsModal onAccessibilityEscape={onClose} style={styles.overlay}>
      <Pressable onPress={onClose} accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill}/>
      <View style={[styles.sheet, {paddingBottom: Math.max(16, insets.bottom)}]}>
        <View style={styles.grip}/>
        <View style={styles.headingBar}>
          <Text accessibilityRole="header" style={styles.heading}>Notifications</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close notifications" hitSlop={8} onPress={onClose} style={styles.close}>
            <Text style={styles.closeText}>×</Text>
          </Pressable>
        </View>
        {email ? <Text style={styles.caption}>In-app notifications for {email}.</Text> : null}
        {error ? <View style={styles.feedback}>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => fetchPage()}><Text style={styles.link}>Try again</Text></Pressable>
        </View> : null}
        {feed && <FlatList data={feed.rows} keyExtractor={item => String(item.id)} style={styles.list}
          renderItem={({item}) => <NoticeRow notice={item} busy={busy} onRead={async() => {
            if(!item.read)await read(item.id);
            if(item.ref?.kind==='ticket' && typeof item.ref.code==='string' && item.ref.code){onClose();onTicket(item.ref.code);}
          }}/>}
          ListEmptyComponent={<Text style={styles.empty}>You have no notifications yet.</Text>}
          />}
        {feed && <Pressable accessibilityRole="button" disabled={busy || !unread} accessibilityState={{disabled: busy || !unread}}
          onPress={() => void read()} style={({pressed}) => [styles.markAll, pressed && styles.pressed]}>
          <Text style={[styles.markText, !unread && styles.muted]}>Mark all as read</Text>
        </Pressable>}
      </View>
      {busy && !feed && <CenteredLoader label="Loading notifications"/>}
    </View>
  </Modal>;
}

export default function HomeNotifications({profile, onExpired, showBadge,onTicket}: Props) {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState<number>();

  useEffect(() => {
    if (open) return;
    let activeRequest: AbortController | undefined;
    async function refresh() {
      activeRequest?.abort();
      const controller = new AbortController();
      activeRequest = controller;
      try {
        const page = await getNotifications(1,controller.signal);
        if (!controller.signal.aborted) setUnread(page.unread);
      } catch (error) {
        if (!controller.signal.aborted && sessionExpired(error)) onExpired();
      }
    }
    void refresh();
    const active = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    const interval = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 180_000);
    return () => { activeRequest?.abort(); active.remove(); clearInterval(interval); };
  }, [profile.member.id,open, onExpired]);

  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={!showBadge || unread === undefined ? 'Notifications' : 'Notifications, ' + unread + ' unread'}
      hitSlop={4} onPress={() => setOpen(true)} style={({pressed}) => [styles.bell, pressed && styles.pressed]}>
      <HomeIcon name="bell" size={18} color="#112139"/>
      {showBadge && !!unread && <View pointerEvents="none" style={styles.badge}>
        <Text allowFontScaling={false} style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
      </View>}
    </Pressable>
    {open && <NotificationSheet email={profile.member.email} unread={unread} onCount={setUnread} onExpired={onExpired} onTicket={onTicket} onClose={() => setOpen(false)}/>}
  </>;
}

const styles = StyleSheet.create({
  bell: {width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCE4ED'},
  badge: {position: 'absolute', top: -4, right: -4, minWidth: 17, height: 17, paddingHorizontal: 3, borderWidth: 1, borderColor: '#FFFFFF', borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DC2635'},
  badgeText: {color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '700'},
  overlay: {flex: 1, backgroundColor: 'rgba(13,26,44,0.48)', justifyContent: 'flex-end', alignItems: 'center'},
  sheet: {width: '100%', maxWidth: 460, maxHeight: '88%', paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#FFFFFF', borderTopLeftRadius: 22, borderTopRightRadius: 22},
  grip: {alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#E1E7EE', marginBottom: 9},
  headingBar: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  heading: {fontSize: 20, fontWeight: '700', color: '#122035'},
  close: {height: 32, width: 32, alignItems: 'center', justifyContent: 'center'},
  closeText: {fontSize: 25, color: '#63758A', lineHeight: 27},
  caption: {color: '#54687D', marginBottom: 12, fontSize: 13},
  list: {flexGrow: 0, flexShrink: 1, borderColor: '#E2E8EF', borderWidth: 1, borderRadius: 16},
  row: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#DDE5ED'},
  newRow: {backgroundColor: '#F0FAFD'},
  rowIcon: {height: 34, width: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EDF0F3'},
  newIcon: {backgroundColor: '#D9F4F9'},
  copy: {flex: 1},
  titleLine: {flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6},
  rowTitle: {flex: 1, color: '#203249', fontSize: 14, fontWeight: '500'},
  newTitle: {fontWeight: '700'},
  status: {fontSize: 11, color: '#53657A'},
  newStatus: {color: '#006A80', fontWeight: '700'},
  body: {color: '#354A60', fontSize: 13, lineHeight: 18, marginTop: 3},
  time: {color: '#586C81', fontSize: 12, marginTop: 3},
  empty: {padding: 16, color: '#4E6175', fontSize: 14},
  feedback: {marginVertical: 12, gap: 8},
  error: {color: '#952E26', fontSize: 13},
  link: {color: '#086E91', fontWeight: '600', paddingVertical: 6, fontSize: 13},
  older: {alignItems: 'center', padding: 8},
  markAll: {marginTop: 10, minHeight: 47, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#DAE4EF', borderRadius: 14},
  markText: {fontSize: 15, fontWeight: '700', color: '#122035'},
  muted: {color: '#677889'},
  pressed: {opacity: 0.7},
});
