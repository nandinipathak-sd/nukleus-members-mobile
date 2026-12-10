import { BrandLoader } from './Brand';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MemberApiError, placeName, request, type Place } from '../lib/memberApi';
import { timeLabel } from '../lib/roomBooking';
import { money } from '../lib/memberEvents';
import HomeIcon from './HomeIcon';
import { DisclosureRow } from './HomeSections';
import { Fact } from './GuestPassCheckout';

type Eligibility = {status:string; cancellable?:boolean; cancelBy?:string | null};
type Booking = Eligibility & {
  code:string; room:Place; centre:Place; date:string; start:number; mins:number; package?:string;
  people?:number; client?:Place; pay?:string; credits?:number; total?:number; note?:string;
  guests?:{name:string; mobile?:string; entryCode?:string; checkedInAt?:string}[];
};
function cutoff(value:string) {
  const iso=value.trim().replace(' ','T');
  return Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(iso)?iso+'+05:30':iso);
}
export function canCancelBooking(b:Eligibility) {
  return b.status==='upcoming' && b.cancellable===true && (!b.cancelBy || cutoff(b.cancelBy)>Date.now());
}
const dateFormat=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});
const clock=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Kolkata'});
const label=(v:string)=>v.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
const credits=(v:number)=>v+(v===1?' credit':' credits');

