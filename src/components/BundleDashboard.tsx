import {useEffect, useState, type ReactNode} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {BrandLoader} from './Brand';
import BalanceCard from './BalanceCard';
import {ScreenLoader} from './ScreenLoader';
import BundleForms, {type BundleForm} from './BundleForms';
import {PassButton} from './GuestPassCheckout';
import HomeIcon, {type HomeIconName} from './HomeIcon';
import MemberSheet from './MemberSheet';
import {dateInKolkata, placeName, request, type MemberAccount} from '../lib/memberApi';
import {memberTimestamp, noticeTime} from '../lib/notificationData';
import {activityLabel, bundleDate, mayReturn, passDetail, passLabel, sortedDays, statusWords, verification,
  type BundleActivity, type BundleDetails, type BundlePass, type BundlePerson, type DrawReceipt} from '../lib/teamBundle';

type Result<T>={data?:T;error?:string;refreshing?:boolean};
function useBundleRead<T>(path:string,revision:number,onError:(e:unknown)=>void):Result<T>{
  const [state,setState]=useState<Result<T> & {path:string;revision:number}>();
  useEffect(()=>{
    if(!path)return;
    const ctl=new AbortController();
    request<T>(path,{signal:ctl.signal}).then(data=>{
      if(!ctl.signal.aborted)setState({path,revision,data});
    }).catch(err=>{if(!ctl.signal.aborted){onError(err);setState({path,revision,error:err instanceof Error?err.message:'Please try again.'});}});
    return ()=>ctl.abort();
  },[path,revision,onError]);
  return state?.path===path ? {...state,refreshing:state.revision!==revision} : {};
}
function Feedback({error,retry,label}:{error?:string;retry:()=>void;label:string}){
  return error ? <View style={s.stack}><Text accessibilityRole="alert" style={s.error}>{error}</Text>
    <PassButton secondary label="Try again" onPress={retry}/></View> : <BrandLoader accessibilityLabel={'Loading '+label}/>;
}
function Section({title,count,children}:{title:string;count?:string;children:ReactNode}){
  return <View style={s.section}><View style={s.heading}><Text accessibilityRole="header" style={s.title}>{title}</Text>
    {!!count&&<Text style={s.meta}>{count}</Text>}</View><View style={s.card}>{children}</View></View>;
}
function Row({icon,title,detail,badge,onPress}:{icon:HomeIconName;title:string;detail?:string;badge?:string;onPress?:()=>void}){
  const content=<><View style={s.icon}><HomeIcon name={icon} size={18} color="#047793"/></View>
    <View style={s.copy}><Text style={s.name}>{title}</Text>{!!detail&&<Text style={s.meta}>{detail}</Text>}</View>
    {!!badge&&<View style={[s.badge,badge==='In'||badge==='ID verified'?s.greenBadge:null]}><Text style={s.badgeText}>{badge}</Text></View>}</>;
  return onPress ? <Pressable accessibilityRole="button" style={s.row} onPress={onPress}>{content}</Pressable> : <View style={s.row}>{content}</View>;
}
function Line({children}:{children:ReactNode}){return <Text style={s.meta}>{children}</Text>;}
const passCount = (n:number) => n+(n===1?' pass':' passes');
const memberLabel = (p:BundlePerson) => p.name || p.mobile || p.email || 'Team member';

export function BundlePassDetails({pass}:{pass:BundlePass}) {
  return <>
    <Line>{[bundleDate(pass.date),passDetail(pass),passLabel(pass)].join(' · ')}</Line>
    {!!pass.entryCode && pass.status.toLowerCase()==='issued' && <Text selectable style={s.name}>Entry code  {pass.entryCode}</Text>}
    {!!pass.checkedInAt && <Line>Checked in {noticeTime(pass.checkedInAt)}</Line>}
  </>;
}

