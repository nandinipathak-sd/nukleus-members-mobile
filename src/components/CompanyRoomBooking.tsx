import BookingConfirmation from './BookingConfirmation';
import {useBillingDraft} from './useCheckoutProfile';
import {validGstin} from '../lib/formValidation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Storage from '@react-native-async-storage/async-storage';
import GuestPassCheckout, { Fact, terminal, type Hold } from './GuestPassCheckout';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  asMinutes,
  dateInKolkata,
  eligibility,
  findCreditCentre,
  getCompanyCredits,
  MemberApiError,
  placeName,
  readCatalogue,
  request,
  type Catalogue,
  type MemberAccount,
  type Room,
} from '../lib/memberApi';
import {
  gstLabel, durationLabel,
  attendeeError, guestList,
  operatingSlots,
  quoteBooking,
  quotesMatch,
  slotFits,
  timeLabel,
  type BookingBody,
  type RoomQuote,
} from '../lib/roomBooking';
import HomeIcon from './HomeIcon';
import MemberSheet from './MemberSheet';
import { BrandMark } from './Brand';
import {ScreenLoader} from './ScreenLoader';

const dayLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const money = (value: number) => '₹' + value.toLocaleString('en-IN');
const credits = (value: number) => value + (value === 1 ? ' credit' : ' credits');
const balanceLabel=(n?:number)=>typeof n==='number' && Number.isFinite(n) && n>=0?credits(n):'Unavailable';
const message = (e: unknown) => (e instanceof Error ? e.message : 'Please check your connection and try again.');
const details = (room: Room) =>
  [room.capacity + ' seater', room.floor].filter((v) => v != null && v !== '').join(' · ');
function Button({
  label,
  onPress,
  disabled,
  primary,
  selected,
  grid,
  hint,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  selected?: boolean;
  grid?: boolean;
  hint?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        grid && s.cell,
        primary && s.primary,
        selected && s.selected,
        disabled && s.disabled,
        pressed && s.pressed,
      ]}
    >
      <Text style={[s.buttonText, (primary || selected) && s.white]}>{label}</Text>
    </Pressable>
  );
}
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  return now;
}
function bookingDates(last: string, today: string) {
  const from = Date.parse(today + 'T12:00:00Z'),
    until = Date.parse(last + 'T12:00:00Z');
  return Array.from({ length: Math.max(0, 1 + Math.floor((until - from) / 86400000)) }, (_, i) => {
    const day = new Date(from + i * 86400000);
    return {
      date: day.toISOString().slice(0, 10),
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayLabel.format(day),
    };
  });
}

