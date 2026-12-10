import PersonalBookingHome from './PersonalBookingHome';
import { useBillingDraft } from './useCheckoutProfile';
import { aadhaarType, useAadhaar } from './useAadhaar';
import { BrandLoader } from './Brand';
import {ScreenLoader} from './ScreenLoader';
import {emptyGuest,guestErrors,validGstin,type Guest} from '../lib/formValidation';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import Storage from '@react-native-async-storage/async-storage';
import BirthDateField from './BirthDateField';
import MemberSheet from './MemberSheet';
import TeamPassRequest from './TeamPassRequest';
import HomeIcon from './HomeIcon';
import {passWorkspace,rememberPaidPass} from '../lib/passWorkspace';
import GuestPassCheckout, { Fact, PassButton, type Hold, type Summary, terminal } from './GuestPassCheckout';
import { asMinutes, dateInKolkata, placeName, readCatalogue, request, MemberApiError, memberMessage, type Catalogue, type MemberAccount } from '../lib/memberApi';
import { timeLabel } from '../lib/roomBooking';

import { money } from '../lib/memberEvents';
import { isDiscountedPassPrice, passCharges, referencePassQuote, type PassQuotePrice } from '../lib/passCharges';

type CouponResult = {key:string; state:'loading'|'valid'|'unavailable'|'invalid'; message?:string; price?:PassQuotePrice};
const dateLabel=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',weekday:'short',timeZone:'UTC'});
const documentExample:Record<string,string>={PAN:'ABCDE1234F','Driving Licence':'DL0120231234567','Voter ID':'ABC1234567',Passport:'A1234567'};
export default function GuestPass({memberId,holder,account,onBack,onExpired,onOpenBundle,onRoom}:{onRoom:()=>void;memberId:string;holder?:{name:string;mobile:string;email:string};account:MemberAccount;onBack:()=>void;onExpired:()=>void;onOpenBundle:()=>Promise<boolean>}) {
  const [catalog,setCatalog]=useState<Catalogue>();
  const [centre,setCentre]=useState('');
  const [today,setToday]=useState(dateInKolkata);
  const [selectedDate,setDate]=useState('');
  const date=selectedDate>=today?selectedDate:today;
  const [guest,setGuest]=useState(emptyGuest);
  const [couponInput,setCouponInput]=useState('');
  const [couponResult,setCouponResult]=useState<CouponResult>();
  const quoteRequest=useRef<AbortController | null>(null);
  const [companyInvoice,setCompanyInvoice]=useState(false);
  const {company:companyName,setCompany:setCompanyName,gstin,setGstin}=useBillingDraft();
  const [consent,setConsent]=useState(false);
  const [sheet,setSheet]=useState<'centre'|'details'>();
  const [touched,setTouched]=useState<Partial<Record<keyof Guest|'company'|'gstin',boolean>>>({});
  function touch(name:keyof typeof touched){setTouched(prev=>({...prev,[name]:true}));}
  const aadhaar=guest.idType===aadhaarType;
  const check=useAadhaar(aadhaar ? guest.person.trim() : '');
  const issues=guestErrors(guest,today);
  const billingReady=!companyInvoice || (!gstin || validGstin(gstin));
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const [checkout,setCheckout]=useState<string>();
  const [drafts,setDrafts]=useState<{key:string;hold:Hold;expires:number}[]>([]);
  const [now,setNow]=useState(Date.now);
  const [summary,setSummary]=useState<Summary>();
  const [payload,setPayload]=useState<object>();
  const key=(holder?'personal-pass-order:':'guest-pass-order:')+memberId+':'+account.id;
  useEffect(()=>{const timer=setInterval(()=>setToday(dateInKolkata()),60000);return ()=>clearInterval(timer);},[]);
  useEffect(()=>{
      if(checkout)return;
    const controller=new AbortController();
    const {signal}=controller;
    let loading=false;
    async function refreshDrafts(){
      if(loading || signal.aborted)return;
      loading=true;
      try {
        const keys=(await Storage.getAllKeys()).filter(k=>k===key || k.startsWith(key+'/'));
        const entries=await Storage.multiGet(keys);
        const saved=entries.flatMap(([k,raw])=>{
          try{
            const hold:Hold=JSON.parse(raw || 'null');
            if(!hold?.attempt || !Number.isFinite(hold.started))return [];
            return [{key:k,hold,expires:hold.expiresAt ?? hold.started+300000}];
          }catch{return [];}
        }).sort((a,b)=>b.hold.started-a.hold.started);
        if(signal.aborted)return;
        setDrafts(saved.filter(d=>!d.hold.submitted && d.expires>Date.now()));
        await Promise.all(saved.map(async d=>{
          if(signal.aborted)return;
          let expires=d.expires;
          if(d.hold.order && expires>Date.now()){
            try{
              const status=await request<{order:string;status:string;item?:string;secondsLeft:number}>('/payments/'+encodeURIComponent(d.hold.order),{signal});
              if(signal.aborted || status.order!==d.hold.order)return;
              await rememberPaidPass(passWorkspace(account),status);
              if(terminal.includes(status.status))expires=0;
              else if(status.status==='awaiting_payment' && Number.isFinite(status.secondsLeft))expires=Date.now()+status.secondsLeft*1000;
              else {setDrafts(list=>list.filter(x=>x.key!==d.key));return;}
            }catch{return;}
          }
          if(signal.aborted)return;
          if(expires<=Date.now()){
            setDrafts(list=>list.filter(x=>x.key!==d.key));
            await Storage.removeItem(d.key);
          }else{
            setDrafts(list=>list.map(x=>x.key===d.key?{...x,expires}:x));
          }
        }));
      }catch{/* Retry on the next refresh. */}finally{loading=false;}
    }
    void refreshDrafts();
    const tick=setInterval(()=>setNow(Date.now()),1000);
    const refresh=setInterval(()=>void refreshDrafts(),15000);
    const app=AppState.addEventListener('change',state=>{if(state==='active'){setNow(Date.now());void refreshDrafts();}});
    return ()=>{controller.abort();clearInterval(tick);clearInterval(refresh);app.remove();};
  },[account,key,checkout]);
  useEffect(()=>{
    const ctl=new AbortController();
    readCatalogue(centre?date:today,ctl.signal,centre).then(data=>{if(!ctl.signal.aborted){setCatalog(data);setError('');}})
      .catch(err=>{if(!ctl.signal.aborted){setError(err.message);if(err.code==='NOT_SIGNED_IN')onExpired();}});
    return ()=>ctl.abort();
  },[centre,date,today,retry,onExpired]);
  const firstCentre=catalog?.centres[0];
  const code=centre || catalog?.centre?.code || (typeof firstCentre==='string'?firstCentre:firstCentre?.code) || '';
  const selected=catalog?.centres.find(c=>(typeof c==='string'?c:c.code)===code) ?? catalog?.centre;
  const hours=catalog?.date===date && catalog.centre?.code===code ? catalog.centre : undefined;
  const enteredCode=couponInput.trim();
  const quoteKey=JSON.stringify([account.id,code,date,enteredCode]);
  const currentQuote=couponResult?.key===quoteKey ? couponResult : undefined;
  const reference=currentQuote?.state==='unavailable' ? referencePassQuote(placeName(selected),enteredCode) : undefined;
  const preview=currentQuote?.price ?? reference;
  const coupon=currentQuote?.state==='valid' || currentQuote?.state==='unavailable' ? enteredCode : '';
  const ready=(aadhaar ? !!check.code : consent) && billingReady && Object.keys(issues).length===0 && (!enteredCode || !!coupon);
  useEffect(()=>()=>quoteRequest.current?.abort(),[quoteKey, sheet]);

  async function applyCoupon() {
    if (!code || !enteredCode) return;
    quoteRequest.current?.abort();
    const controller=new AbortController();
    quoteRequest.current=controller;
    setCouponResult({key:quoteKey,state:'loading'});
    try {
      const data=await request<{ok:boolean;price?:PassQuotePrice;message?:string}>('/daypass/quote',{
        method:'POST',body:{centre:code,coupon:enteredCode},signal:controller.signal});
      if (controller.signal.aborted) return;
      if (data?.ok===false) {
        setCouponResult({key:quoteKey,state:'invalid',message:memberMessage(data.message,'This discount code could not be applied.')});
      } else if (data?.ok===true && isDiscountedPassPrice(data.price)) {
        setCouponResult({key:quoteKey,state:'valid',price:data.price});
      } else {
        setCouponResult({key:quoteKey,state:'unavailable',message:'Savings are unavailable right now. This code will be checked at checkout.'});
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof MemberApiError && error.code==='NOT_SIGNED_IN') { onExpired(); return; }
      const invalid=error instanceof MemberApiError && error.status>=400 && error.status<500 && /coupon|discount/i.test(error.code);
      setCouponResult({key:quoteKey,state:invalid?'invalid':'unavailable',message:invalid ? error.message :
        'Savings are unavailable right now. This code will be checked at checkout.'});
    }
  }
  const dates=Array.from({length:7},(_,i)=>new Date(Date.parse(today+'T12:00:00Z')+i*86400000).toISOString().slice(0,10));
  function field(name:keyof Guest,label:string,placeholder?:string) {
    return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} placeholder={placeholder}
      value={guest[name]} onBlur={()=>touch(name)} onChangeText={value=>setGuest(old=>({...old,[name]:value}))} style={s.input} autoCorrect={false}
      autoCapitalize={name==='person'?'words':name==='idRef'?'characters':'none'} keyboardType={name==='phone'?'phone-pad':name==='email'?'email-address':'default'}/>
      {!!issues[name] && (!!guest[name] || touched[name]) && <Text accessibilityLiveRegion="polite" style={s.error}>{issues[name]}</Text>}</View>;
  }
  function options(name:'nationality'|'idType',items:string[]) {
    return <View style={s.chips}>{items.map(item=><Pressable accessibilityRole="radio" accessibilityState={{checked:guest[name]===item}}
      key={item} onPress={()=>setGuest(old=>old[name]===item?old:{...old,[name]:item,idRef:'',...(name==='nationality'?{visa:'',idType:item==='Foreign'?'Passport':'PAN'}:{})})}
      style={[s.pill,guest[name]===item && s.active]}><Text style={guest[name]===item?s.light:s.title}>{item}</Text></Pressable>)}</View>;
  }
  function resetGuestDetails() {
    setGuest(emptyGuest);
    setTouched({});
    setConsent(false);
    quoteRequest.current?.abort();setCouponInput('');setCouponResult(undefined);
    setCompanyInvoice(false);
    setCompanyName(undefined);
    setGstin(undefined);
  }
  function leaveCheckout(_held:boolean, previous?:boolean) {
    resetGuestDetails();
    setSheet(previous && payload ? 'details' : undefined);
    setDrafts([]);
    setNow(Date.now());
    setPayload(undefined);
    setSummary(undefined);
    setCheckout(undefined);
  }
  function startCheckout(){
        if(!ready)return;
        const {visa,...holder}=guest;
        if(aadhaar) {
          if(!check.code)return;
          setPayload({centre:code,date,person:guest.person.trim(),phone:guest.phone.replace(/[\s()-]/g,''),nationality:'Indian',idType:aadhaarType,aadhaarCheck:check.code,...(coupon.trim() && {coupon:coupon.trim()})});
        } else setPayload({...holder,person:guest.person.trim(),phone:guest.phone.replace(/[\s()-]/g,''),email:guest.email.trim(),idRef:guest.idRef.trim(),
          ...(guest.nationality==='Foreign'?{visa:visa.trim()}:{}),centre:code,date,consent:true,...(coupon.trim() && {coupon:coupon.trim()})});
        setSummary({visitor:guest.person,centre:placeName(selected),date,document:guest.idType});
        setSheet(undefined);setCheckout(key+'/'+randomUUID());
  }
  if(checkout)return <GuestPassCheckout scope={passWorkspace(account)} key={checkout} personal={!!holder} storageKey={checkout} payload={payload} summary={summary} coupon={coupon} passQuote={currentQuote?.price}
    billing={companyInvoice?{companyName:companyName.trim(),gstin:gstin.trim()}:undefined}
    onCouponError={message=>{setCouponResult({key:quoteKey,state:'invalid',message});setSheet('details');setCheckout(undefined);setPayload(undefined);setSummary(undefined);}}
    onExpired={onExpired} onBack={leaveCheckout}/>;
  if(!catalog && !error && !drafts.length)return <ScreenLoader label={holder?'Loading day passes':'Loading guest day passes'}/>;
  const bookingCard = <View style={s.card}>
      {!catalog && !error && <BrandLoader/>}
      {!!error && <><Text accessibilityRole="alert" style={s.error}>{error}</Text><PassButton secondary label="Retry" onPress={()=>setRetry(n=>n+1)}/></>}
      {catalog && <>
        <Text style={s.label}>Centre</Text><Pressable accessibilityRole="button" accessibilityLabel={'Choose centre, '+placeName(selected)} onPress={()=>setSheet('centre')} style={s.centrePicker}>
          <Text style={s.centreName}>{placeName(selected)||'Choose centre'}</Text><Text style={s.centreName}>⌄</Text></Pressable>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dates}>
          {dates.map((value,i)=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:value===date}} onPress={()=>{
            setCentre(code);setDate(value);
          }} style={[s.pill,value===date && s.active]}><Text style={value===date?s.light:s.title}>{i===0?'Today':i===1?'Tomorrow':dateLabel.format(new Date(value+'T12:00:00Z'))}</Text></Pressable>)}
        </ScrollView>
        <View style={s.row}><HomeIcon name="passCard" color="#009CB8"/><View style={s.copy}><Text style={s.title}>{placeName(selected)}</Text>
          <Text style={s.note}>One full day{hours && hours.open!=null && hours.close!=null?' · '+timeLabel(asMinutes(hours.open))+'–'+timeLabel(asMinutes(hours.close)):''} · Availability checked at checkout</Text></View></View>
        {[['Day pass','1 full day'],['GST','18%'],['Total','At checkout']].map(([k,v])=><View key={k} style={s.fact}><Text style={s.note}>{k}</Text><Text style={s.title}>{v}</Text></View>)}
        <PassButton label={holder?'Continue':'Continue with guest details'} disabled={!code || !!error} onPress={()=>setSheet('details')}/>
      </>}
    </View>;
  return <>
    {!holder && <><View style={s.row}><Pressable accessibilityRole="button" accessibilityLabel="Back to Home" onPress={onBack} style={s.back}><Text style={s.title}>‹</Text></Pressable>
      <Text accessibilityRole="header" style={s.heading}>Guest day pass</Text></View>
    <Text style={s.intro}>Your seat is already yours. A guest pass gives a visitor access to your chosen centre for one day.</Text></>}
    {drafts.filter(d=>(d.key===key || d.key.startsWith(key+'/')) && d.expires>now).map(d=>{
      const seconds=Math.max(0,Math.ceil((d.expires-now)/1000));
      return <View key={d.key} style={s.card}><Text accessibilityRole="header" style={s.draftTitle}>Payment draft</Text>
        <Text>{[d.hold.centre || (holder?'Day pass':'Guest day pass'),d.hold.date].filter(Boolean).join(' · ')}</Text>
        <Text style={s.draftTimer}>Hold expires in {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</Text>
        <PassButton label="Resume checkout" onPress={()=>{if(Date.now()<d.expires)setCheckout(d.key);}}/></View>;
    })}
    {holder?<PersonalBookingHome name={holder.name} account={account} onDay={()=>setSheet("centre")} onRoom={onRoom} onExpired={onExpired}>{bookingCard}</PersonalBookingHome>:bookingCard}
    {holder?<TeamPassRequest centre={code} centres={catalog?.centres ?? []} onExpired={onExpired} onOpenBundle={onOpenBundle}/>:<Text style={s.notice}>Your guest should bring the identity document they enter here to reception.</Text>}
    {sheet==='centre' && <MemberSheet title="Choose centre" onClose={()=>setSheet(undefined)}>
      {catalog?.centres.map(c=>{const id=typeof c==='string'?c:c.code;return <PassButton key={id} secondary={id!==code} label={placeName(c)} onPress={()=>{setCentre(id);setSheet(undefined);}}/>;})}
    </MemberSheet>}
    {sheet==='details' && <MemberSheet title={holder?'Your day pass details':'Guest details'} onClose={()=>{resetGuestDetails();setSheet(undefined);}}>
      <Text style={s.note}>{holder?'Use the details on the ID you will show at reception.':'Use the details on the ID your guest will show at reception.'}</Text>
      {field('person','Full name as on the ID')}{field('phone','Mobile number')}{!aadhaar && field('email','Email address')}
      <Text style={s.label}>Nationality</Text>{options('nationality',['Indian','Foreign'])}
      <Text style={s.label}>Identity document</Text>{options('idType',guest.nationality==='Foreign'?['Passport']:[aadhaarType,'PAN','Driving Licence','Voter ID','Passport'])}
      {aadhaar ? <View>{!check.code && <PassButton disabled={check.busy || !guest.person.trim()} label={check.pending?'Open DigiLocker':check.retry?'Try again':'Verify with DigiLocker'} onPress={()=>{
        if(check.pending && check.url) void Linking.openURL(check.url).catch(()=>setError('Unable to open DigiLocker on this device.'));
        else void check.start(url=>Linking.openURL(url));
      }}/>}<Text accessibilityLiveRegion="polite">{check.message}</Text></View> : <>{field('idRef',guest.idType+' number',guest.nationality==='Foreign'?'As printed on your passport':'e.g. '+documentExample[guest.idType])}<BirthDateField value={guest.dob} latest={today} onSelect={dob=>setGuest(prev=>({...prev,dob}))}/>{!!guest.dob && issues.dob && <Text style={s.error}>{issues.dob}</Text>}{guest.nationality==='Foreign' && field('visa','Visa reference')}
      <View style={s.row}><Switch accessibilityLabel="Guest consent" value={consent} onValueChange={setConsent}/>
        <Text style={[s.note,s.copy]}>{holder?'I agree to share my details with Nukleus for this visit.':'I have the guest’s consent to share these details with Nukleus for this visit.'}</Text></View></>}
        <Text style={s.label}>Discount code</Text>
        <View style={s.row}><TextInput style={[s.input,s.copy]} value={couponInput} placeholder="OPTIONAL" accessibilityLabel="Discount code"
          autoCapitalize="characters" autoCorrect={false} onChangeText={v=>{quoteRequest.current?.abort();setCouponInput(v);setCouponResult(undefined);}}/>
          <PassButton secondary label={currentQuote?.state==='loading'?'Checking…':'Apply'} disabled={!enteredCode || !code || currentQuote?.state==='loading'} onPress={()=>void applyCoupon()}/></View>
        {!!currentQuote?.message && <Text accessibilityLiveRegion="polite" style={currentQuote.state==='invalid'?s.error:s.note}>{reference?'Estimated savings at the reception tariff. Checkout confirms the total.':currentQuote.message}</Text>}
        {preview && <View style={s.quote} accessibilityLiveRegion="polite">
          {passCharges(undefined,preview,preview.total,coupon)?.map(([label,value])=>
            <Fact key={label} label={label} covered={typeof value==='number' && value<0}
              value={typeof value==='number' ? (value<0?'−'+money(-value):money(value)) : value}/>)}
          <Fact label="To pay" value={money(preview.total)} strong/>
        </View>}
      <View style={s.row}><Switch accessibilityLabel="Invoice to a company" value={companyInvoice} onValueChange={setCompanyInvoice}/><Text>Invoice to a company</Text></View>
      {companyInvoice && <><TextInput style={s.input} accessibilityLabel="Company name" placeholder="Company name" value={companyName} onBlur={()=>touch('company')} onChangeText={setCompanyName}/>
        <TextInput style={s.input} accessibilityLabel="GSTIN" placeholder="GSTIN" value={gstin} onChangeText={v=>setGstin(v.toUpperCase())} maxLength={15} onBlur={()=>touch('gstin')}/>{!!gstin && !validGstin(gstin) && <Text style={s.error}>Enter the 15-character GSTIN.</Text>}</>}
      <Text style={s.note}>Continuing holds your place for five minutes while you pay.</Text>
      <PassButton label="Continue to checkout" disabled={!ready} onPress={startCheckout}/>
    </MemberSheet>}
  </>;
}
const s=StyleSheet.create({quote:{gap:3,padding:12,borderRadius:12,backgroundColor:'#F4F8FB'},centrePicker:{minHeight:48,paddingHorizontal:14,borderRadius:13,backgroundColor:'#DCF4F6',borderColor:'#9DD8DF',borderWidth:1,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},centreName:{fontWeight:'700',color:'#085D6A'},row:{flexDirection:'row',alignItems:'center',gap:10},copy:{flex:1,minWidth:0},field:{gap:6},
  draftTitle:{color:'#102339',fontSize:18,lineHeight:24,fontWeight:'800'},
  draftTimer:{alignSelf:'flex-start',color:'#76430A',backgroundColor:'#FFF1D9',paddingHorizontal:10,paddingVertical:4,borderRadius:8,fontSize:13,fontWeight:'600',fontVariant:['tabular-nums']},
  heading:{fontSize:20,fontWeight:'800',color:'#102339'},title:{color:'#142A40',fontWeight:'700',fontSize:14},label:{fontSize:13,fontWeight:'600',color:'#4D6375'},
  back:{backgroundColor:'white',padding:12,borderRadius:12},card:{backgroundColor:'white',borderRadius:18,padding:16,gap:12,boxShadow:'0 3px 8px rgba(16,35,57,.07)'},
  intro:{backgroundColor:'#DFF3F8',color:'#075A74',padding:15,borderRadius:14,lineHeight:21},notice:{backgroundColor:'#FFF2DF',color:'#845019',padding:15,borderRadius:14,lineHeight:20},
  dates:{gap:7},chips:{flexDirection:'row',gap:6,flexWrap:'wrap'},pill:{paddingHorizontal:12,paddingVertical:9,borderRadius:16,backgroundColor:'#EEF4F7'},
  active:{backgroundColor:'#102339'},light:{color:'white',fontWeight:'700'},note:{color:'#516879',fontSize:13,lineHeight:19},error:{color:'#A33140'},
  fact:{flexDirection:'row',justifyContent:'space-between',borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#DCE5EA',paddingVertical:4},
  input:{backgroundColor:'white',borderColor:'#D6E1E9',borderWidth:1,minHeight:46,borderRadius:12,paddingHorizontal:12,fontSize:15,color:'#13273C'}});