export default function BundleDashboard({account,refreshVersion,onError,archive=false}:{archive?:boolean;account:MemberAccount;refreshVersion:number;onError:(error:unknown)=>void}){
  const [version,setVersion]=useState(0);
  const revision=version+refreshVersion;
  const base='/bundles/'+encodeURIComponent(account.id);
  const summary=useBundleRead<BundleDetails>(base,revision,onError);
  const bundle=summary.data?.code===account.id && [summary.data.qty,summary.data.used,summary.data.left].every(Number.isFinite) &&
    Array.isArray(summary.data.centres) ? summary.data : undefined;
  const history=useBundleRead<{passes:BundlePass[]}>(bundle ? base+'/passes'+(bundle.validFrom?'?from='+encodeURIComponent(bundle.validFrom):''):'',revision,onError);
  const team=useBundleRead<{team:BundlePerson[]}>(base+'/team',revision,onError);
  const managers=useBundleRead<{managers:BundlePerson[];youArePrimary?:boolean}>(base+'/managers',revision,onError);
  const activity=useBundleRead<{activity:BundleActivity[]}>(base+'/activity',revision,onError);
  const passes=Array.isArray(history.data?.passes) && history.data.passes.every(p=>p && typeof p.status==='string' && p.date && p.code) ? history.data.passes : undefined;
  const people=Array.isArray(team.data?.team)?team.data.team:undefined;
  const leads=Array.isArray(managers.data?.managers)?managers.data.managers:undefined;
  const events=Array.isArray(activity.data?.activity)?activity.data.activity:undefined;
  const primary=!summary.refreshing && !managers.refreshing && account.role==='primary-manager' && bundle?.youArePrimary===true && managers.data?.youArePrimary===true;
  const [form,setForm]=useState<BundleForm>(),[selected,setSelected]=useState<BundlePass>(),[receipt,setReceipt]=useState<DrawReceipt>();
  const [notice,setNotice]=useState('');
  const today=dateInKolkata();
  const tomorrow=new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10);
  const days=sortedDays((passes??[]).filter(pass=>archive || mayReturn(pass,today)));
  const dates=[...days.keys()].sort();
  const retry=()=>setVersion(n=>n+1);
  const returnWait=(archive ? passes??[] : []).filter(p=>p.status.toLowerCase()==='return_requested').length;
  const validTo=bundle?.validTo;
  const daysLeft=validTo ? Math.round((Date.parse(validTo+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000) : undefined;
  const canDraw=bundle?.status?.toLowerCase()==='active' && bundle.left>0 && bundle.lastDrawDate>=today &&
    bundle.lastDrawDate>=bundle.validFrom && bundle.centres.length>0;
  function passRows(date:string){
    const list=days.get(date)??[];
    return list.length ? list.map(p=><Row key={p.code} icon="passCard" title={p.person || p.code} detail={passDetail(p)} badge={passLabel(p)} onPress={()=>setSelected(p)}/>)
      : <Line>No passes for this day.</Line>;
  }
  function directory(kind:'team'|'managers',items:BundlePerson[]|undefined){
    const isTeam=kind==='team';
    const source=isTeam?team:managers;
    return <Section title={isTeam?'Your team':'Managers'} count={items ? String(items.length) : undefined}>
      {!items?<Feedback label={kind} error={source.error || (source.data?'The list could not be confirmed.':undefined)} retry={retry}/>:
        items.length ? items.map((p,index)=>{
          const id=isTeam?p.id:p.code;
          const removable=!archive && id!=null && !source.refreshing && (isTeam || (primary && !p.primary));
          return <View key={id??index}><Row icon={isTeam?'profile':'checklist'} title={memberLabel(p)} detail={[p.mobile,p.email].filter(Boolean).join(' · ')}
            badge={isTeam?verification(p):p.primary?'Primary':undefined} />
            {removable&&<Pressable accessibilityRole="button" accessibilityLabel={'Remove '+memberLabel(p)}
              onPress={()=>setForm({kind:'remove',directory:kind,person:p,id})} style={s.smallAction}><Text style={s.link}>Remove</Text></Pressable>}</View>;
        }) : <Line>{isTeam?'Add your first team member to use a pass.':'No managers are listed.'}</Line>}
      {!isTeam && !primary && <Line>Only the primary manager can add or remove managers.</Line>}
      {!archive && !!items && (isTeam || primary) && <PassButton secondary disabled={summary.refreshing || source.refreshing} label={isTeam?'+  Add a person to the team':'+  Add a manager'}
        onPress={()=>setForm({kind:'add',directory:kind})}/>}
    </Section>;
  }
  const confirmation=receipt && <MemberSheet title="Team passes issued" onClose={()=>setReceipt(undefined)}>
    <Line>{[bundleDate(receipt.date),placeName(receipt.centre)].filter(Boolean).join(' · ')}</Line>
    {receipt.passes.map(p=><View key={p.code} style={s.stack}><Text style={s.name}>{p.person}</Text><Line>{p.code}</Line>
      {p.entryCode&&<Text selectable style={s.eyebrow}>Entry code  {p.entryCode}</Text>}</View>)}
    <PassButton label="Done" onPress={()=>setReceipt(undefined)}/>
  </MemberSheet>;
  if(!bundle){
    const error=summary.error || (summary.data?'The bundle balance could not be confirmed.':undefined);
    return <>{error ? <Feedback label="team passes" error={error} retry={retry}/> : <ScreenLoader label="Loading team passes"/>}{confirmation}</>;
  }
  if(!archive && ['closed','expired'].includes(bundle.status?.toLowerCase()))return <Line>Find this bundle in Profile → Day pass bundles.</Line>;
  const validity=bundle.validFrom && validTo ? 'Valid '+bundleDate(bundle.validFrom)+' – '+bundleDate(validTo)+
    (daysLeft!=null && daysLeft>=0 ? ' · '+daysLeft+(daysLeft===1?' day left':' days left') : '') : '';
  const details=[bundle.used+' used of '+bundle.qty,validity,
    bundle.centres.length?'Valid at '+bundle.centres.map(placeName).join(' · '):'',
    bundle.status?statusWords(bundle.status):''].filter(Boolean).join('\n');
  return <>
    <BalanceCard title="Day passes left in the bundle" value={bundle.left} detail={details}/>
    {bundle.status?.toLowerCase()==='active' && bundle.left>0 && validTo && daysLeft!=null && daysLeft>=0 && <Text style={s.expiry}>{passCount(bundle.left)} {bundle.left===1?'lapses':'lapse'} on {bundleDate(validTo)}. Unused passes do not roll over.</Text>}
    {bundle.status?.toLowerCase()==='closed' && <Text style={s.info}>This bundle is closed. You can still view its passes and activity.</Text>}
    {returnWait>0 && <Text style={s.info}>{returnWait} return {returnWait===1?'request is':'requests are'} waiting for a decision. Passes stay counted as used until approved.</Text>}
    {!archive && canDraw && <PassButton label="+  Use passes for the team" disabled={!people || summary.refreshing || team.refreshing} onPress={()=>setForm({kind:'draw'})}/>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.info}>{notice}</Text>}
    {passes ? <>
      <Section title="Today" count={passCount(days.get(today)?.length??0)}>{passRows(today)}</Section>
      <Section title="Tomorrow" count={passCount(days.get(tomorrow)?.length??0)}>{passRows(tomorrow)}</Section>
      {dates.filter(date=>date>tomorrow).map(date=><Section title={bundleDate(date)} key={date} count={passCount(days.get(date)!.length)}>{passRows(date)}</Section>)}
    </>:<Section title="Team passes"><Feedback label="team passes" error={history.error || (history.data?'The pass list could not be confirmed.':undefined)} retry={retry}/></Section>}
    {directory('managers',leads)}{directory('team',people)}
    {archive && passes && <Section title="Past days">{dates.some(date=>date<today)?dates.filter(date=>date<today).reverse().map(date=>
      <View key={date} style={s.stack}><Text style={s.name}>{bundleDate(date)} · {passCount(days.get(date)!.length)}</Text>{passRows(date)}</View>
    ):<Line>Previous visits will appear here.</Line>}</Section>}
    <Section title="Activity">
      {!events?<Feedback label="activity" error={activity.error || (activity.data?'Activity could not be confirmed.':undefined)} retry={retry}/>:
        events.length ? [...events].sort((a,b)=>(memberTimestamp(b.at)||0)-(memberTimestamp(a.at)||0)).map((e,i)=><View key={e.at+':'+i} style={s.event}>
          <View style={s.dot}/><View style={s.copy}><Text style={s.name}>{e.by}</Text><Line>{noticeTime(e.at)}</Line>
            <Text style={s.eventText}>{activityLabel(e)}</Text>
          </View></View>):<Line>No activity yet.</Line>}
    </Section>
    <Text style={s.info}>Day passes cover a desk. Book and pay for meeting rooms separately under Rooms.</Text>
    {selected && <MemberSheet title={selected.person||selected.code} onClose={()=>setSelected(undefined)}>
      <BundlePassDetails pass={selected}/>
      {!archive && mayReturn(selected,today) && <PassButton secondary label="Request a return" onPress={()=>{setForm({kind:'return',pass:selected});setSelected(undefined);}}/>}
    </MemberSheet>}
    {form && <BundleForms form={form} base={base} bundle={bundle} team={people??[]} onClose={()=>setForm(undefined)} onError={onError}
      onSaved={(msg,result)=>{setForm(undefined);setNotice(msg);setReceipt(result);retry();}}/>}
    {confirmation}
  </>;
}
const s=StyleSheet.create({
  stack:{gap:6},section:{gap:8},heading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:9},
  title:{color:'#132B42',fontSize:17,fontWeight:'700'},card:{backgroundColor:'white',borderColor:'#E0E8EE',borderWidth:1,borderRadius:18,padding:14,gap:9},
  eyebrow:{fontSize:14,color:'#085F75',fontWeight:'700'},
  meta:{color:'#50687A',fontSize:13,lineHeight:19},
  expiry:{color:'#81500A',backgroundColor:'#FFF4DE',padding:13,borderRadius:12,lineHeight:20},
  info:{color:'#175B72',backgroundColor:'#E7F5FA',padding:13,borderRadius:12,lineHeight:20},
  row:{flexDirection:'row',alignItems:'center',paddingVertical:6,gap:10,minHeight:45},
  icon:{width:35,height:35,borderRadius:11,alignItems:'center',justifyContent:'center',backgroundColor:'#E5F6FB'},
  copy:{flex:1,minWidth:0,gap:2},name:{fontSize:15,fontWeight:'700',color:'#18344C'},badge:{backgroundColor:'#EBF1FF',paddingVertical:4,paddingHorizontal:9,borderRadius:12,maxWidth:'39%'},
  badgeText:{fontSize:12,fontWeight:'600',color:'#294765'},greenBadge:{backgroundColor:'#DBF4EA'},link:{color:'#2363A1',fontWeight:'600'},smallAction:{alignSelf:'flex-end',padding:6},
  event:{flexDirection:'row',alignItems:'flex-start',gap:9,borderLeftWidth:1,borderColor:'#AEDEE9',marginLeft:6,paddingLeft:12,paddingBottom:3},
  dot:{position:'absolute',left:-5,top:4,width:9,height:9,borderRadius:5,backgroundColor:'#0799B4'},eventText:{color:'#18344C',fontSize:14,lineHeight:20},error:{color:'#9C2432'},
});