function roomDraftDeadline(hold:Hold){return hold.expiresAt ?? hold.started+300000;}
type Billing = {companyName:string;gstin:string};
type Props = { memberName:string; account: MemberAccount; onError: (error: unknown) => void };
export default function CompanyRoomBooking({ memberName, memberId, account, onError }: Props & {memberId:string}) {
  const personal=account.kind!=='company';
  const storageKey=account.kind==='bundle'?'bundle-room-order:'+memberId+':'+account.id:'personal-room-order:'+account.id;
  const [checkout,setCheckout]=useState<{key:string;body?:BookingBody;name?:string;centre?:string}>();
  const [drafts,setDrafts]=useState<{key:string;hold:Hold}[]>([]);
  const expired=useCallback(()=>onError(new MemberApiError(401,'NOT_SIGNED_IN','Sign in to continue.')),[onError]);
  useEffect(()=>{
    if(!personal || checkout)return;
    const ctl=new AbortController();
    let loading=false;
    async function loadDrafts(){
      if(loading || ctl.signal.aborted)return;
      loading=true;
      try{
        const keys=(await Storage.getAllKeys()).filter(key=>key===storageKey || key.startsWith(storageKey+'/'));
        const values=await Storage.multiGet(keys);
        const rows=await Promise.all(values.map(async ([key,raw])=>{
          if(!raw)return;
          let hold:Hold;
          try{hold=JSON.parse(raw);}catch{return;}
          if(!hold?.attempt || !Number.isFinite(hold.started))return;
          const expired=Date.now()>=roomDraftDeadline(hold);
          if(expired){
            let removable=!hold.order && !hold.submitted;
            if(hold.order){
              try{
                const status=await request<{order:string;status:string}>('/payments/'+encodeURIComponent(hold.order),{signal:ctl.signal});
                removable=status.order===hold.order && terminal.includes(status.status);
              }catch{/* Keep the checkout available for recovery. */}
            }
            if(removable && !ctl.signal.aborted && await Storage.getItem(key)===raw){
              await Storage.removeItem(key);
              return;
            }
            return;
          }
          return {key,hold};
        }));
        if(!ctl.signal.aborted)setDrafts(rows.filter(row=>row!==undefined).sort((a,b)=>b.hold.started-a.hold.started));
      }finally{loading=false;}
    }
    const refresh=()=>{void loadDrafts().catch(()=>{});};
    refresh();
    const timer=setInterval(refresh,30000);
    return ()=>{ctl.abort();clearInterval(timer);};
  },[personal,storageKey,checkout]);
  useEffect(()=>{
    if(!drafts.length)return;
    const deadline=Math.min(...drafts.map(({hold})=>roomDraftDeadline(hold)));
    const timer=setTimeout(()=>setDrafts(rows=>rows.filter(({hold})=>roomDraftDeadline(hold)>Date.now())),Math.max(0,deadline-Date.now()));
    return ()=>clearTimeout(timer);
  },[drafts]);
  const now = useClock(),
    today = dateInKolkata(now);
  const [filter, setFilter] = useState({ centre: '', date: '' });
  const [attempt, retry] = useState(0);
  const [catalog, setCatalog] = useState<Catalogue | null>(null);
  const [error, setError] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const [previous,setPrevious]=useState<{body:BookingBody;quote:RoomQuote;billing?:Billing}>();
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => {
    if(account.kind!=='company')return;
    const ctl = new AbortController();
    getCompanyCredits(account, ctl.signal)
      .then((b) => {
        if (!ctl.signal.aborted) setBalance(b.left);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) {
          setBalance(null);
          onError(e);
        }
      });
    return () => ctl.abort();
  }, [account, attempt, today, onError]);
  useEffect(() => {
    const ctl = new AbortController();
    const date = filter.date > today ? filter.date : today;
    let centreNotice = '';
    async function loadCatalogue() {
      if (filter.centre) return readCatalogue(date, ctl.signal, filter.centre);
      if(account.kind!=='company')return readCatalogue(date,ctl.signal);
      try {
        return await findCreditCentre(account, date, ctl.signal);
      } catch (problem) {
        if (ctl.signal.aborted || problem instanceof MemberApiError) throw problem;
        centreNotice = message(problem);
        return readCatalogue(date, ctl.signal);
      }
    }
    const load = loadCatalogue();
    load
      .then((data) => {
        if (ctl.signal.aborted) return;
        if (data.rooms.some((r) => !r.code || !Array.isArray(r.busy) || !(r.capacity >= 1)))
          throw new Error('The room list could not be loaded.');
        setError(centreNotice);
        setCatalog(data);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) {
          setError(message(e));
          onError(e);
        }
      });
    return () => ctl.abort();
  }, [account, filter, attempt, today, onError]);
  function changeFilter(centre: string, date: string) {
    setPicker(false);
    setRoom(null);
    setError('');
    setCatalog(null);
    setFilter({ centre, date });
  }
  function reload() {
    setRoom(null);
    setError('');
    setCatalog(null);
    retry((n) => n + 1);
  }
  if(personal && checkout)return <GuestPassCheckout key={checkout.key} storageKey={checkout.key} bookedBy={memberName} booking={checkout.name || 'Meeting room'} payload={checkout.body} billing={checkout.body?previous?.billing:undefined} reviewPrice={checkout.body?previous?.quote.price:undefined}
    summary={checkout.body?{centre:checkout.centre || '',date:checkout.body.date,schedule:timeLabel(checkout.body.start)+'–'+timeLabel(checkout.body.start+checkout.body.mins)+' IST',visitor:'',document:''}:undefined}
    onExpired={expired} onBack={(_held,previousStep)=>{setPrevious(undefined);setCheckout(undefined);if(!previousStep || !checkout.body || !room)reload();}}/>;
  if (!catalog)
    return error ? (
      <View style={s.card}>
        <Text accessibilityRole="alert">{error}</Text>
        <Button label="Retry room list" onPress={reload} />
      </View>
    ) : (
      <ScreenLoader label="Loading meeting rooms" />
    );
  const centre = catalog.centre;
  const slots = operatingSlots(catalog, now);
  const close = centre ? asMinutes(centre.close) : 0;
  const linked = [centre?.name, centre?.code].some(
    (n) => !!n && n.trim().toLowerCase() === account.centre?.trim().toLowerCase(),
  );
  const access = eligibility(catalog, account.id);
  const allowed =
    !error && (personal || (catalog.clientPartOpen !== false && (access === 'eligible' || (access === 'unknown' && linked))));
  return (
    <View style={s.stack}>
      <Text style={s.info}>
        {personal?'Choose a room and time to review the price before paying.':(balance !== null ? credits(balance) + ' left this month. ' : '')+'Choose a room to review your company allowance and any extra charge before booking.'}
      </Text>
      {personal && drafts.map(({key,hold})=><View key={key} style={s.card}><Text style={s.heading}>Payment draft</Text><Text>{hold.roomName || 'Meeting room'}</Text>
        <Text style={s.meta}>{[hold.centre,hold.date].filter(Boolean).join(' · ')}</Text>
        <Button primary label="Resume room checkout" onPress={()=>setCheckout({key,name:hold.roomName})}/></View>)}
      <Text style={s.heading}>Centre</Text>
      <Button label={(placeName(centre) || 'Choose centre') + '  ▾'} onPress={() => setPicker(!picker)} />
      {picker && (
        <MemberSheet title="Choose centre" onClose={() => setPicker(false)}>
          {catalog.centres.map((c) => {
            const code = typeof c === 'string' ? c : c.code;
            return (
              <Button
                key={code}
                label={placeName(c)}
                selected={code === centre?.code}
                onPress={() => code === centre?.code ? setPicker(false) : changeFilter(code, catalog.date)}
              />
            );
          })}
        </MemberSheet>
      )}
      {centre && (
        <ScrollView horizontal contentContainerStyle={s.dates} showsHorizontalScrollIndicator={false}>
          {bookingDates(catalog.lastDate, today).map((d) => (
            <Button
              key={d.date}
              label={d.label}
              selected={catalog.date === d.date}
              onPress={() => changeFilter(centre.code, d.date)}
            />
          ))}
        </ScrollView>
      )}
      {!allowed && <Text style={s.info}>{error || 'Company credits are unavailable at this centre.'}</Text>}
      {allowed && !catalog.rooms.length && <Text>No meeting rooms available.</Text>}
      {allowed &&
        catalog.rooms.map((r) => {
          const free = slots.filter((t) => slotFits(r, t, 15, close)).length / 4;
          const available = slots.some((t) => slotFits(r, t, 30, close));
          return (
            <View key={r.code} style={s.card}>
              <View style={s.row}>
                <View style={s.icon}>
                  <HomeIcon name="rooms" color="#244ADE" size={18} />
                </View>
                <View style={s.copy}>
                  <Text style={s.heading}>{r.name || r.code}</Text>
                  <Text style={s.meta}>{details(r)}</Text>
                </View>
                <Text style={s.rate}>
                  {!personal && r.creditsPerHour != null
                    ? credits(r.creditsPerHour) + ' / hour'
                    : r.hourly != null
                      ? money(r.hourly) + ' / hour'
                      : 'Rate on quote'}
                </Text>
              </View>
              <View style={s.row}>
                <Text style={[s.badge, !available && s.disabled]}>
                  {available ? Number(free.toFixed(1)) + ' hours free' : 'No 30-minute slot · try another date'}
                </Text>
                <Button
                  label="Choose"
                  hint={'Choose ' + (r.name || r.code)}
                  primary
                  disabled={!available}
                  onPress={() => {setPrevious(undefined);setRoom(r);}}
                />
              </View>
            </View>
          );
        })}
      {room && centre && (
        <RoomForm memberName={memberName} account={account} room={room} catalog={catalog} onError={onError} onClose={reload}
          initial={previous} onCheckout={(body,quote,billing)=>{setPrevious({body,quote,billing});setCheckout({
            key:storageKey+'/'+encodeURIComponent(body.room)+'/'+body.date+'/'+body.start,
            body,name:room.name || room.code,centre:placeName(centre)});}} />
      )}
    </View>
  );
}

