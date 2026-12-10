import { BrandLoader } from './Brand';
import {ScreenLoader} from './ScreenLoader';
import { useEffect, useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { PhotoThumbnail, TicketPhotos, type PreparedPhoto } from './TicketPhotos';
import { BackHandler, Image, ScrollView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import MemberSheet from './MemberSheet';
import ReceptionQr from './ReceptionQr';
import { useTicketStatusEvents } from '../lib/ticketStatusEvents';
import {memberTimestamp} from '../lib/notificationData';
import { request, memberOrigin, dateInKolkata, type MemberAccount } from '../lib/memberApi';
import { workBadge, withTeam, handlingTeam, categoryProblems, choices, teamWork, ticketDate, ticketStatus, checklistDays, list, row, text, ticketRows, useHelpRead, useTicketWrite } from '../lib/memberHelp';
type Handle=(err:unknown)=>void;
function centres(value:unknown){
  const catalogue=choices([row(value).centre,...list(value,'centres')]);
  return [...new Map(catalogue.map(item=>[item.code,item])).values()];
}
function options(value:unknown){
  const categories=choices(list(value,'categories'));
  if(!categories.length)throw new Error('There are no request categories at this centre right now. Please contact reception or try again.');
  return {categories,types:row(value).types ?? row(value).problems};
}
const detail=(v:unknown)=>{const t=row(row(v).ticket ?? v);if(!text(t.ref))throw new Error('The centre returned incomplete ticket details.');return t;};
function RequestBadge({ticket,onError,refreshVersion,dark=false}:{dark?:boolean;ticket:ReturnType<typeof row>;onError:Handle;refreshVersion?:number}){
  const s=dark?darkHelp:lightHelp;
  const needsDetail=withTeam(ticket) && !Array.isArray(ticket.departmentRequests);
  const details=useHelpRead(needsDetail?'/tickets/'+encodeURIComponent(text(ticket.ref)):'',detail,onError,true,refreshVersion);
  const label=workBadge(details.data ?? ticket);
  return <Text style={[s.badge,/waiting.*(member|you)/i.test(label) && s.waiting]}>{label}</Text>;
}
function Action({label,onPress,secondary,disabled}: {label:string; onPress:()=>void; secondary?:boolean; disabled?:boolean}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled:!!disabled}} disabled={disabled} onPress={onPress}
    style={[s.action,secondary && s.secondary,disabled && s.disabled]}><Text style={[s.actionText,secondary && s.dark]}>{label}</Text></Pressable>;
}

