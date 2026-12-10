import {useBillingDraft} from './useCheckoutProfile';
import {validGstin} from '../lib/formValidation';
import { BrandLoader } from './Brand';
import {ScreenLoader} from './ScreenLoader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, TextInput, Switch, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import GuestPassCheckout from './GuestPassCheckout';
import Svg, { Path } from 'react-native-svg';
import { toQR } from 'toqr';
import MemberSheet from './MemberSheet';
import HomeIcon from './HomeIcon';
import { memberMessage, placeName, request, type MemberAccount } from '../lib/memberApi';
import { amountKnown, eventDetail, eventList, eventPlace, money, ticketList, type EventItem, type EventTicket } from '../lib/memberEvents';

const calendar = new Intl.DateTimeFormat('en-GB', {weekday:'short', month:'short', day:'numeric', timeZone:'UTC'});
const day = (date: string) => new Date(date + 'T12:00:00Z');
function DateTile({date}: {date: string}) {
  const parts = calendar.formatToParts(day(date));
  return <View style={s.date}>{(['month','day','weekday'] as const).map(key =>
    <Text key={key} style={key === 'day' ? s.number : s.small}>{parts.find(p => p.type === key)?.value}</Text>)}</View>;
}
function TicketQR({code, width = 82}: {code: string; width?: number}) {
  const matrix = useMemo(() => toQR(code), [code]);
  const size = Math.sqrt(matrix.length);
  const path = Array.from(matrix, (v,i) => v ? 'M'+(i%size)+' '+Math.floor(i/size)+'h1v1h-1z' : '').join('');
  return <Svg accessible={false} width={width} height={width} style={{backgroundColor:'white'}} viewBox={[-4,-4,size+8,size+8].join(' ')}><Path fill="#102339" d={path}/></Svg>;
}
function Button({label, onPress, danger = false, disabled = false}: {label:string; onPress:()=>void; danger?:boolean; disabled?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} onPress={onPress}
    style={[s.button, danger && s.danger, disabled && {opacity:0.55}]}><Text style={[s.buttonText,danger && {color:'#AD2934'}]}>{label}</Text></Pressable>;
}
function Badges({event}: {event:EventItem}) {
  const price = event.free === true ? 'Free' : amountKnown(event.price) ? money(event.price)+' + GST' : '';
  return <View style={s.tags}>
    {!!price && <Text style={[s.tag,event.free ? s.free : s.paid]}>{price}</Text>}
    {event.audience === 'client_members' && <Text style={[s.tag,s.members]}>Client members only</Text>}
    {event.full || event.placesLeft === 0 ? <Text style={[s.tag,s.full]}>Full</Text> :
      amountKnown(event.placesLeft) && <Text style={s.tag}>{event.placesLeft} {event.placesLeft === 1 ? 'place' : 'places'} left</Text>}
  </View>;
}
function useFeed<T>(load:(signal:AbortSignal)=>Promise<T>, revision:number, onError:(err:unknown)=>void) {
  const [result,setResult] = useState<{revision?:number; data?:T; error?:string}>({});
  useEffect(() => {
    const ctl = new AbortController();
    load(ctl.signal).then(data => {if (!ctl.signal.aborted) setResult({revision,data});})
      .catch(err => {if (!ctl.signal.aborted) {setResult({revision,error:err.message || 'Please try again.'}); onError(err);}});
    return () => ctl.abort();
  },[load,revision,onError]);
  return result.revision === revision ? {...result,initial:false} : {initial:result.revision===undefined};
}
function PaidTicketQR({eventCode, reference, onError}: {
  eventCode:string; reference?:string; onError:(error:unknown)=>void;
}) {
  const [revision, setRevision] = useState(0);
  const [large, setLarge] = useState(false);
  const {width, height} = useWindowDimensions();
  const feed = useFeed(ticketList, revision, onError);
  const ticket = feed.data?.find(t => t.event.code === eventCode && (!reference || t.code === reference));
  if (!feed.data && !feed.error) return <BrandLoader accessibilityLabel="Loading ticket QR"/>;
  if (!ticket?.entryCode) return <View style={{gap:8}}>
    <Text style={s.meta}>{feed.error ? 'Could not load your ticket QR.' : 'Your ticket QR is not available yet.'}</Text>
    <Button label="Refresh ticket QR" onPress={()=>setRevision(n=>n+1)}/>
  </View>;
  return <Pressable accessibilityRole="button" accessibilityState={{expanded:large}}
    accessibilityLabel={large?'Reduce ticket QR code':'Enlarge ticket QR code'} onPress={()=>setLarge(v=>!v)}
    style={{alignItems:'center',gap:6,paddingVertical:8}}>
    <TicketQR code={ticket.entryCode} width={large ? Math.min(320,width-90,height*0.48) : 92}/>
    <Text style={s.meta}>{large?'Show at reception · Tap to reduce':'Tap QR to enlarge for reception'}</Text>
  </Pressable>;
}
type Props = {member:string;onExpired:()=>void;account: MemberAccount; onError:(err:unknown)=>void};
function Details({initial,ticket,ticketsReady,refresh,onClose,member,onExpired,account,onError,revision}: Props & {
  initial:EventItem; ticket?:EventTicket; ticketsReady:boolean; refresh:()=>void; onClose:()=>void; revision:number;
}) {
  const load = useCallback((signal:AbortSignal)=>eventDetail(initial.code,signal),[initial.code]);
  const detail = useFeed(load,revision,onError);
  const e = detail.data ?? initial;
  const [confirm,setConfirm] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const {width,height} = useWindowDimensions();
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [invoice,setInvoice]=useState(false);
  const {company,setCompany,gstin,setGstin}=useBillingDraft();
  const writing = useRef(false);
  const active = useRef(true);
  useEffect(()=>{active.current=true; return ()=>{active.current=false;};},[]);
  const [checkout,setCheckout]=useState(false);
  const owner=useMemo(()=>({member,workspace:account.kind+'/'+account.id,event:e.code}),[member,account,e.code]);
  const canJoin = detail.data?.mayJoin === true && ticketsReady && !ticket && !e.myTicket && !e.full && e.placesLeft !== 0;
  async function act(action:'cancel'|'register'|'pay') {
    if (writing.current) return;
    writing.current=true; setBusy(true); setNotice('');
    try {
      if (action === 'pay') {
        setCheckout(true);
      } else if (action === 'cancel' && ticket?.cancellable) {
        const reply = await request<{code:string;status:string}>('/event-tickets/'+encodeURIComponent(ticket.code)+'/cancel',{method:'POST',body:{}});
        if (reply?.code !== ticket.code || reply.status !== 'cancelled') throw new Error('Check your ticket status before retrying.');
        if (active.current) setNotice('Your ticket was cancelled.');
      } else if (action === 'register' && canJoin && e.free === true) {
        const reply = await request<{ticket?:string | {code:string}}>('/events/'+encodeURIComponent(e.code)+'/register',{method:'POST'});
        if (!reply?.ticket) throw new Error('Check your ticket status before retrying.');
        const ticketCode=typeof reply.ticket==='string'?reply.ticket:reply.ticket.code;
        if(!ticketCode)throw new Error('Your ticket reference is unavailable.');
        if (active.current) setNotice('Your place is reserved.');
      }
    } catch(err) {
      if (active.current) {setNotice(err instanceof Error ? err.message : 'Please check your ticket status.'); onError(err);}
    } finally {
      writing.current=false;
      if (active.current) {setBusy(false); setConfirm(false); refresh();}
    }
  }
  if(checkout)return <MemberSheet title={e.title} onClose={()=>{setCheckout(false);refresh();}}>
    <GuestPassCheckout billing={invoice?{companyName:company.trim(),gstin}:undefined} eventTitle={e.title} storageKey={'event-checkout:'+JSON.stringify(owner)}
      summary={{centre:placeName(e.centre),date:e.date,schedule:e.time,visitor:'',document:''}}
      renderPaidTicket={reference=><PaidTicketQR eventCode={e.code} reference={reference} onError={onError}/>}
      payload={{event:e.code}} onExpired={onExpired} onBack={()=>{setCheckout(false);refresh();}}/>
  </MemberSheet>;
  if (expanded && ticket?.entryCode) return <MemberSheet title={e.title} onClose={()=>setExpanded(false)}>
    <View style={{alignItems:'center',gap:8}}>
      <TicketQR code={ticket.entryCode} width={Math.min(360,width-48,height*0.48)}/>
      <Text selectable style={s.title}>{ticket.entryCode}</Text>
      <Text style={s.meta}>Show this code at reception.</Text>
    </View>
  </MemberSheet>;
  return <MemberSheet title={confirm ? 'Cancel your ticket?' : e.title} onClose={()=>{if (!writing.current) onClose();}}>
    <Text style={s.meta}>{calendar.format(day(e.date))} · {eventPlace(e)}</Text>
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.title}>{notice}</Text>}
    {confirm ? <>
      <Text style={s.meta}>{ticket?.paid ? 'Your paid ticket will be cancelled and refunded in full.' : 'Your place will be released.'}</Text>
      <Button danger label="Confirm cancellation" disabled={busy} onPress={()=>void act('cancel')}/>
      <Button label="Keep my ticket" disabled={busy} onPress={()=>setConfirm(false)}/>
    </> : <>
      {!!e.description && <Text style={s.body}>{e.description}</Text>}
      {ticket ? <>
        <View style={s.ticketPanel}>{ticket.entryCode && <Pressable accessibilityRole="button"
          accessibilityLabel="Enlarge ticket QR code" onPress={()=>setExpanded(true)}><TicketQR code={ticket.entryCode}/></Pressable>}
          <View style={s.copy}><Text selectable style={s.title}>1 ticket · {ticket.entryCode || ticket.code}</Text>
            <Text style={s.meta}>{ticket.entryCode ? 'Tap QR to enlarge for reception.' : 'Booking confirmed.'}{e.free ? ' Free entry.' : ''}</Text></View></View>
        {ticket.cancellable ? <Button label="Cancel my place" danger onPress={()=>setConfirm(true)}/> : <Text style={s.meta}>Contact your centre for cancellation enquiries.</Text>}
      </> : <>
        <Badges event={e}/>
        {e.free === false && amountKnown(e.price) && amountKnown(e.priceWithGst) && <View style={s.bill}>
          <Text style={s.meta}>One ticket　{money(e.price)}</Text><Text style={s.meta}>GST　{money(e.priceWithGst-e.price)}</Text>
          <Text style={s.title}>Total　{money(e.priceWithGst)}</Text></View>}
        {!!e.whyNot && !e.myTicket && <Text style={s.meta}>{memberMessage(e.whyNot,'Registration is currently unavailable.')}</Text>}
        {e.myTicket && !ticket && ticketsReady && <Text style={s.meta}>You already have a ticket for this event.</Text>}
        {canJoin && e.free === true && <Button disabled={busy} label={busy ? 'Reserving…' : 'Reserve my place'} onPress={()=>void act('register')}/>}
        {canJoin && e.free === false && amountKnown(e.priceWithGst) && e.priceWithGst > 0 &&
          <><View style={s.bill}><Text>Invoice to a company</Text><Switch accessibilityLabel="Invoice to a company" value={invoice} onValueChange={setInvoice}/>{invoice && <><TextInput accessibilityLabel="Company name" placeholder="Company name (optional)" value={company} onChangeText={setCompany}/><TextInput accessibilityLabel="GSTIN" placeholder="GSTIN (optional)" maxLength={15} value={gstin} onChangeText={v=>setGstin(v.toUpperCase())}/>{!!gstin && !validGstin(gstin) && <Text>Enter the 15-character GSTIN.</Text>}</>}</View><Button disabled={busy || (invoice && !!gstin && !validGstin(gstin))} label={'Continue to payment · '+money(e.priceWithGst)} onPress={()=>void act('pay')}/></>}
      </>}
      {detail.error || !ticketsReady ? <Button label="Refresh event and tickets" disabled={busy} onPress={refresh}/> : !detail.data && <BrandLoader/>}
      {detail.error && <Text style={s.meta}>{detail.error}</Text>}
    </>}
  </MemberSheet>;
}
export default function MemberEvents({member,onExpired,account,onError}:Props) {
  const [revision,setRevision] = useState(0);
  const refresh = useCallback(()=>setRevision(n=>n+1),[]);
  useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state==='active') refresh();}); return ()=>sub.remove();},[refresh]);
  const events=useFeed(eventList,revision,onError);
  const tickets=useFeed(ticketList,revision,onError);
  const [selected,select] = useState<EventItem>();
  const selectedTicket=tickets.data?.find(t=>t.event.code===selected?.code);
  if(!selected && events.initial && tickets.initial)return <ScreenLoader label="Loading events and tickets"/>;
  return <>
    <View style={s.heading}><Text style={s.section}>Your tickets</Text><Text style={s.meta}>{tickets.data?.length}</Text></View>
    {tickets.data?.map(t=><Pressable key={t.code} accessibilityRole="button" style={s.card} onPress={()=>select(t.event)}>
      <View style={s.icon}><HomeIcon name="events" color="#7651B8" size={18}/></View>
      <View style={s.copy}><Text style={s.title}>{t.event.title}</Text><Text style={s.meta}>{calendar.format(day(t.event.date))} · {eventPlace(t.event)}</Text></View>
      <Text style={s.count}>1 ticket</Text></Pressable>)}
    {tickets.data?.length===0 && <Text style={s.meta}>No upcoming tickets.</Text>}
    {tickets.error ? <Button label={tickets.error+' · Retry'} onPress={refresh}/> : !tickets.data && <BrandLoader/>}
    <Text style={s.section}>Coming up</Text>
    {events.data?.map(e=><Pressable key={e.code} accessibilityRole="button" onPress={()=>select(e)} style={s.card}>
      <DateTile date={e.date}/><View style={s.copy}><Text style={s.title}>{e.title}</Text><Text style={s.meta}>{eventPlace(e)}</Text><Badges event={e}/></View>
    </Pressable>)}
    {events.data?.length===0 && <Text style={s.meta}>There are no upcoming events.</Text>}
    {events.error ? <Button label={events.error+' · Retry'} onPress={refresh}/> : !events.data && <BrandLoader/>}
    {selected && <Details key={selected.code} initial={selected} member={member} onExpired={onExpired} ticket={selectedTicket}
      ticketsReady={!!tickets.data} account={account} onError={onError} revision={revision} refresh={refresh} onClose={()=>select(undefined)}/>}
  </>;
}
const s=StyleSheet.create({
  heading:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  section:{color:'#102339',fontSize:15,fontWeight:'700'},
  card:{flexDirection:'row',alignItems:'center',gap:12,padding:16,backgroundColor:'white',borderRadius:18,boxShadow:'0 3px 9px rgba(16,35,57,.07)'},
  copy:{flex:1,minWidth:0,gap:4}, title:{color:'#0C2035',fontWeight:'700',fontSize:15,lineHeight:20},
  meta:{color:'#526779',fontSize:13,lineHeight:19},body:{color:'#183149',fontSize:14,lineHeight:21},
  date:{alignSelf:'flex-start',minWidth:52,padding:6,borderRadius:12,alignItems:'center',backgroundColor:'#0C1B30'},
  number:{color:'white',fontSize:21,lineHeight:24,fontWeight:'800'},small:{color:'#9EDCFF',fontSize:10,fontWeight:'700'},
  count:{fontSize:12,color:'#112640',fontWeight:'700'}, icon:{padding:10,borderRadius:11,backgroundColor:'#F0EAF9'},
  tags:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:2},tag:{borderRadius:10,overflow:'hidden',backgroundColor:'#EDF1F4',color:'#506376',fontSize:11,fontWeight:'600',paddingHorizontal:9,paddingVertical:3},
  free:{backgroundColor:'#E1F5E9',color:'#087144'},paid:{backgroundColor:'#E8EDFF',color:'#304CB7'},members:{backgroundColor:'#F0EAFA',color:'#7041A5'},full:{backgroundColor:'#FFE9EA',color:'#AB2634'},
  ticketPanel:{flexDirection:'row',alignItems:'center',padding:10,gap:10,borderRadius:15,backgroundColor:'#F7F9FB'},
  bill:{padding:14,gap:6,borderRadius:12,backgroundColor:'#F5F8FA'},button:{padding:14,borderRadius:12,backgroundColor:'#165FB9',alignItems:'center'},
  danger:{backgroundColor:'#FFF3F3'},buttonText:{color:'white',fontWeight:'700'},
});