function Button({title,action,danger,disabled,tone}:{tone?:'info'|'back';title:string;action:()=>void;danger?:boolean;disabled?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={[s.button,tone && s[tone],danger && s.danger]}>
    <Text style={[s.buttonText,tone==='back' && {color:'white'},tone==='info' && {color:'#075D72'},danger && {color:'#B72040'}]}>{title}</Text></Pressable>;
}

export default function BookingDetails({code,directCancel,onClose,onChanged,onError}:{
  code:string;directCancel:boolean;onClose:()=>void;onChanged:()=>void;onError:(e:unknown)=>void;
}) {
  const [booking,setBooking]=useState<Booking>();
  const [asking,setAsking]=useState(directCancel);
  const [guestsOpen,setGuestsOpen]=useState(false);
  const [openGuest,setOpenGuest]=useState<number|null>(null);
  const [reason,setReason]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [revision,setRevision]=useState(0);
  const lock=useRef(false);
  const path='/bookings/'+encodeURIComponent(code);
  useEffect(()=>{
    const controller=new AbortController();
    request<Booking>(path,{signal:controller.signal}).then(b=>{
      if(b?.code!==code || !b.status)throw new Error('We could not confirm this booking.');
      if(!controller.signal.aborted)setBooking(b);
    }).catch(e=>{if(!controller.signal.aborted){setError(e.message);onError(e);}});
    return ()=>controller.abort();
  },[path,code,revision,onError]);
  const [,tick]=useState(0);
  useEffect(()=>{
    if(!booking?.cancelBy)return;
    const delay=cutoff(booking.cancelBy)-Date.now();
    if(!(delay>0 && delay<2147483647))return;
    const timer=setTimeout(()=>tick(n=>n+1),delay+1);
    return ()=>clearTimeout(timer);
  },[booking]);
  const allowed=!!booking && canCancelBooking(booking);
  function back(){
    if(lock.current)return;
    if(asking && !directCancel){setAsking(false);setReason('');setError('');}else onClose();
  }
  function reload(){setBooking(undefined);setError('');setRevision(n=>n+1);}
  async function cancel(){
    if(!booking || !canCancelBooking(booking) || lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      const receipt=await request<{code:string;status:string;creditsReturned?:number}>(path+'/cancel',{method:'POST',body:reason.trim()?{reason:reason.trim()}:{}});
      if(receipt?.code!==code || receipt.status!=='cancelled')throw new Error('We could not confirm the cancellation.');
      setBooking({...booking,status:'cancelled',cancellable:false});
      setNotice('Booking cancelled.'+(typeof receipt.creditsReturned==='number'?' Returned to your company: '+credits(receipt.creditsReturned)+'.':''));
      setAsking(false);onChanged();
    }catch(e){
      onError(e);
      const msg=e instanceof Error?e.message:'Unable to confirm cancellation.';
      if(e instanceof MemberApiError && e.code==='TOO_LATE_TO_CANCEL'){
        setBooking({...booking,cancellable:false});setError(msg);
      }else if(e instanceof MemberApiError && e.status>=400 && e.status<500 && !['ALREADY_CANCELLED'].includes(e.code) && e.status!==408){
        setError(msg);
      }else{
        setAsking(false);setNotice(msg+' Check the current booking status below.');reload();onChanged();
      }
    }finally{lock.current=false;setBusy(false);}
  }
  const day=booking?Date.parse(booking.date+'T12:00:00+05:30'):NaN;
  const date=Number.isFinite(day)?dateFormat.format(day):booking?.date;
  const time=booking && Number.isFinite(booking.start) && Number.isFinite(booking.mins)?timeLabel(booking.start)+'–'+timeLabel(booking.start+booking.mins):undefined;
  const limit=booking?.cancelBy?cutoff(booking.cancelBy):NaN;
  const deadline=Number.isFinite(limit)?dateFormat.format(limit)+' · '+clock.format(limit)+' IST':undefined;
  const name=placeName(booking?.room) || 'Meeting room';
  const creditText=typeof booking?.credits==='number'?credits(booking.credits):undefined;
  return <Modal transparent visible animationType="fade" onRequestClose={back}>
    <SafeAreaView style={s.overlay}><KeyboardAvoidingView style={s.container} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.card}>
        <Text accessibilityRole="header" style={s.title}>{asking?(allowed?'Cancel this booking?':'Booking cancellation'):name}</Text>
        {!!notice && <Text style={s.notice}>{notice}</Text>}
        {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
        {!booking ? <>{error?<Button title="Check booking status" action={reload}/>:<BrandLoader/>}<Button title="Close" action={back}/></> :
          asking ? <>
            <Text>{[name,date,time].filter(Boolean).join(' · ')}</Text>
            {allowed ? <>
              <Text style={s.heading}>Reason (optional)</Text>
              <TextInput accessibilityLabel="Cancellation reason" editable={!busy} value={reason} onChangeText={setReason} placeholder="For example, the meeting moved" style={s.input}/>
              <Text style={s.notice}>{booking.pay==='credits'?(creditText || 'Credits used')+' will go back to your company’s allowance.':booking.pay==='paid'?(typeof booking.total==='number'?money(booking.total):'Your payment')+' will be refunded to the original payment method.':'The room will be released.'} The booking stays on record as cancelled.</Text>
            </> : <Text style={s.notice}>{booking.status==='upcoming'?'Contact reception about cancelling this booking. The person who booked can cancel online up to 24 hours before the meeting.':'This booking is '+label(booking.status).toLowerCase()+'.'}</Text>}
            {deadline && <Text>Online cancellation deadline · {deadline}</Text>}
            {!allowed && <Fact label="Booking reference" value={code}/>}
            {allowed && <Button title={busy?'Cancelling…':'Cancel booking'} action={cancel} danger disabled={busy}/>}
            <Button title={allowed?'Keep it':'Close'} action={back} disabled={busy}/>
          </> : <>
            <Fact label="Status" value={label(booking.status)}/><Fact label="Booking reference" value={code}/>
            <Fact label="Centre" value={placeName(booking.centre)}/><Fact label="Date" value={date}/><Fact label="Time (IST)" value={time}/>
            <Fact label="Package" value={booking.package?label(booking.package):undefined}/><Fact label="People" value={booking.people?.toString()}/>
            <Fact label="Company" value={placeName(booking.client)}/><Fact label="Company credits" value={creditText}/>
            {booking.pay==='paid' && typeof booking.total==='number' && <Fact label="Total" value={money(booking.total)}/>}
            <Fact label="Note" value={booking.note}/>
            {!!booking.guests?.length && <View style={s.sectionCard}>
              <DisclosureRow bold title="Guests" icon="profile" expanded={guestsOpen} onPress={()=>{
                setGuestsOpen(!guestsOpen); setOpenGuest(null);
              }}/>
              {guestsOpen && booking.guests.map((guest,index)=>{
                const code=booking.status==='upcoming' && !guest.checkedInAt ? guest.entryCode : null;
                const expanded=!!code && openGuest===index;
                const Row=code ? Pressable : View;
                return <View key={index} style={s.guest}>
                  <View style={s.guestDivider}/>
                  <Row style={s.guestRow} {...(code ? {accessibilityRole:'button' as const,
                    accessibilityState:{expanded},onPress:()=>setOpenGuest(expanded?null:index)} : {})}>
                    <Text style={s.guestName}>{guest.name}</Text>
                    {!!guest.mobile && <Text style={s.mobile}>{guest.mobile}</Text>}
                    {!!code && <View style={expanded && s.chevronOpen}><HomeIcon name="chevron" size={13} color="#526A79"/></View>}
                  </Row>
                  {expanded && <View style={s.entryBadge}><Text selectable style={s.entryText}><Text style={s.heading}>Entry code: </Text>{code}</Text></View>}
                </View>;
              })}
            </View>}
            {booking.status==='upcoming' && <View style={s.sectionCard}>
              <Text accessibilityRole="header" style={s.heading}>Cancellation</Text>
              {deadline && <Text style={s.deadline}>Online cancellation deadline · {deadline}</Text>}
              <Button title={allowed?'Cancel booking':'Cancellation info'} danger={allowed} tone={allowed?undefined:'info'} action={()=>setAsking(true)}/>
            </View>}
            <Button title="Back" tone="back" action={back}/>
          </>}
      </ScrollView>
    </KeyboardAvoidingView></SafeAreaView>
  </Modal>;
}
const s=StyleSheet.create({
  overlay:{flex:1,backgroundColor:'rgba(13,28,48,.45)',justifyContent:'center',padding:18},
  container:{maxHeight:'95%',width:'100%',maxWidth:540,alignSelf:'center',borderRadius:20,overflow:'hidden',backgroundColor:'white'},
  card:{padding:20,gap:12},title:{fontWeight:'800',fontSize:20,color:'#10273B'},heading:{fontWeight:'700',color:'#10273B'},
  notice:{backgroundColor:'#E6F6FA',color:'#115669',padding:14,lineHeight:20,borderRadius:12},error:{color:'#A32642'},
  input:{borderWidth:1,borderColor:'#CBD8E4',borderRadius:10,padding:10},button:{borderRadius:12,borderWidth:1,borderColor:'#D3DFE7',alignItems:'center',padding:12},
  guest:{paddingLeft:14},
  guestDivider:{height:1,marginRight:14,backgroundColor:'#B9CAD3'},
  guestRow:{minHeight:44,flexDirection:'row',alignItems:'center',gap:8,paddingVertical:5},
  guestName:{flex:1,fontWeight:'600',color:'#1A3446'},
  mobile:{flexShrink:1,color:'#435D6D',fontSize:13},
  chevronOpen:{transform:[{rotate:'90deg'}]},
  entryBadge:{backgroundColor:'#CDEBF0',alignSelf:'flex-start',paddingHorizontal:9,paddingVertical:5,borderRadius:6,marginBottom:7},
  entryText:{color:'#174C5D'},
  back:{backgroundColor:'#1465BC',borderColor:'#1465BC'},
  sectionCard:{backgroundColor:'#F1F5F7',borderRadius:14,padding:12,gap:8},
  deadline:{color:'#425C6C',fontSize:13,lineHeight:19},
  info:{backgroundColor:'#E3F5F8',borderColor:'#B9E2EA'},
  danger:{borderColor:'#F1B7C0'},buttonText:{fontWeight:'700',color:'#132B43'},
});

