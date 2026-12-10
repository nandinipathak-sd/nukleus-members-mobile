import { BrandLoader } from './Brand';
import {passCharges, referencePassQuote, type PassQuotePrice} from '../lib/passCharges';
import type { ReactNode } from 'react';
import BookingConfirmation from './BookingConfirmation';
import {gstLabel} from '../lib/roomBooking';
import {useAadhaar} from './useAadhaar';
import IssuedVisit from './IssuedVisit';
import {useCheckoutProfile} from './useCheckoutProfile';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {rememberPaidPass} from '../lib/passWorkspace';
import ReceptionQr from './ReceptionQr';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import { randomUUID } from 'expo-crypto';
import Storage from '@react-native-async-storage/async-storage';
import { memberMessage, MemberApiError, request } from '../lib/memberApi';
import { money, amountKnown } from '../lib/memberEvents';

type PriceRow=[string,string|number];
type ImsPrice = {gross?:number;discount?:number;net:number;gst:number;gstRate?:number;total:number};
function moneyRows(value:unknown, price?:ImsPrice, amount?:number):PriceRow[]{
  const rows:PriceRow[]=Array.isArray(value)?value.filter((r):r is PriceRow=>Array.isArray(r) && typeof r[0]==='string' &&
    /^(?:room|price|day pass|base price|subtotal|taxable|discount|coupon discount|[ics]?gst|tax|total|grand total|to pay|amount payable)\b/i.test(r[0].trim()) &&
    (typeof r[1]==='number'?Number.isFinite(r[1]):typeof r[1]==='string' && /^(?:INR\s*)?[−+₹\d.,()\s-]+$/i.test(r[1]))):[];
  if(price && price.total===amount && Number.isFinite(price.net) && Number.isFinite(price.gst)){
    const breakdown:PriceRow[]=[];
    if(typeof price.gross==='number' && price.discount && price.discount>0)
      breakdown.push(['Price before discount',price.gross],['Discount',-price.discount]);
    breakdown.push(['Price before GST',price.net],[gstLabel(price),price.gst]);
    return breakdown;
  }
  return rows;
}
const methods=[
  {id:'credit',label:'Credit card',hint:'Pay by credit card',instrument:{method:'card',types:['credit']}},
  {id:'debit',label:'Debit card',hint:'Pay by debit card',instrument:{method:'card',types:['debit']}},
  {id:'upi',label:'UPI',hint:'Open a UPI app',instrument:{method:'upi',flows:['intent']}},
  {id:'qr',label:'Scan QR',hint:'Scan with another device',instrument:{method:'upi',flows:['qr']}},
] as const;
type Method=typeof methods[number];
type Gateway = {key:string;orderId:string;amount:number};
export type Hold = {proformaNumber?:string;attempt:string;started:number;expiresAt?:number;order?:string;mode?:string;coupon?:string;submitted?:boolean;companyInvoice?:boolean;centre?:string;date?:string;roomName?:string;schedule?:string;breakdown?:{amount:number;lines:PriceRow[]}};
export type Summary = {visitor:string;centre:string;date:string;document:string;schedule?:string};
type Status = {message?:string;paymentId?:string;proformaNumber?:string;order:string;status:string;amount:number;secondsLeft:number;gateway?:Gateway;item?:string;summary?:string;price?:ImsPrice;lines?:PriceRow[]};
export const terminal = ['paid','expired','failed','refunded','cancelled'];
export function PassButton({label,onPress,disabled=false,secondary=false}:{label:string;onPress:()=>void;disabled?:boolean;secondary?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} onPress={onPress}
    style={{backgroundColor:secondary?'#F0F5FA':'#1662CC',opacity:disabled?.5:1,borderRadius:13,minHeight:46,justifyContent:'center',alignItems:'center',paddingHorizontal:13}}>
    <Text style={{fontWeight:'700',color:secondary?'#16354D':'white'}}>{label}</Text></Pressable>;
}
function gatewayHtml(g:Gateway,method:Method) {
  const display={blocks:{selected:{name:method.label,instruments:[method.instrument]}},sequence:['block.selected'],preferences:{show_default_blocks:false}};
  const config=JSON.stringify({key:g.key,order_id:g.orderId,amount:g.amount,currency:'INR',name:'Nukleus',webview_intent:method.id==='upi',config:{display}}).replace(/</g,'\\u003c');
  return '<meta name="viewport" content="width=device-width,initial-scale=1"><script src="https://checkout.razorpay.com/v1/checkout.js"></script><script>'+
    'function send(v){window.ReactNativeWebView.postMessage(JSON.stringify(v))}try{var o='+config+
    ';o.handler=function(proof){send({proof:proof})};o.modal={ondismiss:function(){send({dismiss:true})}};new Razorpay(o).open()}catch(e){send({error:true})}</script>';
}
export default function GuestPassCheckout({bookedBy,eventTitle,renderPaidTicket,scope,storageKey,payload,summary,onBack,onExpired,personal=false,booking,reviewPrice,passQuote,coupon="",billing,onCouponError}: {bookedBy?:string;eventTitle?:string;renderPaidTicket?:(reference?:string)=>ReactNode;scope?:string;coupon?:string;billing?:{companyName:string;gstin:string};onCouponError?:(message:string)=>void;storageKey:string;payload?:object;summary?:Summary;onBack:(held:boolean,previous?:boolean)=>void;onExpired:()=>void;personal?:boolean;booking?:string;reviewPrice?:ImsPrice;passQuote?:PassQuotePrice}) {
  const backLabel=eventTitle?'Back to events':booking?'Back to rooms':'Back to day pass';
  const [resumeCode,setResumeCode]=useState<string>();
  const resumed=useAadhaar('',resumeCode);
  const [showItem,setShowItem]=useState(false);
  const {email,notice}=useCheckoutProfile();
  const [hold,setHold]=useState<Hold|null>();
  const [status,setStatus]=useState<Status>();
  const [mode,setMode]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [widget,setWidget]=useState<Gateway>();
  const [method,setMethod]=useState<Method>(methods[2]);
  const paymentSource=useMemo(()=>widget?{html:gatewayHtml(widget,method)}:undefined,[widget,method]);
  const [refresh,setRefresh]=useState(0);
  const lock=useRef(false);
  const autoStarted=useRef(false);
  const [expanded,setExpanded]=useState(false);
  const [deadline,setDeadline]=useState(0);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(status?.status!=='awaiting_payment')return;
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[status?.status]);
  const fallback=useRef<Gateway|undefined>(undefined);

  useEffect(()=>{
    const ctl=new AbortController();
    Promise.all([Storage.getItem(storageKey),request<{mode:string}>('/payment-settings',{signal:ctl.signal})])
      .then(([raw,settings])=>{if(!ctl.signal.aborted){setMode(settings.mode);setHold(raw?JSON.parse(raw):null);}})
      .catch(err=>{if(!ctl.signal.aborted){setError(err.message);if(err.code==='NOT_SIGNED_IN')onExpired();}});
    return ()=>ctl.abort();
  },[storageKey,onExpired,refresh]);
  useEffect(()=>{
    if(!hold)return;
    const ctl=new AbortController();let timer:ReturnType<typeof setTimeout>;
    let receiptDeadline=0;
    async function poll(h:Hold) {
      try {
        if(h.order) {
          const data=await request<Status>('/payments/'+encodeURIComponent(h.order),{signal:ctl.signal});
          if(ctl.signal.aborted)return;
          if(data?.order!==h.order || !data.status)throw new Error('We could not confirm the order status.');
          setDeadline(Date.now()+Math.max(0,data.secondsLeft || 0)*1000);setNow(Date.now());
          setStatus(data);
          if(scope && !receiptDeadline)await rememberPaidPass(scope,data);
          if(terminal.includes(data.status)){
            if(!['paid','refunded'].includes(data.status) || data.proformaNumber)return;
            receiptDeadline ||= Date.now()+120000;
          }
        } else {
          const result=await request<{order?:string;mode?:string}>('/checkout-recovery?attempt='+encodeURIComponent(h.attempt),{signal:ctl.signal});
          if(ctl.signal.aborted)return;
          if(result?.order){
            const found={...h,order:result.order,mode:result.mode};
            await Storage.setItem(storageKey,JSON.stringify(found));if(!ctl.signal.aborted)setHold(found);return;
          }
          if(Date.now()-h.started>315000){await Storage.removeItem(storageKey);if(!ctl.signal.aborted)setHold(null);return;}
        }
      }catch(err){if(!ctl.signal.aborted){setError(err instanceof Error?err.message:'Unable to check order.');if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();}}
      const delay=receiptDeadline?10000:3500;
      if(!ctl.signal.aborted && (!receiptDeadline || Date.now()+delay<=receiptDeadline+500))timer=setTimeout(()=>void poll(h),delay);
    }
    void poll(hold);return ()=>{ctl.abort();clearTimeout(timer);};
  },[hold,scope,storageKey,onExpired]);
  async function run(fn:()=>Promise<void>) {
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try{await fn();}catch(err){setError(err instanceof Error?err.message:'Please try again.');if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();}
    finally{lock.current=false;setBusy(false);}
  }
  async function create() {
    if(!payload || hold!==null || !['live','simulated'].includes(mode))return;
    const attempt={attempt:randomUUID(),started:Date.now(),...(!booking && {coupon:coupon.trim()}),companyInvoice:!!billing?.gstin,centre:summary?.centre,date:summary?.date,roomName:booking,schedule:summary?.schedule};
    await Storage.setItem(storageKey,JSON.stringify(attempt));
    try {
      const reply=await request<{proformaNumber?:string;order:string;mode:string;amount:number;gateway?:Gateway;price?:ImsPrice;lines?:[string,string|number][]}>('/payments/order',{
        method:'POST',checkoutAttempt:attempt.attempt,body:{purpose:eventTitle?'event':booking?'booking':'daypass',payload:!booking && coupon.trim()?{...payload,coupon:coupon.trim()}:payload,...(billing && {billing:{company_name:billing.companyName,gstin:billing.gstin}})}});
      if(!reply?.order)throw new Error('Checking whether your order was created.');
      let rows=moneyRows(reply.lines,reply.price ?? (booking ? reviewPrice : undefined),reply.amount);
      if (!booking && !eventTitle) {
        const details=passCharges(reply.lines,reply.price,reply.amount,coupon);
        const hasPricing=rows.some(([label])=>!/^(total|grand total|to pay|amount payable)$/i.test(label.trim()));
        const quoted=!hasPricing && passQuote?.total===reply.amount ? passCharges(undefined,passQuote,reply.amount,coupon) : undefined;
        rows=details ?? quoted ?? rows;
      }
      const saved={...attempt,order:reply.order,proformaNumber:typeof reply.proformaNumber==='string'?reply.proformaNumber.trim():undefined,mode:reply.mode,breakdown:amountKnown(reply.amount)?{amount:reply.amount,lines:rows}:undefined};
      await Storage.setItem(storageKey,JSON.stringify(saved));fallback.current=reply.gateway;

      setHold(saved);
    }catch(err){
      if(err instanceof MemberApiError && /Aadhaar check is not finished/i.test(err.message) && 'aadhaarCheck' in payload && typeof payload.aadhaarCheck==='string') setResumeCode(payload.aadhaarCheck);
      if(err instanceof MemberApiError && err.status>=400 && err.status<500 && err.status!==408)await Storage.removeItem(storageKey);
      else setHold(attempt);
      if(coupon && onCouponError && err instanceof MemberApiError && err.status>=400 && err.status<500 && err.status!==408 && /coupon|discount code|promo code/i.test(err.code+' '+err.message)){
        onCouponError(err.message);return;
      }
      throw err;
    }
  }
  useEffect(()=>{
    if(!payload || hold!==null || autoStarted.current || !['live','simulated'].includes(mode))return;
    autoStarted.current=true;
    void run(create);
  });
  async function pay() {
    if(!hold?.order || hold.submitted)return;
    const [latest,settings]=await Promise.all([request<Status>('/payments/'+encodeURIComponent(hold.order)),request<{mode:string}>('/payment-settings')]);
    setStatus(latest);
    if(latest.order!==hold.order || latest.status!=='awaiting_payment' || !(latest.secondsLeft>0))throw new Error('Check the current order status before paying.');
    if(hold.mode==='simulated' && settings.mode==='simulated'){
      await request('/payments/'+encodeURIComponent(hold.order)+'/simulate',{method:'POST',body:{outcome:'paid'}});return;
    }
    const g=latest.gateway ?? fallback.current;
    if(settings.mode!=='live'||hold.mode!=='live'||!g?.key||!g.orderId||!Number.isSafeInteger(g.amount)||g.amount<=0||g.amount!==Math.round(latest.amount*100))throw new Error('Payment is unavailable for this order.');
    setWidget(g);
  }
  const finished=!!status && terminal.includes(status.status);
  const remaining=Math.max(0,Math.ceil((deadline-now)/1000));
  const awaiting=status?.status==='awaiting_payment' && !hold?.submitted;
  const canPay=awaiting && remaining>0 && !!hold?.order && hold.mode===mode && ['live','simulated'].includes(mode);
  const amount=amountKnown(status?.amount)?status.amount:hold?.breakdown?.amount;
  const total=amountKnown(amount)?money(amount):undefined;
  const confirmedRows=(!booking && !eventTitle ? passCharges(status?.lines,status?.price,status?.amount,hold?.coupon) : undefined) ?? moneyRows(status?.lines,status?.price ?? (booking?reviewPrice:undefined),status?.amount);
  const storedRows=hold?.breakdown?.amount===amount ? hold?.breakdown?.lines ?? [] : [];
  const useStored=storedRows.some(([label])=>/^discount/i.test(label)) && !confirmedRows.some(([label])=>/^discount/i.test(label));
  const imsLines=(confirmedRows.length && !useStored?confirmedRows:storedRows).filter(([k])=>! /^(total|grand total|to pay|amount payable)$/i.test(k.trim()));
  const reference=hold && !(booking || hold.roomName || eventTitle) && !imsLines.length && !status?.price ? referencePassQuote(hold.centre ?? summary?.centre,hold.coupon) : undefined;
  const estimated=reference && reference.total===amount ? passCharges(undefined,reference,amount,hold?.coupon) : undefined;
  const lines=estimated ?? imsLines.slice();
  const couponApplied=!!hold?.coupon && lines.some(([label,value])=>/discount/i.test(label) &&
    Math.abs(typeof value==='number'?value:Number(value.replace(/[^0-9.]/g,'')))>0);
  if(hold && !eventTitle && !(booking || hold.roomName) && amountKnown(amount) && !lines.some(([label])=>/gst|tax/i.test(label))){
    const totalPaise=Math.round(amount*100);
    const basePaise=Math.round(totalPaise/1.18);
    if(!lines.some(([label])=>/price|base|subtotal|day pass/i.test(label)))
      lines.push(['Day pass before GST',basePaise/100]);
    lines.push(['GST at 18%',(totalPaise-basePaise)/100]);
  }
  const leave=(previous=false)=>void run(async()=>{
    if(finished)await Storage.removeItem(storageKey);
    else if(hold && awaiting && deadline)await Storage.setItem(storageKey,JSON.stringify({...hold,expiresAt:deadline}));
    onBack(!finished && !!hold,previous && !finished && !!payload);
  });
  useEffect(()=>{
    const listener=BackHandler.addEventListener('hardwareBackPress',()=>{if(!busy)leave(true);return true;});
    return ()=>listener.remove();
  });
  const receiptNumber = status && status.order === hold?.order && typeof status.proformaNumber === 'string' ? status.proformaNumber.trim() : '';
  const proformaNumber = receiptNumber || (typeof hold?.proformaNumber === 'string' ? hold.proformaNumber.trim() : undefined);
  const stateLabel=status?.status==='paid'?'Payment received':status?.status==='expired'?'Hold expired':
    hold?.submitted || status?.status==='confirming'?'Confirming payment':awaiting?'Awaiting payment':status?.status.replaceAll('_',' ');
  if (hold?.order && status?.order === hold.order && status.status === 'paid') {
    const room = hold.roomName || booking;
    const centre = hold.centre || summary?.centre;
    const title = eventTitle ? 'Event booked' : room ? 'Room booked' : personal ? 'Day pass booked' : 'Guest pass booked';
    return <BookingConfirmation title={status.item ? title : 'Payment received'}
      subtitle={[eventTitle || room, centre].filter(Boolean).join(' · ')} date={hold.date || summary?.date}
      schedule={hold.schedule || summary?.schedule}
      referenceLabel={status.item ? (eventTitle ? 'Ticket reference' : room ? 'Booking reference' : 'Pass reference') : 'Order reference'}
      reference={status.item || status.order}
      action={<PassButton label={backLabel} disabled={busy} onPress={()=>leave()}/>}>
      {room && <Fact label="Booked by" value={bookedBy}/>}
      {!room && <Fact label="Visitor" value={summary?.visitor}/>}
      <Fact label="Purchase" value={status.summary}/>
      <Fact label="Payment reference" value={status.paymentId}/>
      {!!status.message && <Text>{status.message}</Text>}
      <Fact label="Amount paid" value={total} strong covered/>
        <Fact label="Pro forma number" value={proformaNumber && (proformaNumber+(email ? ", emailed to you" : ""))}/>
      {!eventTitle && !!status.item && <PassButton secondary label={room?'Open booking':'Open pass'} onPress={()=>setShowItem(true)}/>}
      {showItem && !!status.item && <IssuedVisit code={status.item} room={!!room} onClose={()=>setShowItem(false)}/>}
      {eventTitle && renderPaidTicket?.(status.item)}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    </BookingConfirmation>;
  }
  return <View style={s.stack}>
    <View style={s.row}><Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="Previous step" style={s.back} onPress={()=>leave(true)}><Text style={s.heading}>‹</Text></Pressable>
      <Text style={[s.heading,{flex:1}]}>{awaiting && total?'Pay '+total:eventTitle?'Event checkout':booking?'Room checkout':'Day pass checkout'}</Text><Text style={s.muted}>Secure</Text></View>
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.heading}>What is being paid for</Text>
      <Text style={s.title}>{eventTitle || hold?.roomName || booking || (personal?'Your day pass':'Guest day pass')}</Text>
      <Fact label="Centre" value={hold?.centre || summary?.centre || status?.summary?.match(/^Day pass\s*[·-]\s*(.+)$/i)?.[1]}/>
      <Fact label={eventTitle?'Ticket reference':booking?'Booking reference':'Pass reference'} value={status?.status==='paid'?status.item:undefined}/>
      <Fact label="Visit date" value={hold?.date || summary?.date}/>
      <Fact label="Visitor" value={summary?.visitor}/>
      <Fact label="Identity document" value={summary?.document}/>
      {!finished && !!notice && <Text style={s.muted}>{notice}</Text>}
      {!!status?.message && <Text>{status.message}</Text>}
      {finished && <><Fact label="Purchase" value={status?.summary}/><Fact label="Payment reference" value={status?.paymentId}/></>}
      {!hold && reviewPrice && <><Fact label="Room before GST" value={money(reviewPrice.net)}/><Fact label={gstLabel(reviewPrice)} value={money(reviewPrice.gst)}/><Fact label="Total to pay" value={money(reviewPrice.total)} strong/></>}
      {hold && <>
        <Fact label="Payment status" value={memberMessage(stateLabel,'Checking payment status…')}/>
        <Fact label="Pro forma number" value={proformaNumber}/>
        {total && <Text accessibilityRole="header" style={s.title}>Payment breakdown</Text>}
        {total && !lines.length && <Text style={s.muted}>An itemised breakdown is unavailable for this order.</Text>}
        {!!hold.coupon && !couponApplied && <Fact label="Coupon submitted" value={hold.coupon}/>}
        {estimated && <Text>Estimated split using the reception tariff. The order total is confirmed.</Text>}
        {lines.map(([label,value],i)=><Fact key={i} label={memberMessage(label,'Order charge')} covered={/^Discount/.test(label)} value={typeof value==='number'?(value<0?'−'+money(-value):money(value)):value}/>)}
        <Fact label={status?.status==='paid'?'Amount paid':'To pay'} value={total} strong/>
        {!finished && <Text style={s.muted}>Razorpay may add a small convenience fee for some cards and UPI apps.</Text>}
        {!!hold.order && <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)} style={s.reference}>
          <Text style={s.muted}>{expanded?'▾':'▸'} Order reference</Text></Pressable>}
        {expanded && <Text selectable>{hold.order}</Text>}
      </>}
    </View>
    {awaiting && <View style={s.timer}><View style={s.ring}/><View style={{flex:1}}><Text style={s.clock}>{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</Text>
      <Text style={s.timerNote}>{remaining?'Complete payment before your hold expires.':'Checking your reservation…'}</Text></View></View>}
    {awaiting && hold && <View style={s.card}>
      {hold.mode==='live' && <>
        <Text accessibilityRole="header" style={s.title}>How would you like to pay?</Text>
        <View style={s.methodGrid}>{methods.map(option=><Pressable key={option.id} accessibilityRole="radio"
          accessibilityState={{checked:method.id===option.id,disabled:!canPay || busy}} disabled={!canPay || busy}
          onPress={()=>setMethod(option)} style={[s.methodTile,method.id===option.id && s.selectedMethod]}>
          <Text style={s.title}>{option.label}</Text><Text style={s.muted}>{option.hint}</Text>
        </Pressable>)}</View>
      </>}
        {awaiting && <Primary label={hold.mode==='simulated'?'Simulate payment':'Pay '+(total || '')+' with Razorpay'} disabled={busy || !canPay} onPress={()=>void run(pay)}/>}
        {canPay && hold.mode==='live' && !widget && <ReceptionQr/>}
    </View>}
    {hold && <View style={s.card}><Text style={s.title}>Invoice details</Text>
      <Text style={s.muted}>{hold.companyInvoice===undefined?'Billing was set when this order was created.':hold.companyInvoice?'Company billing selected for this order.':'Personal billing for this order.'}</Text>
    </View>}
    {!!resumeCode && <Text>{resumed.message}</Text>}
    {hold===undefined ? error?<PassButton secondary label="Retry" onPress={()=>setRefresh(n=>n+1)}/>:<BrandLoader/> :
      !hold && !!payload ? <View style={s.card}>{!['live','simulated'].includes(mode)?<Text>Online payments are currently unavailable.</Text>:error?<PassButton secondary disabled={!!resumeCode && !resumed.code} label="Retry checkout" onPress={()=>void run(create)}/>:<BrandLoader accessibilityLabel="Preparing checkout"/>}</View> : null}
    <PassButton secondary disabled={busy} label={status?.status==='refunded'?'Book again':finished?backLabel:(hold?'Leave checkout · ':'Cancel · ')+backLabel} onPress={()=>leave()}/>
    {hold && !finished && <Text style={[s.muted,{textAlign:'center'}]}>{hold.submitted?'Your payment confirmation is pending.':'Your reservation will be released if the payment timer expires.'}</Text>}
    {widget && paymentSource && <Modal visible onRequestClose={()=>setWidget(undefined)}><SafeAreaView style={{flex:1}}>
      <PassButton secondary label="Back to order" onPress={()=>setWidget(undefined)}/>
      <WebView source={paymentSource} originWhitelist={['*']} onShouldStartLoadWithRequest={({url})=>{
        if(url==='about:blank' || url.startsWith('https://'))return true;
        if(method.id==='upi' && /^(upi|tez|gpay|phonepe|paytmmp):/i.test(url)){
          Linking.openURL(url).catch(()=>{setWidget(undefined);setError('Could not open a UPI app. Choose another payment method.');});
        }
        return false;
      }} onMessage={event=>{
        let data;try{data=JSON.parse(event.nativeEvent.data);}catch{return;}
        const g=widget;setWidget(undefined);
        if(data?.error){setError('Razorpay could not open. Please try again.');return;}
        const proof=data?.proof;
        if(!proof||!hold?.order||proof.razorpay_order_id!==g.orderId||typeof proof.razorpay_payment_id!=='string'||typeof proof.razorpay_signature!=='string')return;
        void run(async()=>{
          const saved={...hold,submitted:true};await Storage.setItem(storageKey,JSON.stringify(saved));setHold(saved);
          await request('/payments/confirm',{method:'POST',body:{order:hold.order,razorpay_order_id:g.orderId,
            razorpay_payment_id:proof.razorpay_payment_id,razorpay_signature:proof.razorpay_signature}});
        });
      }}/></SafeAreaView></Modal>}
  </View>;
}

