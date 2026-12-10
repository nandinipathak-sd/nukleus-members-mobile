import {useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import DateField from './BirthDateField';
import MemberSheet from './MemberSheet';
import {PassButton} from './GuestPassCheckout';
import {validEmail, validPhone} from '../lib/formValidation';
import {dateInKolkata, MemberApiError, placeName, request} from '../lib/memberApi';
import {bundleDate, type BundleDetails, type BundlePass, type BundlePerson, type DrawReceipt} from '../lib/teamBundle';

export type BundleForm = {kind:'draw'} | {kind:'add'; directory:'team'|'managers'} |
  {kind:'remove'; directory:'team'|'managers'; person:BundlePerson; id:string|number} | {kind:'return'; pass:BundlePass};
const formTitle = (form:BundleForm) => {
  switch (form.kind) {
    case 'draw': return 'Use passes for the team';
    case 'return': return 'Request a pass return';
    case 'add': return form.directory === 'team' ? 'Add a person to the team' : 'Add a manager';
    case 'remove': return 'Remove ' + form.person.name + '?';
  }
};
function Field({label,value,onChange,kind,multiline=false}:{label:string;value:string;onChange:(text:string)=>void;kind?:'email-address'|'phone-pad';multiline?:boolean}){
  return <View style={s.field}><Text style={s.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} keyboardType={kind}
      autoCapitalize={kind?'none':'sentences'} multiline={multiline} style={[s.input,multiline&&s.multiline]}/></View>;
}
export default function BundleForms({form,base,bundle,team,onClose,onSaved,onError}:{
  form:BundleForm; base:string; bundle:BundleDetails; team:BundlePerson[];
  onClose:()=>void; onSaved:(notice:string,receipt?:DrawReceipt)=>void; onError:(error:unknown)=>void;
}){
  const today=dateInKolkata();
  const earliest=bundle.validFrom>today?bundle.validFrom:today;
  const centres=bundle.centres.map(c=>({code:typeof c==='string'?c:c.code,name:placeName(c)}));
  const [centre,setCentre]=useState(centres[0]?.code ?? '');
  const [date,setDate]=useState(earliest);
  const [ids,setIds]=useState<(string|number)[]>([]);
  const [name,setName]=useState(''),[mobile,setMobile]=useState(''),[email,setEmail]=useState(''),[reason,setReason]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
  const submitting=useRef(false);
  const validPerson=!!name.trim() && (!!mobile.trim() || (form.kind==='add' && form.directory==='managers' && !!email.trim())) &&
    (!mobile.trim() || validPhone(mobile)) && (!email.trim() || validEmail(email));
  const valid=form.kind==='draw' ? !!centre && date>=earliest && date<=bundle.lastDrawDate && ids.length>0 && ids.length<=bundle.left :
    form.kind==='return' ? !!reason.trim() : form.kind==='add' ? validPerson : true;
  function close(){if (!submitting.current) {if (uncertain) onSaved('Check the updated bundle before trying again.'); else onClose();}}
  async function submit(){
    if(submitting.current || !valid || uncertain)return;
    submitting.current=true;setBusy(true);setError('');
    try{
      if(form.kind==='draw'){
        const receipt=await request<DrawReceipt>(base+'/passes',{method:'POST',body:{centre,date,teamMemberIds:ids}});
        if(!Array.isArray(receipt?.passes) || !receipt.passes.length){
          setUncertain(true);setError('Check the pass list to confirm which passes were issued.');return;
        }
        onSaved('Team passes issued.',receipt);
      } else if(form.kind==='return'){
        await request('/bundle-passes/'+encodeURIComponent(form.pass.code)+'/return-request',{method:'POST',body:{reason:reason.trim()}});
        onSaved('Return requested. You can follow the decision in Activity.');
      } else if(form.kind==='remove'){
        await request(base+'/'+form.directory+'/'+encodeURIComponent(String(form.id)),{method:'DELETE'});
        onSaved(form.person.name+' removed.');
      } else {
        const result=await request<{alreadyMember?:boolean}>(base+'/'+form.directory,{method:'POST',
          body:{name:name.trim(),...(mobile.trim()&&{mobile:mobile.trim()}),...(email.trim()&&{email:email.trim()})}});
        onSaved(result?.alreadyMember ? name.trim()+' is already listed.' : name.trim()+' added.');
      }
    }catch(err){
      onError(err);
      if(err instanceof MemberApiError && (!err.status || err.status>=500)){
        setUncertain(true);setError('The result could not be confirmed. Close this form to refresh the bundle.');
      }else setError(err instanceof Error?err.message:'Please try again.');
    }finally{submitting.current=false;setBusy(false);}
  }
  return <MemberSheet title={formTitle(form)} onClose={close}>
    {form.kind==='draw' && <>
      <Text style={s.note}>Choose a centre, a day and the people coming. Each person gets one entry code.</Text>
      <Text style={s.label}>Centre</Text><View accessibilityRole="radiogroup" style={s.choices}>{centres.map(c=>
        <Pressable key={c.code} accessibilityRole="radio" accessibilityState={{checked:c.code===centre}}
          onPress={()=>setCentre(c.code)} style={[s.choice,c.code===centre&&s.selected]}>
          <Text style={s.label}>{c.name}</Text></Pressable>)}</View>
      <DateField label="Visit date" earliest={earliest} latest={bundle.lastDrawDate} value={date} onSelect={setDate}/>
      <Text style={s.label}>Who is coming?</Text>
      {team.map(person=>{
        const id=person.id;
        if(id==null)return null;
        const selected=ids.includes(id);
        return <Pressable key={id} accessibilityRole="checkbox" accessibilityState={{checked:selected}}
          onPress={()=>setIds(prev=>prev.includes(id)?prev.filter(value=>value!==id):[...prev,id])} style={[s.choice,selected&&s.selected]}>
          <Text style={s.label}>{selected?'✓  ':'○  '}{person.name}</Text></Pressable>;
      })}
      {!team.length && <Text style={s.note}>Add a person to your team first.</Text>}
      {ids.length>bundle.left && <Text style={s.error}>You have {bundle.left} passes left.</Text>}
    </>}
    {form.kind==='add' && <>
      <Field label="Full name" value={name} onChange={setName}/>
      {form.directory==='managers'&&<Text style={s.note}>Enter a mobile number or email address.</Text>}
      <Field label="Mobile" value={mobile} onChange={setMobile} kind="phone-pad"/>
      <Field label="Email (optional)" value={email} onChange={setEmail} kind="email-address"/>
      {!!mobile && !validPhone(mobile) && <Text style={s.error}>Enter a valid mobile number.</Text>}
      {!!email && !validEmail(email) && <Text style={s.error}>Enter a valid email address.</Text>}
    </>}
    {form.kind==='remove' && <Text style={s.note}>{form.person.name} will be removed from this bundle’s {form.directory==='team'?'team':'managers'}.</Text>}
    {form.kind==='return' && <><Text style={s.note}>{[form.pass.person,bundleDate(form.pass.date),form.pass.code].join(' · ')}</Text>
      <Field label="Reason for returning the pass" value={reason} onChange={setReason} multiline/></>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {uncertain?<PassButton label="Close and refresh" onPress={close}/>:<PassButton label={busy?'Saving…':form.kind==='draw'?'Issue selected passes':
      form.kind==='return'?'Send return request':form.kind==='remove'?'Confirm removal':form.directory==='team'?'Add person':'Add manager'}
      disabled={!valid || busy} onPress={()=>void submit()}/>}
  </MemberSheet>;
}
const s=StyleSheet.create({
  field:{gap:6},label:{color:'#213D53',fontSize:14,fontWeight:'600'},note:{color:'#52697B',fontSize:14,lineHeight:21},
  input:{minHeight:46,borderRadius:12,borderWidth:1,borderColor:'#CEDDE7',padding:11,color:'#102A40'},
  multiline:{minHeight:82,textAlignVertical:'top'},choices:{flexDirection:'row',flexWrap:'wrap',gap:7},
  choice:{padding:12,borderWidth:1,borderColor:'#D6E2EB',borderRadius:12},selected:{borderColor:'#078099',backgroundColor:'#E7F8FC'},
  error:{color:'#9C2432',lineHeight:19},
});
