import {validGstin} from '../lib/formValidation';
import {useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import MemberSheet from './MemberSheet';
import HomeIcon from './HomeIcon';
import {PassButton} from './GuestPassCheckout';
import {memberMessage,MemberApiError,placeName,request,type Catalogue} from '../lib/memberApi';

export default function TeamPassRequest({centre,centres,onExpired,onOpenBundle}:{centre:string;centres:Catalogue['centres'];onExpired:()=>void;onOpenBundle:()=>Promise<boolean>}){
  const [open,setOpen]=useState(false),[company,setCompany]=useState(''),[team,setTeam]=useState('5'),[passes,setPasses]=useState('100');
  const [days,setDays]=useState(30),[selected,setSelected]=useState<string[]>([]),[gstin,setGstin]=useState(''),[note,setNote]=useState('');
  const [receipt,setReceipt]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const pending=useRef(false);
  const checking=useRef(false);
  const [checkingAccess,setCheckingAccess]=useState(false),[accessNote,setAccessNote]=useState('');
  async function checkAccess(){
    if(checking.current)return;
    checking.current=true;setCheckingAccess(true);setAccessNote('');
    try{
      if(!await onOpenBundle())setAccessNote('Your member account has no linked bundle yet. Your team workspace appears here once Nukleus assigns you as a manager.');
    }catch(err){
      if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();
      else setAccessNote(err instanceof Error?err.message:'Could not check your bundle.');
    }finally{checking.current=false;setCheckingAccess(false);}
  }
  const positive=(v:string)=>/^\d+$/.test(v) && Number.isSafeInteger(Number(v)) && Number(v)>0;
  const valid=!!company.trim() && positive(team) && positive(passes) && !!selected.length && (!gstin || validGstin(gstin));
  async function submit(){
    if(pending.current || !valid)return;
    pending.current=true;setBusy(true);setError('');
    try{
      const reply=await request<{request?:string;message?:string}>('/bundle-requests',{method:'POST',body:{company:company.trim(),teamSize:Number(team),passes:Number(passes),validityDays:days,centres:selected,...(gstin && {gstin}),...(note.trim() && {note:note.trim()})}});
      if(!reply?.request && !reply?.message)throw new Error('We could not confirm the request. Check with reception before sending again.');
      setReceipt([company.trim()+' · '+passes+' passes, '+days+' days',memberMessage(reply.message,'Request received.'),reply.request].filter(Boolean).join('\n'));setOpen(false);
    }catch(err){if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();else setError(err instanceof Error?err.message:'Could not send request.');}
    finally{pending.current=false;setBusy(false);}
  }
  return <View style={s.card}><View style={s.row}><View style={s.icon}><HomeIcon name="profile" color="#7959B5"/></View><View style={s.copy}>
    <Text style={s.title}>Coming with a team?</Text><Text style={s.note}>A bundle of passes for your team, bought once and used over 30 days or more.</Text></View></View>
    {!!receipt && <View><Text style={s.title}>Sent to sales</Text><Text style={s.note}>{receipt}</Text></View>}
    <PassButton secondary label="Get a bundle" onPress={()=>{setSelected(centre?[centre]:[]);setError('');setOpen(true);}}/>
    <PassButton secondary label={checkingAccess?'Checking…':'Check bundle access'} disabled={checkingAccess} onPress={()=>void checkAccess()}/>
    {!!accessNote && <Text accessibilityLiveRegion="polite" style={s.note}>{accessNote}</Text>}
    {open && <MemberSheet title="Get a day pass bundle" onClose={()=>{if(!pending.current)setOpen(false);}}>
      <Text style={s.note}>Tell sales how many passes your team needs.</Text>
      {([{label:'Company',value:company,change:setCompany},{label:'People in the team',value:team,change:setTeam,numeric:true},{label:'Passes',value:passes,change:setPasses,numeric:true},
        {label:'GSTIN (optional)',value:gstin,change:(v:string)=>setGstin(v.toUpperCase())},{label:'Note (optional)',value:note,change:setNote}]).map(f=><View key={f.label}><Text>{f.label}</Text><TextInput editable={!busy} accessibilityLabel={f.label} value={f.value} onChangeText={f.change} keyboardType={f.numeric?'numeric':'default'} style={s.input}/>{!!f.value && f.numeric && !positive(f.value) && <Text>Enter a whole number greater than zero.</Text>}{f.label.startsWith("GSTIN") && !!gstin && !validGstin(gstin) && <Text>Enter the 15-character GSTIN.</Text>}</View>)}
      <Text>Use them within</Text><View style={s.row}>{[30,60,90].map(n=><PassButton key={n} secondary={days!==n} disabled={busy} label={n+' days'} onPress={()=>setDays(n)}/>)}</View>
      <Text>Centres you want to use</Text>{centres.map(c=>{const id=typeof c==='string'?c:c.code;const checked=selected.includes(id);return <Pressable key={id} disabled={busy} accessibilityRole="checkbox" accessibilityState={{checked}} onPress={()=>setSelected(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id])} style={s.input}><Text>{checked?'✓  ': '○  '}{placeName(c)}</Text></Pressable>;})}
      {!!error && <Text accessibilityRole="alert">{error}</Text>}<PassButton label={busy?'Sending…':'Send request'} disabled={!valid || busy} onPress={()=>void submit()}/>
    </MemberSheet>}
  </View>;
}
const s=StyleSheet.create({card:{backgroundColor:'white',borderRadius:18,padding:16,gap:12,boxShadow:'0 3px 8px rgba(16,35,57,.07)'},row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8},copy:{flex:1},icon:{backgroundColor:'#F1EBF9',borderRadius:12,padding:10},title:{fontSize:15,fontWeight:'700',color:'#102339'},note:{fontSize:13,lineHeight:19,color:'#516879'},input:{borderRadius:12,borderWidth:1,borderColor:'#D6E1E9',padding:10,color:'#102339'}});
