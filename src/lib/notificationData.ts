import { request } from './memberApi';

export type NotificationId = string | number;
export type MemberNotice = {
  id: NotificationId; kind?:string; type?:string; title?: string; body?: string; comment?:string; statusText?:string;
  at?: string; read: boolean; ref?:{kind:string;code:string} | null;
};
export type NotificationPage = {notifications: MemberNotice[]; unread: number; more: boolean};
export type NotificationRead = {all: true} | {ids: NotificationId[]};

export function isTicketUpdate(notice:Pick<MemberNotice,'kind'|'type'>){
  return [notice.kind,notice.type].some(value=>value==='ticket_updated' || value==='ticket.updated');
}

export function ticketNoticeStatus(notice:MemberNotice){
  if(notice.statusText?.trim())return notice.statusText;
  const prefix=notice.ref?.kind==='ticket'?'Request '+notice.ref.code+':':'';
  return prefix && notice.title?.startsWith(prefix)?notice.title.slice(prefix.length).trim():'';
}

function unreadCount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('We could not confirm the unread count.');
  return value;
}

export async function getNotifications(limit: 1 | 50, signal: AbortSignal, before?: NotificationId) {
  const cursor = before === undefined ? '' : '&before=' + encodeURIComponent(String(before));
  const data = await request<NotificationPage>('/notifications?limit=' + limit + cursor, {signal});
  if (!Array.isArray(data?.notifications) || typeof data.more !== 'boolean' ||
      data.notifications.some(n => !n || !(Number.isSafeInteger(n.id) || (typeof n.id === 'string' && n.id.trim())) ||
        (isTicketUpdate(n) ? ![n.comment,n.body,n.title,n.statusText].some(text=>typeof text==='string' && text.trim()) :
          typeof n.title !== 'string' || typeof n.body !== 'string') ||
        [n.comment,n.body,n.title,n.statusText].some(text=>text!=null && typeof text!=='string') || typeof n.read !== 'boolean' ||
        (n.at != null && typeof n.at !== 'string'))) {
    throw new Error('We could not confirm the notification list.');
  }
  unreadCount(data.unread);
  return data;
}

export async function allNotifications(signal:AbortSignal){
  const rows=new Map<string,MemberNotice>();
  const cursors=new Set<string>();
  let before:NotificationId|undefined;
  let unread=0;

  for(;;){
    const page=await getNotifications(50,signal,before);
    if(before===undefined)unread=page.unread;
    for(const notice of page.notifications){
      const id=String(notice.id);
      rows.set(id,notice);
    }
    if(!page.more)break;
    before=page.notifications.at(-1)?.id;
    if(before===undefined || cursors.has(String(before)))throw new Error('Older notifications could not be loaded.');
    cursors.add(String(before));
  }
  const notifications=[...rows.values()];
  return {notifications,unread};
}

export async function markNotificationsRead(which: NotificationRead, signal: AbortSignal) {
  const data = await request<{unread: number}>('/notifications/read', {method: 'POST', body: which, signal});
  return unreadCount(data?.unread);
}

const calendar = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric'});
const clock = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});

export function memberTimestamp(value: string) {
  const local = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(value);
  return Date.parse(local ? value.replace(' ', 'T') + '+05:30' : value);
}
export function noticeTime(value?: string, now = Date.now()) {
  if (!value) return '';
  const date = new Date(memberTimestamp(value));
  if (!Number.isFinite(date.getTime())) return value;
  const age = now - date.getTime();
  if (age >= 0 && age < 60_000) return 'Just now';
  const day = calendar.format(date);
  const label = day === calendar.format(now) ? 'Today' : day === calendar.format(now - 86_400_000) ? 'Yesterday' : day;
  return label + ', ' + clock.format(date);
}
