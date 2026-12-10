import {placeName, type Place} from './memberApi';

export type BundleDetails = {
  code: string; company?: string; qty: number; used: number; left: number; status: string;
  validFrom: string; validTo: string; lastDrawDate: string; centres: Place[]; youArePrimary: boolean;
};
export type BundlePerson = {
  id?: string | number; code?: string; name: string; mobile?: string; email?: string;
  primary?: boolean; verified?: boolean; identityCheck?: {status?: string} | string | null;
};
export type BundlePass = {
  code: string; person: string; entryCode?: string; centre: Place; date: string; status: string;
  checkedInAt?: string | null; checkedIn?: boolean;
};
export type BundleActivity = {at: string; event: string; by: string; detail?: Record<string, unknown> | null};
export type DrawReceipt = {passes: Pick<BundlePass, 'person' | 'code' | 'entryCode'>[]; centre: Place; date: string};
const dayFormat = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', timeZone:'UTC'});
export function bundleDate(day: string) {
  const date = new Date(day + 'T12:00:00Z');
  return Number.isFinite(+date) ? dayFormat.format(date) : day;
}
export function statusWords(value: string) {
  return value.toLowerCase().replace(/[_-]/g, ' ').replace(/^./, c => c.toUpperCase());
}
export function passLabel(pass: BundlePass) {
  if (pass.checkedIn || pass.checkedInAt) return 'In';
  if (pass.status.toLowerCase() === 'issued') return 'Ready';
  if (pass.status.toLowerCase() === 'return_requested') return 'Return asked';
  return statusWords(pass.status);
}
export function activityLabel(item:BundleActivity) {
  const detail=item.detail;
  switch(item.event){
    case 'status-closed': return 'Closed the bundle';
    case 'passes-added': return typeof detail?.added==='number' ? 'Added '+detail.added+(detail.added===1?' pass':' passes')+
      (typeof detail.total==='number'?' · '+detail.total+' in the bundle':'') : 'Added passes';
    case 'primary-manager-set': return typeof detail?.name==='string' ? 'Set '+detail.name+' as primary manager' : 'Set the primary manager';
    case 'bundle-created': return 'Created the bundle'+(typeof detail?.qty==='number'?' with '+detail.qty+' passes':'');
    default: return statusWords(item.event);
  }
}
export function mayReturn(pass: BundlePass, today: string) {
  return pass.status.toLowerCase() === 'issued' && !pass.checkedIn && !pass.checkedInAt && pass.date >= today;
}
export function verification(person: BundlePerson) {
  const status = typeof person.identityCheck === 'string' ? person.identityCheck : person.identityCheck?.status;
  if (status) return status.toLowerCase() === 'verified' ? 'ID verified' : 'ID ' + statusWords(status).toLowerCase();
  if (typeof person.verified === 'boolean') return person.verified ? 'ID verified' : 'ID check due';
  return '';
}
export function sortedDays(passes: BundlePass[]) {
  const days = new Map<string, BundlePass[]>();
  for (const pass of passes) {
    if (!days.has(pass.date)) days.set(pass.date, []);
    days.get(pass.date)!.push(pass);
  }
  return days;
}
export const passDetail = (pass: BundlePass) => [pass.code, placeName(pass.centre)].filter(Boolean).join(' · ');
