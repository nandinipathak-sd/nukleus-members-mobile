import { getMemberData, placeName, type Place } from './memberApi';

export type EventItem = {
  code: string; title: string; date: string; time?: string; centre?: Place; room?: Place;
  start?:number;mins?:number;description?: string; price?: number; priceWithGst?: number; free?: boolean; placesLeft?: number;
  audience?: string; full?: boolean; whyNot?: string; mayJoin?: boolean; myTicket?: string;
};
export type EventTicket = {
  code: string; status: string; entryCode?: string; event: EventItem; cancellable?: boolean;
  cancelBy?: string; paid?: boolean | number;
};
function validEvent(event?: EventItem) {
  return !!event?.code && !!event.title && typeof event.date === 'string' &&
    Number.isFinite(Date.parse(event.date + 'T12:00:00Z'));
}
export async function eventList(signal: AbortSignal) {
  const result = await getMemberData<{events: EventItem[]}>('/events', signal);
  if (!Array.isArray(result?.events) || !result.events.every(validEvent)) throw new Error('Events could not be loaded.');
  return result.events;
}
export async function ticketList(signal?:AbortSignal) {
  const result = await getMemberData<{when: string; tickets: EventTicket[]}>('/event-tickets?when=upcoming', signal);
  if (result?.when !== 'upcoming' || !Array.isArray(result.tickets) ||
    !result.tickets.every(t => t?.code && t.status && validEvent(t.event))) throw new Error('Tickets could not be loaded.');
  return result.tickets.filter(t=>t.status==='upcoming');
}
export async function eventDetail(code: string, signal: AbortSignal) {
  const result = await getMemberData<EventItem>('/events/' + encodeURIComponent(code), signal);
  if (!validEvent(result) || result.code !== code) throw new Error('Event details could not be loaded.');
  return result;
}
export const eventPlace = (e: EventItem) => [e.time, placeName(e.centre)].filter(Boolean).join(' · ');
export const money = (amount: number) => '₹' + amount.toLocaleString('en-IN', {maximumFractionDigits: 2});
export const amountKnown = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
