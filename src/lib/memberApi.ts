// The member gateway keeps the IMS token in its HTTPS-only session cookie.
export const memberOrigin = 'https://nukleus-members-50048113093.development.catalystappsail.in';

export function memberMessage(value: string | undefined, fallback: string): string {
  return value?.trim() && !/(?:^|[^a-z0-9])ims(?:$|[^a-z0-9])/i.test(value) ? value : fallback;
}

export class MemberApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly triesLeft?: number;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number, triesLeft?: number) {
    super(['PHOTO_REQUIRED','TOO_MANY_PHOTOS','BAD_PHOTO','PHOTO_TOO_LARGE','NOT_YOURS','TOO_LATE','WRONG_STATE'].includes(code)?message:memberMessage(message, /coupon|discount code|promo code/i.test(message + ' ' + code)
      ? 'The discount code could not be applied.' : 'Unable to complete your request. Please try again.'));
    this.name = 'MemberApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.triesLeft = triesLeft;
  }
}

type RequestOptions = { method?: 'POST' | 'PUT' | 'DELETE'; body?: object; signal?: AbortSignal; checkoutAttempt?: string; idempotencyKey?:string };
type Envelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string; retryAfterSeconds?: number; triesLeft?: number };
};

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if(options.idempotencyKey) headers['Idempotency-Key']=options.idempotencyKey;
  if (path === '/payments/order' && options.checkoutAttempt) headers['X-Checkout-Attempt'] = options.checkoutAttempt;
  if (options.method) {
    headers['Content-Type'] = 'application/json';
    headers.Origin = memberOrigin;
  }
  let response: Response;
  try {
    response = await fetch(memberOrigin + '/api/member' + path, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      signal: options.signal,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new MemberApiError(0, 'NETWORK_ERROR', 'Could not reach Nukleus. Check your connection and try again.');
  }
  const result: Envelope<T> | null = await response.json().catch(() => null);
  if (response.ok && result?.ok === true && 'data' in result) return result.data as T;
  const error = result?.error;
  throw new MemberApiError(response.status, error?.code ?? 'UNAVAILABLE',
    error?.message ?? 'The member service is unavailable. Try again.',
    error?.retryAfterSeconds, error?.triesLeft);
}

export type MemberAccount = {
  id: string;
  kind: 'personal' | 'company' | 'bundle';
  name: string;
  role: 'walk-in' | 'member' | 'company-admin' | 'bundle-manager' | 'primary-manager';
  centre?: string;
  requiresPassword: boolean;
  bundleStatus?:string;
};

export function isArchivedBundle(account:MemberAccount) {
  return account.kind==='bundle' && ['closed','expired'].includes(account.bundleStatus?.trim().toLowerCase() ?? '');
}