function RoomForm({
  memberName,
  account,
  room,
  catalog,
  onError,
  onClose,
  onCheckout, initial,
}: Props & { room: Room; catalog: Catalogue; onClose: () => void;initial?:{body:BookingBody;quote:RoomQuote;billing?:Billing};onCheckout:(body:BookingBody,quote:RoomQuote,billing?:Billing)=>void }) {
  const personal=account.kind!=='company';
  const now = useClock();
  const [mins, setMins] = useState(initial?.body.mins ?? 60),
    [start, setStart] = useState<number | null>(initial?.body.start ?? null);
  const [attendees, setAttendees] = useState(() => Array.from(
    { length: Math.max(1, initial?.body.people ?? 1, initial?.body.guests.length ?? 0) },
    (_, id) => ({ id, name: initial?.body.guests[id]?.name ?? '', mobile: initial?.body.guests[id]?.mobile ?? '' }),
  ));
  const nextAttendee = useRef(attendees.length);
  const [note, setNote] = useState(initial?.body.note ?? '');
  const [noteOpen, setNoteOpen] = useState(!!initial?.body.note);
  const [invoice,setInvoice]=useState(!!initial?.billing);
  const {company,setCompany,gstin,setGstin}=useBillingDraft(initial?.billing);
  const billingIncomplete=invoice && !!gstin && !validGstin(gstin);
  const people = attendees.length;
  function editAttendee(id: number, field: 'name' | 'mobile', value: string) {
    setAttendees(rows => rows.map(row => row.id === id ? { ...row, [field]: value } : row));
    setError('');
  }
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [uncertain, setUncertain] = useState(false);
  const [receipt, setReceipt] = useState(''),
    [retry, setRetry] = useState(0);
  const lock = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const slots = operatingSlots(catalog, now),
    closing = asMinutes(catalog.centre!.close);
  const fits = (t: number) => slotFits(room, t, mins, closing);
  const slotSelected = start !== null && slots.includes(start) && fits(start);
  const valid=slotSelected && !attendees.some(attendeeError);
  const previewStart = Number(slotSelected ? start : slots.find(fits));
  const body = useMemo((): BookingBody | null => {
    if (!Number.isFinite(previewStart)) return null;
    return {
      ...(!personal && {client:account.id}),
      room: room.code,
      date: catalog.date,
      start: previewStart,
      mins,
      people,
      guests: [],
    };
  }, [account.id, personal,room.code, catalog.date, previewStart, mins, people]);
  const [preview, setPreview] = useState<{ body: BookingBody; quote?: RoomQuote; error?: string } | null>(
    null,
  );
  const [review, setReview] = useState<{ body: BookingBody; quote: RoomQuote } | null>(initial ?? null);
  useEffect(() => {
    if (!body || review || receipt || uncertain) return;
    const ctl = new AbortController();
    const id = setTimeout(() => {
      quoteBooking(body, ctl.signal)
        .then((quote) => {
          if (!ctl.signal.aborted) setPreview({ body, quote });
        })
        .catch((e) => {
          if (!ctl.signal.aborted) {
            setPreview({ body, error: message(e) });
            onError(e);
          }
        });
    }, 200);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [body, review, receipt, uncertain, retry, onError]);
  const quote = review?.quote || (preview?.body === body ? preview?.quote : undefined);
  const frozen = busy || !!review || uncertain;
  async function submit() {
    if (lock.current || (review && personal && billingIncomplete) || !valid || !body || uncertain || receipt) return;
    lock.current = true;
    setBusy(true);
    setError('');
    let sent = false;
    try {
      const payload = review?.body ?? { ...body, guests: guestList(attendees), ...(note.trim() && {note: note.trim()}) };
      const latest = await quoteBooking(payload);
      if (!mounted.current) return;
      if (!review || !quotesMatch(latest, review.quote,personal)) {
        setReview({ body: payload, quote: latest });
        if (review) setError('The price changed. Review the new cost before confirming.');
        return;
      }
      if(personal){onCheckout(payload,latest,invoice?{companyName:company.trim(),gstin}:undefined);return;}
      sent = true;
      const result = await request<{ code: string }>('/rooms/bookings', { method: 'POST', body: payload });
      if (!result?.code) throw new Error('Missing booking reference.');
      if (mounted.current) setReceipt(result.code);
    } catch (e) {
      if (!mounted.current) return;
      if (sent && (!(e instanceof MemberApiError) || !e.status || e.status >= 500 || e.status < 300)) {
        setUncertain(true);
        setError(
          'The booking result is uncertain. Check your bookings or contact reception before trying again.',
        );
      } else {
        setReview(null);
        setError(message(e));
        onError(e);
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const back = () => {
    if(lock.current)return;
    if(review && !receipt && !uncertain){setReview(null);setError('');return;}
    onClose();
  };
  const charge = quote?.credits;
  return (
    <Modal visible animationType="slide" onRequestClose={back}>
      <SafeAreaProvider>
        <SafeAreaView style={s.screen}>
          <View style={s.top}>
            <Button label="‹" hint="Back to rooms" disabled={busy} onPress={back} />
            <BrandMark size={28}/>
            <Text style={[s.copy, s.title]}>{room.name || room.code}</Text>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.form}>
            {receipt ? (
              <BookingConfirmation title="Room booked" subtitle={placeName(catalog.centre)} date={catalog.date}
                schedule={timeLabel(start!)+'–'+timeLabel(start! + mins)+' IST'} referenceLabel="Booking reference" reference={receipt}
                action={<Button label="Back to rooms" primary onPress={back} />}>
                <Fact label="Room" value={room.name || room.code}/>
                <Fact label="Booked by" value={memberName}/>
                <Fact label="Company" value={account.name}/>
                {charge && <Fact label="Company credits used" value={credits(charge.fromAllowance)} covered/>}
                {charge && charge.rupees>0 && <Fact label="Billed to your company" value={money(charge.rupees)}/>}
              </BookingConfirmation>
            ) : (
              <>
                <Text style={s.info}>
                  {details(room)} · {placeName(catalog.centre)}
                  {room.hourly != null ? ' · ' + money(room.hourly) + ' per hour before GST' : ''}
                </Text>
                <View style={s.card}>
                  <View style={s.row}>
                    <Text accessibilityRole="header" style={[s.heading, s.sectionTitle]}>How long</Text>
                    <Text style={s.meta}>30 minutes minimum</Text>
                  </View>
                  <View style={s.grid}>
                    {[30, 45, 60, 75, 90, 105, 120].map((n) => (
                      <Button
                        grid
                        key={n}
                        label={durationLabel(n)}
                        selected={n === mins}
                        disabled={frozen}
                        onPress={() => {
                          setMins(n);
                          setError('');
                        }}
                      />
                    ))}
                  </View>
                </View>
                <View style={s.card}>
                  <View style={s.row}>
                    <Text accessibilityRole="header" style={[s.heading, s.sectionTitle]}>Start time</Text>
                    <Text style={s.meta}>{catalog.date} · IST</Text>
                  </View>
                  <View style={s.grid}>
                    {slots.map((t) => (
                      <Button
                        grid
                        key={t}
                        label={timeLabel(t)}
                        selected={valid && t === start}
                        disabled={frozen || !fits(t)}
                        onPress={() => {
                          setStart(t);
                          setError('');
                        }}
                      />
                    ))}
                  </View>
                  {!slots.some(fits) && <Text>No start times available for this duration.</Text>}
                </View>
                <View style={s.card}>
                  <View style={s.row}>
                    <Text accessibilityRole="header" style={[s.heading, s.sectionTitle]}>Who is coming</Text>
                    <Text style={s.meta}>Room seats {room.capacity}</Text>
                  </View>
                  <Text style={s.meta}>{people} {people === 1 ? 'person' : 'people'}, including you · Details optional</Text>
                  {attendees.map((person, index) => (
                    <View key={person.id}><View style={s.row}>
                      <TextInput accessibilityLabel={`Person ${index + 1} name`} placeholder="Name"
                        editable={!frozen} value={person.name} style={[s.input, s.copy]}
                        onChangeText={value => editAttendee(person.id, 'name', value)} />
                      <TextInput accessibilityLabel={`Person ${index + 1} mobile number`} placeholder="Mobile number"
                        keyboardType="phone-pad" editable={!frozen} value={person.mobile} style={[s.input, s.copy]}
                        onChangeText={value => editAttendee(person.id, 'mobile', value)} />
                      {index > 0 && <Button label="−" hint={`Remove person ${index + 1}`} disabled={frozen}
                        onPress={() => { setAttendees(rows => rows.filter(row => row.id !== person.id)); setError(''); }} />}
                    </View>{!!attendeeError(person) && <Text accessibilityLiveRegion="polite" style={s.error}>{attendeeError(person)}</Text>}</View>
                  ))}
                  <Button label="+ Add people" disabled={frozen || people >= room.capacity} onPress={() => {
                    const person = { id: nextAttendee.current++, name: '', mobile: '' };
                    setAttendees(rows => rows.length < room.capacity ? [...rows, person] : rows);
                    setError('');
                  }} />
                  <Pressable accessibilityRole="button" accessibilityState={{expanded:noteOpen}}
                    onPress={() => setNoteOpen(open => !open)} style={[s.row, {minHeight:44}]}>
                    <Text style={s.heading}>Booking note (optional)</Text>
                    <Text style={s.meta}>{noteOpen ? '▾' : '▸'}</Text>
                  </Pressable>
                  {noteOpen && <View style={{gap:6}}>
                    <Text style={s.meta}>Note for reception</Text>
                    <TextInput accessibilityLabel="Note for reception" multiline maxLength={255}
                      editable={!frozen} value={note} onChangeText={setNote}
                      style={[s.input, {minHeight:72, textAlignVertical:'top'}]}/>
                  </View>}
                </View>
                <View style={s.card}>
                  {personal && quote?.price ? <><Text style={[s.heading, s.sectionTitle]}>{review?'Review booking':'Estimated cost'}</Text>
                    {typeof quote.price.discount==='number' && quote.price.discount>0 && <>{typeof quote.price.gross==='number' && <Fact label="Room before discount" value={money(quote.price.gross)}/>}<Fact label="Discount" value={'−'+money(quote.price.discount)}/></>}
                    <Fact label="Room before GST" value={money(quote.price.net)}/><Fact label={gstLabel(quote.price)} value={money(quote.price.gst)}/>
                    <Fact label="Total to pay" value={money(quote.price.total)} strong/></> : !personal && charge ? (
                    <>
                      <Text style={[s.heading, s.sectionTitle]}>{review ? 'Review booking' : 'Estimated cost'}</Text>
                      {review && (
                        <Text>
                          {catalog.date} · {timeLabel(review.body.start)}–
                          {timeLabel(review.body.start + mins)} · {people} attending
                        </Text>
                      )}
                      <Fact label="Cost" value={credits(charge.credits)}/>
                      <Fact label="From your allowance" value={credits(charge.fromAllowance)} covered/>
                      {charge.shortfall>0 && <Fact label="Beyond your allowance" value={credits(charge.shortfall)}/>}
                      <Fact label="Monthly allowance" value={balanceLabel(quote?.state?.allowance)}/>
                      <Fact label="Available before booking" value={balanceLabel(quote?.state?.left)}/>
                      <Fact label="Left after booking" value={balanceLabel(typeof quote?.state?.left==='number'?Math.max(0,quote.state.left-charge.fromAllowance):undefined)}/>
                      <Fact label="Company hours that day" value="Unavailable"/>
                      <Fact label="Billed to your company" value={money(charge.rupees)} strong/>
                    </>
                  ) : (
                    <Text>
                      {preview?.body === body && preview?.error
                        ? preview.error
                        : body
                          ? 'Calculating the booking price…'
                          : 'Choose an available slot.'}
                    </Text>
                  )}
                  {preview?.body === body && preview?.error && !review && (
                    <Button label="Retry quote" onPress={() => setRetry((n) => n + 1)} />
                  )}
                </View>
                {personal && review && <View style={s.card}>
                  <View style={s.row}><Text style={s.heading}>Invoice to a company</Text>
                    <Switch accessibilityLabel="Invoice to a company" disabled={busy} value={invoice} onValueChange={setInvoice}/></View>
                  {invoice && <><Text>Company name</Text><TextInput accessibilityLabel="Company name" style={s.input} editable={!busy} value={company} onChangeText={setCompany}/>
                    <Text>GSTIN</Text><TextInput accessibilityLabel="GSTIN" style={s.input} editable={!busy} value={gstin} maxLength={15} autoCapitalize="characters" onChangeText={v=>setGstin(v.toUpperCase())}/>
                    {!!gstin && !validGstin(gstin) && <Text style={s.error}>Enter the 15-character GSTIN.</Text>}</>}
                </View>}
                {!!error && (
                  <Text accessibilityRole="alert" style={s.error}>
                    {error}
                  </Text>
                )}
                {review && !uncertain && (
                  <Button
                    label="Edit booking details"
                    disabled={busy}
                    onPress={() => {
                      setReview(null);
                      setError('');
                    }}
                  />
                )}
                {!uncertain && (
                  <Button
                    primary
                    disabled={busy || !valid || (!!review && personal && billingIncomplete)}
                    onPress={() => void submit()}
                    label={
                      busy
                        ? 'Checking your booking…'
                        : !slotSelected
                          ? 'Pick a start time'
                          : !valid ? 'Check guest details'
                          : !review
                            ? 'Review quote'
                            : personal ? 'Continue to checkout' : charge && charge.rupees > 0
                              ? 'Confirm and bill ' + money(charge.rupees) + ' to company'
                              : 'Confirm booking on credits'
                    }
                  />
                )}
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const s = StyleSheet.create({
  stack: { gap: 12 },
  screen: { flex: 1, backgroundColor: '#F4F7F8' },
  form: { padding: 16, gap: 14, paddingBottom: 30 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  title: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: '#10273B' },
  heading: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: '#10273B' },
  info: {
    backgroundColor: '#E1F3F8',
    color: '#075D77',
    borderColor: '#A7DCEA',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    fontSize: 14,
    lineHeight: 21,
  },
  card: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 14,
    gap: 12,
    borderColor: '#E1E8EE',
    borderWidth: 1,
  },
  dates: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  copy: { flex: 1, minWidth: 0 },
  meta: { color: '#526A80', fontSize: 13, lineHeight: 18 },
  rate: { maxWidth: '27%', textAlign: 'right', fontWeight: '600', color: '#233C52' },
  badge: {
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 4,
    color: '#167544',
    backgroundColor: '#E1F5E9',
    fontSize: 12,
    fontWeight: '600',
  },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EBEFFF',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  cell: { width: '23%', paddingHorizontal: 2 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#D7E2EB',
  },
  buttonText: { fontWeight: '700', color: '#12304A', fontSize: 13 },
  primary: { backgroundColor: '#1863CF', borderColor: '#1863CF' },
  selected: { backgroundColor: '#007F9F', borderColor: '#007F9F' },
  white: { color: 'white' },
  disabled: { opacity: 0.48 },
  pressed: { opacity: 0.75 },
  sectionTitle: { fontSize: 18, lineHeight: 24 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: '#CCD8E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    color: '#10273B',
    textAlignVertical: 'center',
  },
  error: { color: '#A43540', lineHeight: 20 },
});
