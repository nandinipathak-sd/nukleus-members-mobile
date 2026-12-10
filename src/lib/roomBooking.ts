import { memberMessage, asMinutes, dateInKolkata, request, type Catalogue, type Room } from './memberApi';

export function timeLabel(min: number) {
  return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
}

export function durationLabel(min: number) {
  const hours = Math.floor(min / 60);
  const minutes = min % 60;
  return [hours ? hours + 'h' : '', minutes ? minutes + 'm' : ''].filter(Boolean).join(' ');
}

const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function operatingSlots(catalogue: Catalogue, now: Date) {
  const today = dateInKolkata(now);
  if (!catalogue.centre || catalogue.date < today) return [];
  const opening = asMinutes(catalogue.centre.open);
  const closing = asMinutes(catalogue.centre.close);
  if (!Number.isInteger(opening) || !Number.isInteger(closing) || opening < 0 || closing > 1440) return [];
  const start = catalogue.date === today ? Math.max(opening, asMinutes(indiaClock.format(now))) : opening;
  const rounded = Math.ceil(start / 15) * 15;
  return Array.from(
    { length: Math.max(0, Math.floor((closing - rounded) / 15)) },
    (_, index) => rounded + 15 * index,
  );
}

export function slotFits(room: Room, start: number, mins: number, closing: number) {
  return (
    start + mins <= closing &&
    !room.busy.some((slot) => start < slot.start + slot.mins && slot.start < start + mins)
  );
}

export function attendeeError(row:{name:string;mobile:string}) {
  if(!row.mobile.trim())return '';
  if(!row.name.trim())return 'Enter a name for this mobile number.';
  return /^\+?\d{10,15}$/.test(row.mobile.replace(/[\s()-]/g,''))?'':'Enter a mobile number with 10 to 15 digits.';
}

export function guestList(rows: readonly { name: string; mobile: string }[]) {
  const guests: { name: string; mobile?: string }[] = [];
  for (const [index, row] of rows.entries()) {
    const name = row.name.trim();
    const mobile = row.mobile.trim().replace(/[\s()-]/g, '');
    if (!name && !row.mobile.trim()) continue;
    const issue=attendeeError(row);
    if(issue)throw new Error('Person '+(index+1)+': '+issue);
    guests.push(mobile ? { name, mobile } : { name });
  }
  return guests;
}

export type BookingBody = {
  client?: string;
  room: string;
  date: string;
  start: number;
  mins: number;
  people: number;
  guests: ReturnType<typeof guestList>;
  note?: string;
};
export type RoomQuote = {
  ok: boolean;
  errors?: string[];
  credits?: { credits: number; fromAllowance: number; shortfall: number; rupees: number };
  price?: {net:number;gst:number;total:number;gross?:number;discount?:number;gstRate?:number};
  state?: { left?: number; allowance?: number };
};
export function gstLabel(price:{net:number;gst:number;gstRate?:number}) {
  const inferred=price.net>0 ? price.gst*100/price.net : undefined;
  let rate=price.gstRate;
  if(rate!=null && inferred!=null && Math.abs(rate*100-inferred)<Math.abs(rate-inferred))rate*=100;
  rate=rate ?? inferred;
  return rate!=null && Number.isFinite(rate)?'GST at '+Number(rate.toFixed(2))+'%':'GST';
}
export async function quoteBooking(body: BookingBody, signal?: AbortSignal) {
  const quote = await request<RoomQuote>('/rooms/quote', { method: 'POST', body, signal });
  if (!quote?.ok) throw new Error(memberMessage(quote?.errors?.join(' '), 'We could not calculate the booking price.'));
  if (!body.client) {
    const price=quote.price;
    if(!price || ![price.net,price.gst,price.total].every(n=>Number.isFinite(n) && n>=0))
      throw new Error('We could not confirm the room price.');
    return quote;
  }
  const charge = quote.credits;
  if (
    !charge ||
    ![charge.credits, charge.fromAllowance, charge.shortfall, charge.rupees].every(
      (n) => Number.isFinite(n) && n >= 0,
    )
  ) {
    throw new Error('We could not confirm this booking cost.');
  }
  return quote;
}

export function quotesMatch(a: RoomQuote, b: RoomQuote,personal=false) {
  if(personal)return !!a.price && !!b.price && a.price.total===b.price.total && a.price.net===b.price.net && a.price.gst===b.price.gst;
  if(!a.credits || !b.credits)return false;
  return (
    a.credits.credits === b.credits.credits &&
    a.credits.fromAllowance === b.credits.fromAllowance &&
    a.credits.shortfall === b.credits.shortfall &&
    a.credits.rupees === b.credits.rupees &&
    a.state?.left === b.state?.left &&
    a.state?.allowance === b.state?.allowance
  );
}