function Feedback({error,retry}:{error?:string;retry:()=>void}){
  return error?<View style={s.field}><Text accessibilityRole="alert" style={s.body}>{error}</Text><Action label="Try again" secondary onPress={retry}/></View>:<BrandLoader accessibilityLabel="Loading"/>;
}
function Input({label,value,change,multi=false}:{label:string;value:string;change:(v:string)=>void;multi?:boolean}){
  return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={change} multiline={multi} maxLength={multi?2000:140} style={[s.input,multi && s.multiline]}/></View>;
}
type Scope=Record<string,string>;
function CentreDropdown({items,value,change,disabled=false}:{items:ReturnType<typeof centres>;value:string;change:(code:string)=>void;disabled?:boolean}){
  const [expanded,setExpanded]=useState(false);
  const selected=items.find(item=>item.code===value);
  return <View style={s.field}><Text style={s.label}>Centre</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={'Centre: '+(selected?.label || 'Select centre')}
      accessibilityState={{expanded,disabled:disabled || !items.length}} disabled={disabled || !items.length}
      style={s.select} onPress={()=>setExpanded(!expanded)}>
      <Text style={s.choice}>{selected?.label || (items.length?'Select centre':'No centres available')}</Text><Text>{expanded?'▴':'▾'}</Text>
    </Pressable>
    {expanded && items.map(item=><Pressable key={item.code} accessibilityRole="button" accessibilityState={{selected:item.code===value}}
      style={s.select} onPress={()=>{setExpanded(false);change(item.code);}}>
      <Text style={s.choice}>{item.label}</Text>{item.code===value && <Text>✓</Text>}
    </Pressable>)}
  </View>;
}
function Form({scope,pickCentre,onError,close,created,chooseCentre}:{scope:Scope;account:MemberAccount;pickCentre:boolean;onError:Handle;close:()=>void;created:(ref:string,alreadyOpen:boolean)=>void;chooseCentre:(centre:string)=>void}){
  const [photos,setPhotos]=useState<PreparedPhoto[]>([]),[preparing,setPreparing]=useState(false);
  const [saved,setSaved]=useState<{ref:string;already:boolean;key:string;until:number}>();
  const [sending,setSending]=useState(false),[failure,setFailure]=useState('');
  const uploadLock=useRef(false);
  const [expired,setExpired]=useState(false);
  useEffect(()=>{if(!saved)return;const timer=setTimeout(()=>setExpired(true),Math.max(0,saved.until-Date.now()));return ()=>clearTimeout(timer);},[saved]);
  async function upload(ticket:NonNullable<typeof saved>){
    if(uploadLock.current)return;
    if(Date.now()>ticket.until){setFailure('The 30-minute upload window has ended.');return;}
    uploadLock.current=true;setSending(true);setFailure('');
    try{
      await request('/tickets/'+encodeURIComponent(ticket.ref)+'/photos',{method:'POST',idempotencyKey:ticket.key,
        body:{photos:photos.map(p=>({contentType:'image/jpeg',data:p.data}))}});
      created(ticket.ref,ticket.already);
    }catch(err){setFailure(err instanceof Error?err.message:'Please check your connection.');}
    finally{uploadLock.current=false;setSending(false);}
  }
  const opts=useHelpRead(pickCentre?'':'/ticket-options?'+new URLSearchParams(scope),options,onError);
  const [desc,setDesc]=useState(''),[sticker,setSticker]=useState(''),[place,setPlace]=useState('');
  const [usingSticker,setUsingSticker]=useState(false);
  const lookup=useHelpRead(place?'/places/'+encodeURIComponent(place):'',row,onError);
  const allowed=choices(lookup.data?.problems);
  const available=(opts.data?.categories || []).flatMap(c=>{
    const nested=choices(c.types);
    return (nested.length?nested:categoryProblems(opts.data?.types,c.code)).map(p=>({...p,category:c.code}));
  }).filter(p=>!allowed.length || allowed.some(a=>a.code===p.code));
  const [pickedCategory,setPickedCategory]=useState('')
  const general=available.filter(p=>p.label.trim().toLowerCase()==='other')
  const categories=(opts.data?.categories || []).filter(c=>general.some(p=>p.category===c.code))
  const chooseCategory=!usingSticker && categories.length>1
  const selected=(chooseCategory?general.find(p=>p.category===pickedCategory):general[0]) ?? (allowed.length===1?available[0]:undefined)
  const category=!usingSticker?selected?.category:undefined
  const write=useTicketWrite(onError);
  const [submittedScope,setSubmittedScope]=useState('');
  const scopeKey=JSON.stringify(scope);
  const needsCentre = pickCentre || opts.code === 'CENTRE_NEEDED' || (write.code === 'CENTRE_NEEDED' && submittedScope===scopeKey);
  const canPickCentre = needsCentre;
  const locations = useHelpRead(canPickCentre ? '/rooms' : '', centres, onError);
  const stickerValid=/^[\w-][\w.-]{0,127}$/.test(sticker.trim());
  function find(code:string){setSticker(code);setPlace(code);}
  if(saved)return <MemberSheet title={'Request · '+saved.ref} onClose={()=>{if(!sending)created(saved.ref,saved.already);}}>
    <Text>{saved.already?'Already reported':'Request raised'}</Text>
    <View style={{flexDirection:'row',gap:10}}>{photos.map((p,i)=><PhotoThumbnail key={p.uri} photo={p} index={i} pending={sending}/>)}</View>
    {sending?<Text>Sending photos…</Text>:<><Text accessibilityRole="alert">{photos.length===1?'1 photo was not sent':photos.length+' photos were not sent'}. {failure}</Text>
    {!expired && <Action label="Try again" onPress={()=>void upload(saved)}/>}<Action label="View requests" onPress={()=>created(saved.ref,saved.already)}/></>}</MemberSheet>;
  return <MemberSheet title="Raise a ticket" onClose={()=>{if(!write.busy)close();}}>
    {canPickCentre ? (locations.data ? <CentreDropdown items={locations.data} value={scope.centre || ''} disabled={write.busy} change={code=>{
      if(code!==scope.centre){setSticker('');setPlace('');chooseCentre(code);}
    }}/> : <Feedback {...locations}/>) : null}
    {!needsCentre && !opts.data && <Feedback {...opts}/>}
    <Input label="Tell us what is wrong" value={desc} change={setDesc} multi/>
    <TicketPhotos photos={photos} change={setPhotos} busy={preparing} setBusy={setPreparing} disabled={write.busy}/>
    {chooseCategory && <View style={s.field}><Text style={s.label}>Category</Text>{categories.map(c=><Action key={c.code} label={c.label} secondary={pickedCategory!==c.code} disabled={write.busy} onPress={()=>setPickedCategory(c.code)}/>)}</View>}
    <Pressable accessibilityRole="checkbox" accessibilityState={{checked:usingSticker}} disabled={write.busy} onPress={()=>{setUsingSticker(!usingSticker);setPlace('');setSticker('');}}>
      <Text style={s.label}>{usingSticker?'☑':'☐'} Scan a place sticker (optional)</Text>
    </Pressable>
      {usingSticker && <><Text style={s.note}>Scan the QR sticker at the location or enter the code printed on it.</Text>
      <ReceptionQr onSticker={find}/><Input label="Place sticker code (optional)" value={sticker} change={v=>{setSticker(v);setPlace('');}}/>
      {!!sticker && <Action label="Look up place" secondary disabled={!stickerValid} onPress={()=>find(sticker.trim())}/>}
      {!!sticker && !stickerValid && <Text>Use letters, numbers, dots, underscores or hyphens for the sticker code.</Text>}
      {!!place && (lookup.data?<><Text style={s.title}>{text(lookup.data.name,lookup.data.label,place)}</Text>
        {Array.isArray(lookup.data.problems) && lookup.data.problems.filter(p=>row(p).alreadyOpen || row(p).alreadyReported).map((p,i)=><Text key={i} style={s.note}>{text(row(p).name,row(p).label,row(p).code)} · Already reported</Text>)}</>:<Feedback {...lookup}/>)}</>}
      {!!opts.data && !chooseCategory && !selected && <Text accessibilityRole="alert">{place?'No general request type for this sticker. Uncheck the sticker to continue.':'No general request type is configured at this centre.'}</Text>}
      {!!write.error && submittedScope===scopeKey && <Text accessibilityRole="alert">{write.error}</Text>}
      {!write.forbidden && opts.code!=='FORBIDDEN' && <Action label={write.busy?'Sending…':'Send request'} disabled={preparing || needsCentre || !selected || write.busy || !desc.trim() || (usingSticker && (!place || !lookup.data))} onPress={()=>{
        if(!selected)return;
        setSubmittedScope(scopeKey);
        const note=desc.trim();
        void write.send('/tickets',{...scope,description:note,note,type:selected.code,...(selected.numericId && {typeId:selected.numericId}),...(category && {category,categoryId:category}),...(place && {placeCode:place})},v=>{
        const ref=text(row(v).ref);if(!ref)throw new Error('The centre did not return a ticket reference. Check your requests.');const already=row(v).alreadyOpen===true;
        if(!photos.length){created(ref,already);return;}
        const ticket={ref,already,key:randomUUID(),until:Date.now()+1800000};
        setSaved(ticket);void upload(ticket);
      });}}/>}
  </MemberSheet>;
}
function Ticket({code,onError,close,dark,refreshVersion}:{refreshVersion:number;dark:boolean;code:string;onError:Handle;close:()=>void}){
  const s=dark?darkHelp:lightHelp;
  const path='/tickets/'+encodeURIComponent(code),result=useHelpRead(path,detail,onError,true,refreshVersion),write=useTicketWrite(onError);
  const [reply,setReply]=useState(''),[reason,setReason]=useState('');
  const t=result.data;
  const source=t?.messages ?? t?.updates ?? t?.timeline ?? t?.comments ?? t?.history;
  const entries=Array.isArray(source)?source.map(row):[];
  const isStatus=(entry:ReturnType<typeof row>)=>text(entry.kind).toLowerCase()==='status' || text(entry.from).toLowerCase()==='status';
  const hasStatusMessages=entries.some(isStatus);
  const statusHistory=useTicketStatusEvents(t && !hasStatusMessages?code:'',refreshVersion);
  const body=(entry:ReturnType<typeof row>)=>text(entry.text,entry.message,entry.body);
  const stampOf=(entry:ReturnType<typeof row>)=>text(entry.at,entry.createdAt,entry.timestamp);
  const initial=text(t?.detail,t?.description,t?.note);
  if(initial && !entries.some(entry=>body(entry)===initial)){
    entries.unshift({text:initial,from:'member',isYou:t?.isYours,name:t?.raisedBy,at:t?.raisedAt});
  }
  for(const event of statusHistory.events){
    entries.push({id:event.id,from:'status',at:event.at,text:event.text});
  }
  entries.sort((a,b)=>(memberTimestamp(stampOf(a)) || 0)-(memberTimestamp(stampOf(b)) || 0));
  useEffect(()=>{
    const back=BackHandler.addEventListener('hardwareBackPress',()=>{if(!write.busy)close();return true});
    return ()=>back.remove();
  },[close,write.busy]);
  const work=t?teamWork(t):[];
  const status=t?ticketStatus(t):'';
  const resolved=status.toLowerCase()==='resolved';
  const fields=t?[
    ['Request',text(t.title)!==initial?text(t.title):''],
    ['Problem type',text(t.typeName)],
    ['Place',text(t.place,row(t.place).name,row(t.place).label,row(t.place).code)],
    ['Raised by',text(t.raisedBy)],
    ['Raised',ticketDate(t.raisedAt)],
    ['Resolved',ticketDate(t.resolvedAt)],
    ['Closed',ticketDate(t.closedAt)],
    ['Automatic closure',ticketDate(t.closesAutomaticallyAt)],
    ['Priority',text(t.priorityLabel,t.priority,typeof t.priority==='number'?String(t.priority):'')],
    ['Service level',text(t.serviceLevel,t.slaText,row(t.sla).label)],
  ].filter(([,value])=>value):[];
  function act(name:string,body?:object){
    void write.send(path+'/'+name,body,v=>{
      setReply('');setReason('');
      const updated=row(row(v).ticket ?? v);
      if(name!=='comments' && updated.ref===code && ticketStatus(updated))result.replaceData(updated);
      result.retry();
    });
  }
  return <View style={s.detailPage}>
    <View style={s.row}><Pressable accessibilityRole="button" accessibilityLabel="Back to your requests" disabled={write.busy} onPress={close} style={s.back}><Text style={s.title}>‹</Text></Pressable><Text selectable accessibilityRole="header" style={s.heading}>{code}</Text></View>
    {t?<><View style={s.ticketCard}>
      <View style={s.headRow}><Text style={[s.title,s.copy]}>{text(t.categoryName,t.typeName,t.title,'Help request')}</Text><Text style={[s.badge,/waiting.*(member|you)/i.test(status) && s.waiting]}>{workBadge(t)}</Text></View>
      {!!text(t.locationName,t.location,t.locationId) && <Text style={s.note}>{text(t.locationName,t.location,t.locationId)}</Text>}
      {fields.map(([label,value])=><View key={label} style={s.fact}><Text style={s.note}>{label}</Text><Text style={s.factValue}>{value}</Text></View>)}
      {!!result.error && <Feedback {...result}/>}
    </View>
    {Array.isArray(t.photos) && t.photos.length>0 && <View style={s.ticketCard}><Text style={s.title}>Photos of the problem</Text>
      {t.photos.map((item,i)=>{const photo=row(item);return photo.id!=null && photo.url?<Image key={String(photo.id)} accessibilityLabel={'Problem photo '+(i+1)}
        source={{uri:memberOrigin+'/api/member'+path+'/photos/'+encodeURIComponent(String(photo.id)),cache:'reload'}} resizeMode="contain" style={{width:'100%',height:160}}/>:null;})}</View>}
    {work.length>0 && <View style={s.ticketCard}><Text style={s.title}>Team work</Text>{work.map(group=><View key={group.label} style={s.workGroup}>
      <Text accessibilityRole="header" style={s.workLabel}>{group.label}</Text>
      {group.items.map((item,i)=><View key={i} style={s.workItem}>
        <Text selectable style={s.workTitle}>{item.title}</Text>
        {!!item.detail && <Text selectable style={s.body}>{item.detail}</Text>}
        {!!item.date && <Text style={s.note}>{group.dateLabel} {item.date}</Text>}
        {item.done!==undefined && <Text style={[s.workState,item.done && s.workDone]}>{item.done?'Done':'In progress'}</Text>}
      </View>)}
    </View>)}</View>}
    <Text accessibilityRole="header" style={s.title}>Updates</Text>
    <View style={[s.ticketCard,s.chatCard]}>
      {withTeam(t) && <Text accessibilityRole="header" style={s.chatHeader}>With the team · {handlingTeam(t)}</Text>}
      <ScrollView style={s.chatScroll} nestedScrollEnabled showsVerticalScrollIndicator persistentScrollbar contentContainerStyle={s.chatContent}>{entries.length?entries.map((entry,i)=>{
      const origin=text(entry.from,entry.authorRole,entry.author).toLowerCase();
      const progress=isStatus(entry);
      const member=!progress && ['member','you','requester'].includes(origin);
      const mine=entry.isYou===true || (entry.isYou==null && (origin==='you' || (member && t.isYours===true)));
      const sender=progress?'Centre team':mine?'You':member?text(entry.name,'Member'):'Centre team';
      const time=ticketDate(stampOf(entry));
      if(progress){
        const line=['Status update',body(entry),time].filter(Boolean).join(' · ');
        return <View key={String(entry.id ?? i)} style={s.chatStatusCard}><Text numberOfLines={1} accessibilityLabel={line} style={s.chatStatus}>{line}</Text></View>;
      }
      return <View key={String(entry.id ?? i)} style={[s.chatBubble,mine?s.chatOutgoing:s.chatIncoming]}>
        <View style={s.chatMeta}><Text style={[s.chatSender,member?s.chatMember:s.chatTeam]}>{sender}</Text>
          {!!time && <Text style={[s.note,s.chatTime]}>{time}</Text>}</View>
        <Text selectable style={[s.message,s.chatBody]}>{body(entry)}</Text>
      </View>;
    }):<Text style={s.note}>No updates yet.</Text>}</ScrollView>
      {!!statusHistory.error && <Feedback error={statusHistory.error} retry={statusHistory.retry}/>}</View>
    {t.canComment!==false && write.forbidden!==path+'/comments' && <><Text style={s.label}>{/waiting.*(member|you)/i.test(ticketStatus(t))?'Reply to the centre team':'Add a note'}</Text><TextInput multiline accessibilityLabel="Reply to the centre team" placeholder="Your reply goes to the centre team" placeholderTextColor={dark?'#97A9C1':'#65798E'} value={reply} onChangeText={setReply} maxLength={2000} style={[s.input,s.multiline]}/><Pressable accessibilityRole="button" accessibilityLabel="Send reply" accessibilityState={{disabled:!reply.trim() || write.busy}} disabled={!reply.trim() || write.busy} onPress={()=>act('comments',{text:reply.trim()})}><LinearGradient colors={['#2055CE','#008EB3']} start={{x:0,y:0}} end={{x:1,y:0}} style={[s.action,!reply.trim() && s.disabled]}><Text style={s.actionText}>{write.busy?'Sending…':'Send'}</Text></LinearGradient></Pressable></>}
      {(t.canConfirm ?? resolved)===true && write.forbidden!==path+'/confirm' && <Action label="Fixed" disabled={write.busy} onPress={()=>act('confirm')}/>}
      {(t.canReopen ?? resolved)===true && write.forbidden!==path+'/reopen' && <><Input label="What still needs fixing?" value={reason} change={setReason}/><Action label="Not fixed · Reopen" disabled={!reason.trim() || write.busy} onPress={()=>act('reopen',{reason:reason.trim()})}/></>}
      {!!write.error && <Text accessibilityRole="alert">{write.error}</Text>}</>:result.error?<Feedback {...result}/>:<ScreenLoader label="Loading request details"/>}
  </View>;
}
export function SharedChecks({client,onError,home=false}:{client:string;onError:Handle;home?:boolean}){
  const [days,setDays]=useState(1);
  const [today,setToday]=useState(dateInKolkata);
  useEffect(()=>{const timer=setInterval(()=>setToday(dateInKolkata()),60000);return ()=>clearInterval(timer);},[]);
  const from=new Date(Date.parse(today+'T12:00:00Z')-(days-1)*86400000).toISOString().slice(0,10);
  const result=useHelpRead('/checklists?'+new URLSearchParams({client,from,to:today}),checklistDays,onError);
  if(!home && result.code==='FORBIDDEN')return null;
  if(home && !result.data){
    return <View style={s.field}>
      {result.code==='FORBIDDEN'?<Text style={s.note}>For today’s floor updates, contact your centre’s reception.</Text>
        :result.error?<><Text accessibilityRole="alert" style={s.note}>Today’s floor checklist is currently unavailable.</Text><Action label="Try again" secondary onPress={result.retry}/></>
        :<BrandLoader accessibilityLabel="Loading today’s floor checklist"/>}
    </View>;
  }
  return <View style={home?s.field:s.card}>{!home && <Text style={s.title}>Shared checklists</Text>}
    {!home && <View style={s.row}>{[1,7,30].map(n=><Action key={n} label={n===1?'Today':n+' days'} secondary={days!==n} onPress={()=>setDays(n)}/>)}</View>}
    {result.data?result.data.length?result.data.map((d,i)=><View key={i} style={s.summary}><Text style={s.title}>{text(d.date,d.day)}</Text>
      {([['On time',d.doneOnTime ?? d.onTime],['Late',d.late],['Missed',d.missed]] as const).map(([k,v])=>typeof v==='number'?<Text key={k}>{k} · {v}</Text>:null)}
      <Text style={s.note}>{[text(d.statusText,d.status),d.verified===true?'Verified':d.verified===false?'Unverified':''].filter(Boolean).join(' · ')}</Text></View>):<Text style={s.note}>No shared checklists for these dates.</Text>:<Feedback {...result}/>}</View>;
}
function receptionMessage(centre?:string){
  return centre?.trim() ? 'For help, please contact reception at '+centre.trim()+'.' : 'For help, please contact your centre’s reception.';
}
function helpUnavailable(result:{code?:string;error?:string}){
  return result.code==='TICKETS_UNAVAILABLE' || (result.code==='NOT_FOUND' && result.error==='Member API route not found.');
}
export function OpenRequests({client,centre,onError,open,refreshVersion=0}:{refreshVersion?:number;client:string;centre?:string;onError:Handle;open:(ref:string)=>void}){
  const result=useHelpRead('/tickets?client='+encodeURIComponent(client),ticketRows,onError,true,refreshVersion);
  if(helpUnavailable(result))return <Text style={s.note}>{receptionMessage(centre)}</Text>;
  if(!result.data)return <Feedback {...result}/>;
  const active=result.data.filter(t=>!['CLOSED','CANCELLED'].includes(ticketStatus(t).toUpperCase()));
  return <View style={s.field}>{active.length?active.slice(0,3).map(t=>
    <Pressable key={t.ref} accessibilityRole="button" style={s.listRow} onPress={()=>open(t.ref)}>
      <View style={s.copy}><Text style={s.title}>{text(row(t).categoryName,row(t).title,row(t).category,t.ref)}</Text><Text style={s.note}>{[t.ref,text(row(t).locationName,row(t).location,row(t).placeName)].filter(Boolean).join(' · ')}</Text></View>
      <RequestBadge ticket={t} onError={onError} refreshVersion={refreshVersion}/></Pressable>):<Text style={s.note}>No open requests.</Text>}{!!result.error && <Feedback {...result}/>}</View>;
}
export default function MemberHelp({account,onError,initialRef,clearRef,refreshVersion=0}:{refreshVersion?:number;account:MemberAccount;onError:Handle;initialRef?:string;clearRef:()=>void}){
  const [centre,setCentre]=useState(''),[form,setForm]=useState(false),[selected,open]=useState('');
  const [confirmation,setConfirmation]=useState<{ref:string;alreadyOpen:boolean}>();
  const scope:Scope={};if(account.kind==='company')scope.client=account.id;if(centre)scope.centre=centre;
  const needsChoice=account.kind!=='company' && !centre;
  const ref=initialRef || selected;
  const result=useHelpRead(needsChoice || ref || form?'':'/tickets?'+new URLSearchParams(scope),ticketRows,onError,true,refreshVersion);
  const places=useHelpRead(account.kind!=='company' || result.code==='CENTRE_NEEDED'?'/rooms':'',centres,onError);
  const [dark,setDark]=useState(false);
  const s=dark?darkHelp:lightHelp;

  const reception=receptionMessage(places.data?.find(p=>p.code===centre)?.label || centre || account.centre);
  function selectCentre(code:string){setCentre(code);setConfirmation(undefined);}
  if(ref)return <Ticket dark={dark} refreshVersion={refreshVersion} key={ref} code={ref} onError={onError} close={()=>{open('');clearRef();result.retry();}}/>;
  const primaryRead=needsChoice || result.code==='CENTRE_NEEDED'?places:result;
  if(!form && !confirmation && !primaryRead.data && !primaryRead.error)return <ScreenLoader label="Loading your requests"/>;
  return <View style={s.detailPage}><View style={s.headRow}><Text accessibilityRole="header" style={[s.heading,s.copy]}>Your requests</Text><Pressable accessibilityRole="button" accessibilityLabel={dark?'Use light mode':'Use dark mode'} style={s.back} onPress={()=>setDark(!dark)}><Text style={s.title}>{dark?'☀':'☾'}</Text></Pressable></View>
    {!!result.data?.some(t=>/waiting (for|on) (you|member)|awaiting member/i.test(ticketStatus(t))) && <Text style={s.banner}>A request is waiting for your reply.</Text>}
    {(account.kind!=='company' || result.code==='CENTRE_NEEDED') && (places.data?<CentreDropdown items={places.data} value={centre} change={selectCentre}/>:<Feedback {...places}/>)}
    {confirmation && <View style={s.summary}><Text accessibilityRole="alert" selectable style={s.title}>
      {confirmation.alreadyOpen ? 'Already reported' : 'Request raised'} · {confirmation.ref}</Text>
      <Action label="View request" secondary onPress={()=>open(confirmation.ref)}/></View>}
    {!needsChoice && (result.data?<><View style={s.card}>
      {result.data.length?result.data.map((t,i)=><Pressable key={t.ref} accessibilityRole="button" style={[s.listRow,i>0 && s.divider]} onPress={()=>open(t.ref)}>
        <View style={s.copy}><Text style={s.title}>{text(row(t).categoryName,row(t).title,row(t).category,t.ref)}</Text><Text style={s.note}>{[t.ref,text(row(t).locationName,row(t).location,row(t).placeName)].filter(Boolean).join(' · ')}</Text></View>
        <RequestBadge dark={dark} ticket={t} onError={onError} refreshVersion={refreshVersion}/></Pressable>):<Text style={s.note}>No requests at this centre yet.</Text>}{!!result.error && <Feedback {...result}/>}</View>
      </>:result.code!=='CENTRE_NEEDED' && <View style={s.card}><Feedback {...result} error={helpUnavailable(result)?reception:result.error}/></View>)}
    {result.code!=='FORBIDDEN' && <Action label="Raise a ticket" disabled={needsChoice} onPress={()=>setForm(true)}/>}<Text style={s.note}>Open a request to read centre updates or send a reply.</Text>
    {account.kind==='company' && <SharedChecks client={account.id} onError={onError}/>}
    {form && <Form scope={scope} account={account} pickCentre={needsChoice || (!centre && result.code==='CENTRE_NEEDED')} onError={onError} close={()=>setForm(false)} chooseCentre={selectCentre}
      created={(ref,alreadyOpen)=>{setForm(false);setConfirmation({ref,alreadyOpen});}}/>}
  </View>;
}
const s=StyleSheet.create({
  detailPage:{gap:14},back:{height:40,width:40,borderRadius:12,backgroundColor:'#E6EEF5',alignItems:'center',justifyContent:'center'},
  ticketCard:{backgroundColor:'#FFFFFF',borderRadius:18,padding:16,borderWidth:1,borderColor:'#DEE7EF',gap:5},
  headRow:{flexDirection:'row',alignItems:'flex-start',gap:12},fact:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#D7E2EC',paddingTop:9,marginTop:5,flexDirection:'row',justifyContent:'space-between',gap:12},
  chatCard:{height:470,padding:0,gap:0,overflow:'hidden'},
  chatHeader:{color:'#101010',fontWeight:'700',fontSize:14,paddingHorizontal:18,paddingVertical:10,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#BAC8D4'},
  chatScroll:{flex:1},chatContent:{gap:6,paddingHorizontal:18,paddingVertical:10},
  chatBody:{marginTop:0,fontSize:14,lineHeight:18},chatMeta:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',gap:6},
  chatBubble:{maxWidth:'87%',paddingHorizontal:9,paddingVertical:3,borderRadius:9,borderWidth:1},
  chatOutgoing:{alignSelf:'flex-end',borderBottomRightRadius:3,backgroundColor:'#8755CB10',borderColor:'#8755CB55'},
  chatIncoming:{alignSelf:'flex-start',borderBottomLeftRadius:3,backgroundColor:'#008AA310',borderColor:'#008AA355'},
  chatStatusCard:{alignSelf:'center',maxWidth:'100%',paddingHorizontal:10,paddingVertical:3,borderRadius:9,backgroundColor:'#EAF2F8',borderWidth:StyleSheet.hairlineWidth,borderColor:'#CBDCE7'},
  chatStatus:{color:'#101010',fontSize:11,lineHeight:16,fontWeight:'700',textAlign:'center',marginVertical:2},
  chatSender:{fontSize:11,fontWeight:'700'},chatMember:{color:'#7646B4'},chatTeam:{color:'#007387'},
  chatTime:{fontSize:10,lineHeight:13},
  factValue:{flexShrink:1,textAlign:'right',fontWeight:'600',color:'#183449'},event:{flexDirection:'row',gap:10},rail:{width:15,alignItems:'center'},
  line:{position:'absolute',width:2,backgroundColor:'#DCE5EE',top:9,bottom:-10},dot:{width:13,height:13,marginTop:4,borderRadius:7,borderWidth:2,backgroundColor:'#FFFFFF'},
  eventGap:{paddingBottom:14},message:{marginTop:5,fontSize:15,lineHeight:22,color:'#183449'},
  heading:{fontSize:20,fontWeight:'800',color:'#102339'},title:{fontSize:15,fontWeight:'700',lineHeight:20,color:'#102339'},
  note:{fontSize:13,lineHeight:19,color:'#51697A'},banner:{padding:13,borderRadius:14,backgroundColor:'#FFF0DC',color:'#884500'},
  card:{paddingHorizontal:14,paddingVertical:6,borderRadius:18,backgroundColor:'#FFF',boxShadow:'0 3px 9px rgba(16,35,57,.07)'},
  listRow:{flexDirection:'row',alignItems:'center',gap:9,paddingVertical:16},divider:{borderTopWidth:1,borderColor:'#E7EDF2'},
  icon:{padding:9,backgroundColor:'#F0EBFA',borderRadius:11},copy:{flex:1,minWidth:0},
  badge:{maxWidth:'39%',paddingHorizontal:8,paddingVertical:3,borderRadius:10,overflow:'hidden',fontSize:11,fontWeight:'600',color:'#235D94',backgroundColor:'#E8F2FC'},
  waiting:{color:'#AD2638',backgroundColor:'#FFE9EC'},action:{padding:14,alignItems:'center',borderRadius:13,backgroundColor:'#1465CA'},
  workGroup:{marginTop:5,gap:2},workLabel:{fontSize:13,fontWeight:'700',color:'#245888'},
  workItem:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#D9E7F1',paddingVertical:4,gap:1},workTitle:{fontSize:14,lineHeight:19,fontWeight:'600',color:'#294357'},
  workState:{alignSelf:'flex-start',overflow:'hidden',borderRadius:8,paddingVertical:2,paddingHorizontal:8,fontSize:12,fontWeight:'700',color:'#804600',backgroundColor:'#FFEDC9'},
  workDone:{backgroundColor:'#D9F6E7',color:'#14613F'},
  progressLabel:{color:'#214F7D',fontSize:13,lineHeight:19,fontWeight:'600'},
  progressText:{color:'#36546B',fontSize:14,lineHeight:20,marginTop:2},
  secondary:{backgroundColor:'#F2F6FA'},actionText:{fontWeight:'700',fontSize:15,color:'#FFF'},dark:{color:'#103147'},disabled:{opacity:0.5},
  label:{color:'#455F72',fontSize:13,fontWeight:'600'},field:{gap:6},select:{flexDirection:'row',gap:8,alignItems:'center',padding:13,borderWidth:1,borderColor:'#D8E2EA',borderRadius:12},
  choice:{flex:1,color:'#102339',fontSize:15},input:{borderWidth:1,borderColor:'#D8E2EA',borderRadius:13,padding:13,fontSize:15,color:'#102339'},
  multiline:{minHeight:88,textAlignVertical:'top'},row:{flexDirection:'row',alignItems:'center',gap:9,flexWrap:'wrap'},
  photo:{width:66,height:66,borderRadius:9},summary:{backgroundColor:'#F6F9FB',borderRadius:16,padding:14,gap:8},
  body:{color:'#183449',fontSize:14,lineHeight:20},update:{paddingLeft:12,borderLeftWidth:3,borderColor:'#8968CC',gap:3},team:{borderColor:'#00A7C8'},
});
const lightHelp=s;
const darkHelp={
  ...s,detailPage:{...s.detailPage,backgroundColor:'#0B1322',padding:14,borderRadius:18},
  workLabel:{...s.workLabel,color:'#9AD7FF'},workItem:{...s.workItem,borderColor:'#354B65'},workTitle:{...s.workTitle,color:'#CFDEEC'},
  workState:{...s.workState,backgroundColor:'#493518',color:'#FFDA91'},workDone:{...s.workDone,backgroundColor:'#173E35',color:'#A0ECC7'},
  chatHeader:{...s.chatHeader,color:'#F3F7FE',borderBottomColor:'#354B65'},chatStatusCard:{...s.chatStatusCard,backgroundColor:'#24354A',borderColor:'#41536A'},chatStatus:{...s.chatStatus,color:'#F3F7FE'},
  chatMember:{color:'#CCACF4'},chatTeam:{color:'#7BD2DE'},
  progressLabel:{...s.progressLabel,color:'#99CFFF'},progressText:{...s.progressText,color:'#C2D1DF'},
  heading:{...s.heading,color:'#F3F7FE'},title:{...s.title,color:'#F3F7FE'},label:{...s.label,color:'#B2C2D6'},
  note:{...s.note,color:'#A5B7CE'},message:{...s.message,color:'#EEF4FF'},body:{...s.body,color:'#EEF4FF'},
  ticketCard:{...s.ticketCard,backgroundColor:'#152034',borderColor:'#22324A'},
  card:{...s.card,backgroundColor:'#152034'},summary:{...s.summary,backgroundColor:'#152034'},
  back:{...s.back,backgroundColor:'#22324A'},fact:{...s.fact,borderColor:'#2A3950'},
  factValue:{...s.factValue,color:'#EEF4FF'},dot:{...s.dot,backgroundColor:'#152034'},line:{...s.line,backgroundColor:'#304059'},
  input:{...s.input,color:'#EEF4FF',backgroundColor:'#152034',borderColor:'#304059'},
  badge:{...s.badge,backgroundColor:'#203953',color:'#ADD6FF'},waiting:{...s.waiting,backgroundColor:'#361E30',color:'#FFA1A8'},
  banner:{...s.banner,backgroundColor:'#30251F',color:'#FFD49C'},divider:{...s.divider,borderColor:'#29384C'}
};
