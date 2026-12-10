import { BrandLoader } from './Brand';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import BundleDashboard, {BundlePassDetails} from './BundleDashboard';
import {bundleDate, mayReturn, passLabel, type BundleDetails, type BundlePass} from '../lib/teamBundle';
import {dateInKolkata,isArchivedBundle} from '../lib/memberApi';
import MemberSheet from './MemberSheet';
import { MemberApiError, placeName, request, workspaceBooking, type MemberAccount, type Place } from '../lib/memberApi';
import {workspacePasses} from '../lib/passWorkspace';
import { timeLabel } from '../lib/roomBooking';

export type HistoryKind = 'passes' | 'bookings' | 'bundles';
type Visit = {
  code:string; date:string; status:string; centre?:Place; room?:Place; person?:string;
  source?:string; start?:number; mins?:number; client?:Place|null; pay?:string; bundle?:Place|null;
};
const calendar = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});

function BundlePassHistory({account,open,onBundle,onExpired}:{account:MemberAccount;onBundle:()=>void;open:(pass:BundlePass)=>void;onExpired:()=>void}) {
  const [passes,setPasses]=useState<BundlePass[]>();
  const [error,setError]=useState('');
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const ctl=new AbortController();
    const base='/bundles/'+encodeURIComponent(account.id);
    async function load(){
      const details=await request<BundleDetails>(base,{signal:ctl.signal});
      if(details.code!==account.id)throw new Error('Could not confirm the bundle.');
      const result=await request<{passes:BundlePass[]}>(base+'/passes'+(details.validFrom?'?from='+encodeURIComponent(details.validFrom):''),{signal:ctl.signal});
      if(!Array.isArray(result.passes))throw new Error('Could not load bundle passes.');
      const today=dateInKolkata();
      if(!ctl.signal.aborted)setPasses(result.passes.filter(pass=>!mayReturn(pass,today)).sort((a,b)=>b.date.localeCompare(a.date)));
    }
    void load().catch(err=>{
      if(ctl.signal.aborted)return;
      if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();
      else setError(err instanceof Error?err.message:'Could not load pass history.');
    });
    return ()=>ctl.abort();
  },[account.id,attempt,onExpired]);
  return <View style={s.row}><Pressable accessibilityRole="button" onPress={onBundle}><Text style={s.title}>{account.name} · {account.id}</Text><Text style={s.retry}>View bundle and current passes ›</Text></Pressable>
    {error?<><Text accessibilityRole="alert">{error}</Text><Pressable accessibilityRole="button" onPress={()=>{setError('');retry(n=>n+1);}}><Text style={s.retry}>Retry</Text></Pressable></>:
      !passes?<BrandLoader accessibilityLabel="Loading bundle history"/>:
      passes.length?passes.map(pass=><Pressable accessibilityRole="button" key={pass.code} style={s.historyEntry} onPress={()=>open(pass)}>
        <Text style={s.date}>{pass.person || pass.code}</Text><Text style={s.detail}>{bundleDate(pass.date)} · {passLabel(pass)} · {pass.code}</Text>
      </Pressable>):<Text style={s.detail}>No past or inactive passes in this bundle.</Text>}
  </View>;
}