export function Fact({label,value,strong=false,covered=false}:{label:string;value?:string;strong?:boolean;covered?:boolean}) {
  if(!value)return null;
  return <View style={s.fact}><Text style={s.muted}>{label}</Text><Text style={[s.value,strong && s.amount,covered && {color:'#158348'}]}>{value}</Text></View>;
}
function Primary({label,disabled,onPress}:{label:string;disabled:boolean;onPress:()=>void}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={{opacity:disabled?.5:1}}>
    <LinearGradient colors={['#2153DB','#009FC1']} start={{x:0,y:0}} end={{x:1,y:0}} style={s.primary}><Text style={s.primaryText}>{label}</Text></LinearGradient>
  </Pressable>;
}
const s=StyleSheet.create({
  methodGrid:{flexDirection:'row',flexWrap:'wrap',gap:8},methodTile:{width:'48%',minHeight:66,borderWidth:1,borderColor:'#D7E2E8',borderRadius:12,padding:9,gap:3},
  selectedMethod:{borderColor:'#007D99',backgroundColor:'#E4F5F8'},
  stack:{gap:12},row:{flexDirection:'row',alignItems:'center',gap:10},back:{minWidth:40,minHeight:40,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:'white'},
  heading:{fontWeight:'800',color:'#10233B',fontSize:21},title:{fontSize:16,fontWeight:'700',color:'#10233B'},
  muted:{fontSize:13,color:'#50657A',lineHeight:20},error:{color:'#A0313C'},
  card:{padding:17,gap:9,borderRadius:18,backgroundColor:'white',boxShadow:'0 3px 8px rgba(16,35,57,.06)'},
  fact:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#DFE7F0',paddingVertical:6},
  value:{flexShrink:1,textAlign:'right',fontSize:14,fontWeight:'700',color:'#152B40'},amount:{fontSize:19},
  timer:{backgroundColor:'#0D1C30',padding:17,borderRadius:18,flexDirection:'row',alignItems:'center',gap:13},
  ring:{width:30,height:30,borderRadius:15,borderWidth:3,borderColor:'#00BCD4',borderTopColor:'#39576E'},
  clock:{fontSize:24,fontWeight:'800',color:'white',fontVariant:['tabular-nums']},timerNote:{color:'#C1EBFD',fontSize:13},
  reference:{minHeight:38,justifyContent:'center'},primary:{borderRadius:13,minHeight:48,alignItems:'center',justifyContent:'center',paddingHorizontal:12},
  primaryText:{color:'white',fontWeight:'700',fontSize:15},input:{borderRadius:12,borderWidth:1,borderColor:'#CFDFEB',padding:11,color:'#152B40'}
});
