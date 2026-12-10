import {ticketList} from './memberEvents';
import { dateInKolkata, getMemberData, placeName, type HomeBooking, type MemberAccount, type Place } from './memberApi';

import {workspacePasses} from './passWorkspace';
export { getDashboardRooms, type DashboardRoomCatalogue } from './memberApi';

export type DashboardVisit = HomeBooking & {detail: string};

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim();
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function integerOrNull(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function chronological(rows: DashboardVisit[]) {
  return rows.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? 0) - (b.start ?? 0));
}

type Pass = {
  code: string; date: string; status: string; centre?: Place;
  source?: string; person?: string; checkedInAt?: string | null; checkedIn?: boolean;
};

export async function getDashboardPasses(account: MemberAccount, signal?: AbortSignal): Promise<DashboardVisit[]> {
  const bundle = account.kind === 'bundle';
  const today = dateInKolkata();
  // The general history belongs to the signed-in member. Only the bundle endpoint identifies a workspace.
  const path = bundle ? '/bundles/' + encodeURIComponent(account.id) + '/passes?from=' + today : '/passes?when=upcoming';
  const data = await getMemberData<{when?: string; passes: Pass[]}>(path, signal);
  if (!Array.isArray(data?.passes) || (!bundle && data.when !== 'upcoming') ||
      data.passes.some(pass => !nonempty(pass?.code) || !validDate(pass.date) || !nonempty(pass.status))) {
    throw new Error('We could not confirm your upcoming passes.');
  }
  const upcoming = data.passes.filter(pass => bundle
    ? pass.status.toLowerCase() === 'issued' && pass.date >= today && !pass.checkedInAt && !pass.checkedIn
    : pass.status.toLowerCase() === 'upcoming');
  const visible=bundle?upcoming:await workspacePasses(upcoming,account);
  return chronological(visible.map(pass => ({
    code: pass.code, title: bundle || pass.source === 'bundle' ? 'Bundle pass' : 'Day pass',
    date: pass.date, centre: placeName(pass.centre), status: pass.status, start: null, mins: null,
    detail: nonempty(pass.person) ? pass.person : '',
  })));
}

type MemberEvent = {
  code: string; title: string; centre?: Place; date: string;
  start?: number; mins?: number; time?: string; status?: string; full?: boolean; free?: boolean;
};

function validEvent(event: MemberEvent | undefined) {
  return nonempty(event?.code) && nonempty(event?.title) && validDate(event?.date);
}

function eventTime(event: MemberEvent) {
  if (nonempty(event.time)) return event.time;
  const start = integerOrNull(event.start);
  if (start === null || start >= 1440) return '';
  const mins = integerOrNull(event.mins);
  const clock = (value: number) => [Math.floor(value / 60), value % 60].map(part => String(part).padStart(2, '0')).join(':');
  return mins && start + mins <= 1440 ? clock(start) + '–' + clock(start + mins) : clock(start);
}

function eventVisit(event: MemberEvent): DashboardVisit {
  return {
    code: event.code, title: event.title, date: event.date, centre: placeName(event.centre),
    start: integerOrNull(event.start), mins: integerOrNull(event.mins),
    status: nonempty(event.status) ? event.status : '',
    detail: [eventTime(event), event.free === true ? 'Free' : '', event.full === true ? 'Full' : '']
      .filter(Boolean).join(' · '),
  };
}

// The same member-visible event catalogue is available in both company and personal workspaces.
export async function getDashboardEvents(_account: MemberAccount, signal?: AbortSignal): Promise<DashboardVisit[]> {
  const data = await getMemberData<{events: MemberEvent[]}>('/events', signal);
  if (!Array.isArray(data?.events) || !data.events.every(validEvent)) {
    throw new Error('The event list could not be loaded.');
  }
  return chronological(data.events.map(eventVisit));
}

export async function getUpcomingEventTickets(signal:AbortSignal): Promise<DashboardVisit[]> {
  const tickets=await ticketList(signal);
  return chronological(tickets.map(ticket => ({
    ...eventVisit(ticket.event), code: ticket.code, status: ticket.status,
    detail: eventTime(ticket.event),
  })));
}