export default function ProfileHistory({kind,account,bundles,onClose,onExpired}:{
  kind:HistoryKind; account?:MemberAccount; bundles:MemberAccount[]; onClose:()=>void; onExpired:()=>void;
}) {
  const [selectedBundle,selectBundle]=useState<MemberAccount>();
  const [selectedPass,selectPass]=useState<BundlePass>();
  const bundleError=useCallback((err:unknown)=>{
    if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();
  },[onExpired]);
  const showVisits=!!account && kind!=='bundles';
  const [rows,setRows]=useState<Visit[]>();
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!account || kind==='bundles')return;
    const controller=new AbortController();
    request<{when:string;passes?:Visit[];bookings?:Visit[]}>('/'+kind+'?when=past',{signal:controller.signal})
      .then(async data=>{
        const items=data?.[kind];
        if(data?.when!=='past' || !Array.isArray(items) || !items.every(v=>v && typeof v.code==='string' && typeof v.status==='string' && typeof v.date==='string'))
          throw new Error('We could not confirm your history.');
        const visible=kind==='passes'?await workspacePasses(items,account):items.filter(item=>workspaceBooking(account,item));
        if(!controller.signal.aborted)setRows(visible);
      }).catch(err=>{
        if(controller.signal.aborted)return;
        if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();
        else setError(err instanceof Error?err.message:'Unable to load your history.');
      });
    return ()=>controller.abort();
  },[kind,account,attempt,onExpired]);
  if(selectedBundle || selectedPass){
    const back=()=>{selectBundle(undefined);selectPass(undefined);};
    return <MemberSheet title={selectedBundle?.name || selectedPass?.person || selectedPass?.code || 'Pass details'} onClose={back}>
      <Pressable accessibilityRole="button" onPress={back}><Text style={s.retry}>‹ Day pass bundles</Text></Pressable>
      {selectedBundle && <BundleDashboard archive account={selectedBundle} refreshVersion={0} onError={bundleError}/>}
      {selectedPass && <BundlePassDetails pass={selectedPass}/>}
    </MemberSheet>;
  }
  return <MemberSheet title={kind==='bundles'?'Day pass bundles':kind==='passes'?'My passes':'My rooms'} onClose={onClose}>
    {kind==='bundles' && !bundles.length && <Text>No day pass bundles yet.</Text>}
    {kind==='bundles' && bundles.map(bundle=>isArchivedBundle(bundle)?
      <Pressable key={bundle.id} accessibilityRole="button" style={s.row} onPress={()=>selectBundle(bundle)}>
        <Text style={s.title}>{bundle.name}</Text><Text style={s.detail}>{bundle.bundleStatus} · Day pass bundle · {bundle.id} ›</Text>
      </Pressable>:
      <BundlePassHistory key={bundle.id} account={bundle} onBundle={()=>selectBundle(bundle)} open={selectPass} onExpired={onExpired}/>)}
    {showVisits && (error ? <><Text accessibilityRole="alert">{error}</Text><Pressable accessibilityRole="button" onPress={()=>{setRows(undefined);setError('');setAttempt(v=>v+1);}}><Text style={s.retry}>Retry</Text></Pressable></> :
      !rows ? <BrandLoader accessibilityLabel="Loading history"/> :
      !rows.length ? <Text>No past {kind==='passes'?'passes':'room bookings'} yet.</Text> :
      rows.map(v=>{
        const success=v.status==='completed' || v.status==='used';
        const cancelled=v.status==='cancelled';
        const status=success?'Success':v.status.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
        const day=new Date(v.date+'T12:00:00+05:30');
        const date=Number.isFinite(day.getTime())?calendar.format(day):v.date;
        const slot=typeof v.start==='number' && typeof v.mins==='number'?timeLabel(v.start)+'–'+timeLabel(v.start+v.mins)+' IST':'';
        const title=kind==='bookings'?placeName(v.room)||'Meeting room':v.source==='bundle'?'Bundle pass':'Day pass';
        return <View key={v.code} style={s.row}>
          <View style={s.header}>
            <Text style={s.title}>{title}</Text>
            <Text style={[s.badge,success && s.success,cancelled && s.cancelled]}>{status}</Text>
          </View>
          <Text style={s.date}>{[date,slot].filter(Boolean).join(' · ')}</Text>
          {placeName(v.centre) ? <Text style={s.detail}>Centre · {placeName(v.centre)}</Text> : null}
          {v.person ? <Text style={s.detail}>Name · {v.person}</Text> : null}
          <View style={s.reference}><Text style={s.detail}>Reference</Text><Text selectable style={s.code}>{v.code}</Text></View>
        </View>;
      }))}
  </MemberSheet>;
}
const s=StyleSheet.create({
  historyEntry:{paddingVertical:10,gap:3,borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#CEDBE2'},
  row:{padding:14,gap:5,borderRadius:16,backgroundColor:'#F4F8FA'},
  header:{flexDirection:'row',alignItems:'flex-start',gap:8,marginBottom:3},
  title:{flex:1,fontSize:16,fontWeight:'700',color:'#10273B'},
  date:{fontSize:14,fontWeight:'600',color:'#294456'},
  detail:{fontSize:13,color:'#516677'},
  reference:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:5,borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#CEDBE2',marginTop:4,paddingTop:8},
  code:{fontSize:13,color:'#304958',fontWeight:'600',flexShrink:1},
  badge:{fontSize:12,fontWeight:'700',color:'#334D60',backgroundColor:'#E8EFF2',paddingHorizontal:9,paddingVertical:4,borderRadius:9},
  success:{backgroundColor:'#D8F1E3',color:'#166044'},cancelled:{backgroundColor:'#F9DCE3',color:'#8D1A38'},
  retry:{color:'#006E81',fontWeight:'700',paddingVertical:9},
});