export function getMemberData<T>(path: string, signal?: AbortSignal) {
  return request<T>(path, {signal});
}
export type MemberProfile = {
  member: { id: string; name: string; email: string; mobile: string; identityStatus: string; hasPassword: boolean; mustChangePassword: boolean };
  accounts: MemberAccount[];
  isNew: boolean;
};
type ProfileResponse = {
  identity: Partial<MemberProfile['member']> & { identityCheck?: { status?: string } };
  roles: { role: string; admin?: boolean; primary?: boolean; locked?: boolean;
    client?: { code: string; name?: string; centre?: string }; bundle?: { code: string; holder?: string; status?:string } }[];
  clientPartOpen?: boolean;
  isNew?: boolean;
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

async function profileRequest(path: string, options?: RequestOptions): Promise<MemberProfile> {
  const data = await request<ProfileResponse>(path, options);
  const id = data?.identity;
  if (!id || !text(id.id) || !Array.isArray(data.roles)) throw new Error('Your profile could not be loaded.');
  const accounts: MemberAccount[] = [];
  for (const role of data.roles) {
    if (role?.role === 'personal') {
      accounts.push({ id: text(id.id), name: 'Personal', kind: 'personal', role: 'walk-in', requiresPassword: false });
    } else if (role?.role === 'client_member' && text(role.client?.code)) {
      const client = role.client!;
      accounts.push({ id: client.code, name: text(client.name) || client.code, kind: 'company',
        role: role.admin === true ? 'company-admin' : 'member', centre: text(client.centre) || undefined,
        requiresPassword: data.clientPartOpen !== true || role.locked === true });
    } else if (role?.role === 'bundle_manager' && text(role.bundle?.code)) {
      const bundle = role.bundle!;
      accounts.push({ id: bundle.code, name: text(bundle.holder) || bundle.code, kind: 'bundle', bundleStatus:text(bundle.status),
        role: role.primary === true ? 'primary-manager' : 'bundle-manager', requiresPassword: false });
    }
  }
  // Older membership records only identify the bundle.
  await Promise.all(accounts.filter(a=>a.kind==='bundle' && !a.bundleStatus).map(async account=>{
    try {
      const summary=await getMemberData<{code:string;status:string}>('/bundles/'+encodeURIComponent(account.id),options?.signal);
      if(summary.code===account.id)account.bundleStatus=text(summary.status);
    } catch(error) {
      if(options?.signal?.aborted || (error instanceof MemberApiError && error.code==='NOT_SIGNED_IN'))throw error;
      // Keep the workspace accessible if its summary is temporarily unavailable.
    }
  }));
  return { member: { id: text(id.id), name: text(id.name), email: text(id.email), mobile: text(id.mobile),
    identityStatus: text(id.identityCheck?.status), hasPassword: id.hasPassword === true, mustChangePassword: id.mustChangePassword === true }, accounts, isNew: data.isNew === true };
}

export function getProfile(signal?: AbortSignal) {
  return profileRequest('/me', { signal });
}

export function loginWithPassword(contact: string, password: string) {
  return profileRequest('/auth/password', { method: 'POST', body: { contact: contact.trim(), password } });
}

export async function requestLoginCode(email: string): Promise<{sentTo: string}> {
  const contact = email.trim();
  const data = await request<{sentTo?: string}>('/auth/otp/request', { method: 'POST', body: { contact } });
  return { sentTo: text(data?.sentTo) || contact };
}

export function loginWithCode(email: string, code: string) {
  return profileRequest('/auth/otp/verify', { method: 'POST', body: { contact: email.trim(), code: code.trim() } });
}

export function unlockCompany(password: string) {
  return profileRequest('/auth/password/unlock', { method: 'POST', body: { password } });
}

export function setPassword(newPassword: string) {
  return profileRequest('/auth/password/set', { method: 'POST', body: { newPassword } });
}

export function resetPassword(newPassword: string) {
  return profileRequest('/auth/password/reset', { method: 'POST', body: { newPassword } });
}

export async function changePassword(currentPassword: string, newPassword: string) {
  await request('/auth/password/change', { method: 'POST', body: { currentPassword, newPassword } });
  return getProfile();
}

export function setMemberName(name: string) {
  return profileRequest('/me', { method: 'PUT', body: { name: name.trim() } });
}

export async function logout(): Promise<void> {
  await request('/auth/sign-out', { method: 'POST', body: {} });
}

export type Place = {code: string; name?: string} | string;
const placeCode = (place?: Place | null) => typeof place === 'string' ? place : text(place?.code);
export const placeName = (place?: Place | null) => typeof place === 'string' ? place : text(place?.name) || text(place?.code);

export type HomeBooking = {
  cancellable?: boolean; cancelBy?: string;
  code: string; title: string; centre: string; date: string; start: number | null; mins: number | null; status: string;
};
export type BookingResponse = {
  cancellable?: boolean; cancelBy?: string;
  code: string; room?: Place; centre?: Place; date: string; status: string; start?: number; mins?: number; client?: Place | null; pay?: string;
};

export function workspaceBooking(account:MemberAccount,item:{client?:Place|null;pay?:string}) {
  const client=placeCode(item.client);
  return account.kind==='company' ? client===account.id : account.kind==='personal' && !client && item.pay!=='credits';
}

export async function getHomeBookings(account: MemberAccount, signal?: AbortSignal): Promise<HomeBooking[]> {
  const data = await request<{ when: string; bookings: BookingResponse[] }>('/bookings?when=upcoming', { signal });
  if (data?.when !== 'upcoming' || !Array.isArray(data.bookings) ||
    data.bookings.some(item => !item || !text(item.code) || !text(item.date) || !text(item.status))) {
    throw new Error('We could not confirm your upcoming room bookings.');
  }
  return data.bookings
    .filter(item => item.status!=='cancelled' && workspaceBooking(account,item))
    .map(item => ({ code: item.code, title: placeName(item.room) || item.code, cancellable:item.cancellable, cancelBy:item.cancelBy, centre: placeName(item.centre), date: item.date,
      start: typeof item.start === 'number' && Number.isFinite(item.start) ? item.start : null,
      mins: typeof item.mins === 'number' && Number.isFinite(item.mins) ? item.mins : null, status: item.status }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? 0) - (b.start ?? 0));
}

export type CompanyCredits = {left: number; used: number; allowance: number};
export type Room = {code: string; name?: string; capacity: number; floor?: string | number; hourly?: number; creditsPerHour?: number; busy: {start: number; mins: number}[]};
export type Catalogue = {
  centre: {code: string; name?: string; open: number | string; close: number | string} | null;
  centres: Place[]; rooms: Room[]; date: string; lastDate: string; creditsFor?: Place[]; clientPartOpen?: boolean;
};

export function eligibility(catalogue: Catalogue, client: string) {
  if (catalogue.clientPartOpen === false || !Array.isArray(catalogue.creditsFor)) return 'unknown';
  const clients = catalogue.creditsFor.map(placeCode);
  if (clients.includes(client)) return 'eligible';
  return clients.every(Boolean) ? 'ineligible' : 'unknown';
}

export async function readCatalogue(date: string, signal?: AbortSignal, centre?: string): Promise<Catalogue> {
  const query = centre ? '?centre=' + encodeURIComponent(centre) + '&date=' + encodeURIComponent(date) : '';
  const data = await request<Catalogue>('/rooms' + query, { signal });
  if (data?.date !== date || !Array.isArray(data.centres) || !Array.isArray(data.rooms) ||
      (centre && data.centre?.code !== centre)) throw new Error('We could not confirm your room catalogue.');
  return data;
}

export async function findCreditCentre(account: MemberAccount, date: string, signal?: AbortSignal): Promise<Catalogue> {
  const first = await readCatalogue(date, signal);
  const places = first.centre ? [first.centre, ...first.centres] : first.centres;
  const get = (code: string) => code === first.centre?.code ? first : readCatalogue(date, signal, code);
  const linked = account.centre?.trim().toLowerCase();
  if (linked) {
    const byCode = places.find(item => placeCode(item).toLowerCase() === linked);
    const matches = new Set(places.filter(item => placeName(item).trim().toLowerCase() === linked).map(placeCode));
    const code = byCode ? placeCode(byCode) : matches.size === 1 ? [...matches][0] : '';
    if (!code) throw new Error('Your company’s linked centre is unavailable.');
    const result = await get(code);
    if (eligibility(result, account.id) === 'ineligible') throw new Error('Company credits are unavailable at your linked centre.');
    return result;
  }
  let selected: Catalogue | undefined;
  for (const code of new Set(places.map(placeCode).filter(Boolean))) {
    const result = await get(code);
    if (eligibility(result, account.id) !== 'eligible') continue;
    if (selected) throw new Error('Ask your centre to confirm which location holds your company credits.');
    selected = result;
  }
  if (!selected) throw new Error('Your company’s credit centre could not be found.');
  return selected;
}

export function asMinutes(value: number | string) {
  if (typeof value === 'string' && /^\d{1,2}:\d{2}$/.test(value)) {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  }
  return Number(value);
}

const kolkataCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function dateInKolkata(now = new Date()) {
  const parts = kolkataCalendar.formatToParts(now);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
}

export type DashboardRoomCatalogue = {
  centre: string;
  rooms: {code: string; name: string; capacity: number | null}[];
};

export async function getDashboardRooms(account: MemberAccount, signal?: AbortSignal): Promise<DashboardRoomCatalogue> {
  const today = dateInKolkata();
  const catalogue = account.kind === 'company'
    ? await findCreditCentre(account, today, signal)
    : await readCatalogue(today, signal);
  if (catalogue.rooms.some(room => !text(room?.code)) || (catalogue.rooms.length && !placeCode(catalogue.centre))) {
    throw new Error('The room list could not be loaded.');
  }
  return {
    centre: placeName(catalogue.centre),
    rooms: catalogue.rooms.map(room => ({
      code: room.code, name: text(room.name) || room.code,
      capacity: Number.isInteger(room.capacity) && room.capacity > 0 ? room.capacity : null,
    })),
  };
}

type CreditSlot = {room: string; date: string; start: number; available: boolean};
function quoteSlot(catalogue: Catalogue, earliest: number): CreditSlot | undefined {
  if (!catalogue.centre) return undefined;
  const opening = Math.ceil(asMinutes(catalogue.centre.open) / 15) * 15;
  const closing = asMinutes(catalogue.centre.close);
  if (!(opening >= 0 && opening + 30 <= closing && closing <= 1440)) return undefined;
  const first = Math.ceil(Math.max(earliest, opening) / 15) * 15;
  let fallback: CreditSlot | undefined;
  for (const room of catalogue.rooms) {
    if (!room?.code || !(room.capacity >= 1) || !Array.isArray(room.busy)) continue;
    fallback ??= {room: room.code, date: catalogue.date, start: first + 30 <= closing ? first : opening, available: false};
    for (let start = first; start + 30 <= closing; start += 15) {
      if (room.busy.every(slot => start >= slot.start + slot.mins || start + 30 <= slot.start)) {
        return {room: room.code, date: catalogue.date, start, available: true};
      }
    }
  }
  return fallback;
}

// IMS returns the current month's company ledger with a read-only room quote.
export async function getCompanyCredits(account: MemberAccount, signal?: AbortSignal): Promise<CompanyCredits> {
  const now = new Date();
  const today = dateInKolkata(now);
  const time = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
  const selected = await findCreditCentre(account, today, signal);
  let candidate = quoteSlot(selected, asMinutes(time.format(now)));
  const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
  if (!candidate?.available && selected.rooms.length && selected.centre &&
      tomorrow.slice(0, 7) === today.slice(0, 7) && tomorrow <= selected.lastDate) {
    const next = await readCatalogue(tomorrow, signal, selected.centre.code);
    const access = eligibility(next, account.id);
    if (access === 'eligible' || (account.centre && access === 'unknown')) candidate = quoteSlot(next, 0) ?? candidate;
  }
  if (!candidate) throw new Error('Your credit balance is currently unavailable.');
  const {room, date, start} = candidate;
  const result = await request<{state?: CompanyCredits; errors?: string[]}>('/rooms/quote', {
    method: 'POST', signal, body: {client: account.id, room, date, start, mins: 30, people: 1, guests: []},
  });
  const balance = result?.state;
  const rejected = result?.errors?.some(message => /pick an onboarded client at this centre|client_not_onboarded|(?:company|client) is not onboarded/i.test(message));
  if (rejected || !balance || ![balance.left, balance.used, balance.allowance].every(Number.isFinite)) {
    throw new Error('We could not confirm your company’s credit balance.');
  }
  return {left: balance.left, used: balance.used, allowance: balance.allowance};
}
