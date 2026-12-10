import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import HomeIcon from './HomeIcon';
import { BrandLoader } from './Brand';
import MemberSheet from './MemberSheet';
import ProfileHistory, {type HistoryKind} from './ProfileHistory';
import ActiveAccountBadge from './ActiveAccountBadge';
import {
  getProfile, isArchivedBundle, changePassword, getCompanyCredits, MemberApiError, setMemberName, setPassword,
  type CompanyCredits, type MemberAccount, type MemberProfile,
} from '../lib/memberApi';

type Props = {
  showBadge: boolean; badgeDisabled: boolean; badgeError: string; onBadgeChange: (enabled:boolean)=>void;
  account?: MemberAccount; profile: MemberProfile; initials: string; busy: boolean;
  onSelect: (account: MemberAccount) => void; onSwitch: () => void; onSignOut: () => void;
  onUpdated: (profile: MemberProfile) => void; onExpired: () => void;
};
function Action({label, onPress, disabled}: {label: string; onPress: () => void; disabled?: boolean}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled: !!disabled}} disabled={disabled}
    onPress={onPress} style={({pressed}) => [s.action, (pressed || disabled) && s.faded]}>
    <Text style={s.actionText}>{label}</Text></Pressable>;
}
function Fact({label, value, positive}: {label: string; value: string; positive?: boolean}) {
  return <View style={s.fact}><Text style={s.label}>{label}</Text>
    <Text selectable style={[s.value, positive && s.green]}>{value || 'Not provided'}</Text></View>;
}
function Credits({account, onExpired}: {account: MemberAccount; onExpired: () => void}) {
  const [attempt, retry] = useState(0);
  const [balance, setBalance] = useState<CompanyCredits>();
  const [error, setError] = useState('');
  useEffect(() => {
    const ctl = new AbortController();
    getCompanyCredits(account, ctl.signal).then(value => {
      if (!ctl.signal.aborted) {setBalance(value); setError('');}
    }).catch(err => {
      if (ctl.signal.aborted) return;
      if (err instanceof MemberApiError && err.code === 'NOT_SIGNED_IN') onExpired();
      else setError('Company credits are unavailable.');
    });
    return () => ctl.abort();
  }, [account, attempt, onExpired]);
  if (!balance && !error) return <BrandLoader accessibilityLabel="Loading company credits"/>;
  return <>
    <Fact label="Monthly credits" value={balance ? String(balance.allowance) : 'Unavailable'}/>
    <Fact label="Credits left" value={balance ? String(balance.left) : 'Unavailable'} positive={!!balance}/>
    {!!error && <Action label="Retry credit balance" onPress={()=>{setError('');retry(n=>n+1);}}/>}
  </>;
}
function Editor({kind, profile, onUpdated, onClose, onExpired}: Pick<Props,'profile'|'onUpdated'|'onExpired'> & {
  kind:'name'|'password'; onClose:()=>void;
}) {
  const {member} = profile;
  const [name,setName] = useState(member.name);
  const [current,setCurrent] = useState('');
  const [next,setNext] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const ready = kind==='name' ? !!name.trim() && name.trim()!==member.name : next.length>=10 && (!member.hasPassword || !!current);
  async function save() {
    if (!ready || pending.current) return;
    pending.current=true;setBusy(true);setError('');
    try {
      const updated = kind==='name' ? await setMemberName(name) : member.hasPassword ? await changePassword(current,next) : await setPassword(next);
      if (mounted.current && updated.member.id===member.id) onUpdated(updated);
    } catch(err) {
      if (!mounted.current) return;
      if (err instanceof MemberApiError && err.code==='NOT_SIGNED_IN') onExpired();
      else setError(err instanceof Error ? err.message : 'Please try again.');
    } finally {
      pending.current=false;if (mounted.current) setBusy(false);
    }
  }
  return <MemberSheet title={kind==='name'?'Edit name':member.hasPassword?'Change password':'Set password'} onClose={()=>{if (!pending.current) onClose();}}>
    {kind==='name' ? <><Text style={s.label}>Full name</Text><TextInput accessibilityLabel="Full name" value={name} onChangeText={setName}
      editable={!busy} autoCapitalize="words" style={s.input}/></> : <>
      {member.hasPassword && <><Text style={s.label}>Current password</Text><TextInput accessibilityLabel="Current password" secureTextEntry
        editable={!busy} autoCapitalize="none" autoCorrect={false} autoComplete="current-password" value={current} onChangeText={setCurrent} style={s.input}/></>}
      <Text style={s.label}>New password · at least 10 characters</Text><TextInput accessibilityLabel="New password" secureTextEntry
        editable={!busy} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" value={next} onChangeText={setNext} style={s.input}/>{!!next && next.length<10 && <Text style={s.error}>Use at least 10 characters.</Text>}
    </>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <Action label={busy?'Saving…':'Save'} disabled={busy || !ready} onPress={()=>void save()}/>
  </MemberSheet>;
}
export default function MemberProfilePanel({account,profile,initials,busy,onSelect,onSwitch,onSignOut,onUpdated,onExpired,
  showBadge,badgeDisabled,badgeError,onBadgeChange}: Props) {
  const {member}=profile;
  const accounts=profile.accounts.filter(item=>!isArchivedBundle(item));
  const bundles=profile.accounts.filter(item=>item.kind==='bundle');
  const [editor,setEditor]=useState<'name'|'password'>();
  const [history,setHistory]=useState<HistoryKind>();
  const [notice,setNotice]=useState('');
  const [checkingBundles,setCheckingBundles]=useState(false);
  const [bundleError,setBundleError]=useState('');
  const profileRead=useRef<AbortController|null>(null);
  useEffect(()=>()=>profileRead.current?.abort(),[]);
  async function openBundles(){
    if(profileRead.current)return;
    const ctl=new AbortController();
    profileRead.current=ctl;
    setCheckingBundles(true);setBundleError('');
    try{
      const latest=await getProfile(ctl.signal);
      if(ctl.signal.aborted)return;
      if(latest.member.id!==member.id){onExpired();return;}
      onUpdated(latest);setHistory('bundles');
    }catch(err){
      if(ctl.signal.aborted)return;
      if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();
      else if(bundles.length){setHistory('bundles');setBundleError('Showing previously loaded bundles. Open again to refresh.');}
      else setBundleError('Could not load your bundles. Tap Day pass bundles to retry.');
    }finally{if(!ctl.signal.aborted)setCheckingBundles(false);profileRead.current=null;}
  }
  const [deletionInfo,setDeletionInfo]=useState(false);
  const identity=member.identityStatus?.trim();
  const verified=identity?.toLowerCase()==='verified';
  const order={company:0,bundle:1,personal:2};
  return <>
    <Text accessibilityRole="header" style={s.heading}>Profile</Text>
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.green}>{notice}</Text>}
    <View style={s.card}>
      <View style={s.identity}>
        <View style={s.avatar}><Svg width={52} height={52} style={StyleSheet.absoluteFill}><Defs><LinearGradient id="avatar" x2="100%" y2="100%">
          <Stop stopColor="#214AD9"/><Stop offset="1" stopColor="#00A7C5"/></LinearGradient></Defs><Rect width={52} height={52} rx={15} fill="url(#avatar)"/></Svg>
          <Text style={s.initials}>{initials}</Text></View>
        <View style={s.copy}><Text style={s.name}>{member.name}</Text><Text style={s.label}>{member.email || member.mobile}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Edit name" disabled={busy} onPress={()=>setEditor('name')} style={s.edit}><Text style={s.link}>Edit</Text></Pressable>
      </View>
      <Fact label="Account" value={account?.name || 'No linked workspace'}/>
      {account?.kind==='bundle' ? <Fact label="Role" value={account.role==='primary-manager'?'Primary bundle manager':'Bundle manager'}/> :
        <Fact label="Centre" value={account?.centre || ''}/>}
      <Fact label="Identity" value={verified?'✓ Verified':identity || 'Pending'} positive={verified}/>
      {account?.kind==='company' && <><Fact label="Company seats" value="Unavailable"/>
        {account.requiresPassword ? <Text style={s.note}>Open your company workspace to unlock its credit balance.</Text> :
          <Credits key={account.id} account={account} onExpired={onExpired}/>}</>}
    </View>
    <Text accessibilityRole="header" style={s.title}>Booking history</Text>
    <View style={s.historyRow}>
      {(['passes','bookings'] as const).map(kind=>
        <Pressable key={kind} accessibilityRole="button" disabled={!account || account.requiresPassword} onPress={()=>setHistory(kind)}
          style={({pressed})=>[s.historyTile,kind==='passes'?s.passTint:s.roomTint,pressed && s.faded]}>
          <HomeIcon name={kind==='passes'?'passes':'rooms'} size={20} color={kind==='passes'?'#007888':'#3459B0'}/>
          <Text style={s.title}>{kind==='passes'?'My passes':'My rooms'}</Text>
        </Pressable>)}
    </View>
    <Pressable accessibilityRole="button" style={({pressed})=>[s.historyTile,s.bundleTint,pressed && s.faded]} disabled={checkingBundles} onPress={()=>void openBundles()}>
      <HomeIcon name="passCard" size={20} color="#514075"/><Text style={s.title}>{checkingBundles?'Loading day pass bundles…':'Day pass bundles'}</Text>
    </Pressable>
    {!!bundleError && <Text accessibilityRole="alert" style={s.error}>{bundleError}</Text>}
    {history && <ProfileHistory key={(account?.id ?? '')+history} bundles={bundles} account={account?.requiresPassword?undefined:account} kind={history} onClose={()=>setHistory(undefined)} onExpired={onExpired}/>}
    <View style={s.section}><Text accessibilityRole="header" style={s.title}>Your account</Text><Text style={s.label}>{accounts.length} {accounts.length===1?'part':'parts'}</Text></View>
    <View style={s.card}>
      <Fact label="Email" value={member.email}/><Fact label="Mobile" value={member.mobile}/>
      {[...accounts].sort((a,b)=>order[a.kind]-order[b.kind]).map((part,index)=>{
        const open=part.kind===account?.kind && part.id===account.id;
        const detail=part.kind==='personal'?'Your own day passes, rooms and events':part.kind==='bundle'?(part.role==='primary-manager'?'Primary bundle manager':'Bundle manager')+' · team passes and people':
          part.role==='company-admin'?'Company admin · rooms on credits, manage people':'Company account · rooms on credits, requests';
        return <Pressable key={part.kind+part.id} accessibilityRole="button" disabled={busy} onPress={()=>onSelect(part)} style={[s.account,index>0 && s.accountDivider]}>
          <View style={[s.icon,part.kind==='personal' && s.personalIcon]}><HomeIcon name={part.kind==='company'?'seat':part.kind==='personal'?'profile':'passes'} color={part.kind==='personal'?'#7755AC':'#00849E'} size={18}/></View>
          <View style={s.copy}><Text style={s.title}>{part.name}</Text><Text style={s.label}>{detail}
            {part.kind==='bundle' && accounts.some(other=>other.kind==='bundle' && other.id!==part.id && other.name===part.name)?' · '+part.id:''}</Text></View>
          <View style={{alignItems:'flex-end',gap:4}}>
            {open && <ActiveAccountBadge/>}
            {part.requiresPassword && <Text style={s.locked}>Locked</Text>}
          </View>
        </Pressable>;
      })}
    </View>
    {accounts.length>1 && <Action label="Switch" onPress={onSwitch} disabled={busy}/>}
    <Text accessibilityRole="header" style={s.title}>Sign-in</Text>
    <View style={s.card}><Text style={s.note}>{member.hasPassword?'Use your Nukleus password to sign in.':'You can sign in with a code sent to your email.'}</Text>
      <Action label={member.hasPassword?'Change password':'Set password'} disabled={busy} onPress={()=>setEditor('password')}/></View>
    <Text accessibilityRole="header" style={s.title}>Notifications</Text>
    <View style={s.card}>
      <View style={s.account}><View style={s.copy}><Text style={s.title}>Email</Text><Text style={s.label}>Sign-in codes and pass emails</Text></View>
        <Text style={s.managed}>Automatic</Text></View>
      <View style={[s.account,s.accountDivider]}><View style={s.copy}><Text style={s.title}>App notifications</Text>
        <Text style={s.label}>Show the unread badge on this device</Text></View>
        <Switch accessibilityLabel="Show unread notification badge" value={showBadge} disabled={badgeDisabled}
          onValueChange={onBadgeChange} trackColor={{false:'#CFD9E1',true:'#139951'}} thumbColor="white"/></View>
      {!!badgeError && <Text accessibilityRole="alert" style={s.error}>{badgeError}</Text>}
    </View>
    <Text accessibilityRole="header" style={s.title}>Privacy</Text>
    <View style={s.card}><Text style={s.note}>Your profile includes your account details and identity verification status. Contact your centre if you have questions about how your personal information is used.</Text>
      <Action label="Ask to delete my account" onPress={()=>setDeletionInfo(true)}/></View>
    <Pressable accessibilityRole="button" disabled={busy} onPress={onSignOut} style={({pressed})=>[s.action,s.signOut,(busy || pressed) && s.faded]}>
      <HomeIcon name="signOut" size={17} color="#C52937"/><Text style={s.signOutText}>Sign out</Text></Pressable>
    {deletionInfo && <MemberSheet title="Ask to delete your account" onClose={()=>setDeletionInfo(false)}>
      <Text style={s.note}>Contact {account?.kind==='company'?'your company admin or centre team':'your centre team'} to request deletion. Share the email or mobile number shown in your profile so they can find your account.</Text>
      <Action label="Close" onPress={()=>setDeletionInfo(false)}/></MemberSheet>}
    {editor && <Editor kind={editor} profile={profile} onExpired={onExpired} onClose={()=>setEditor(undefined)} onUpdated={updated=>{
      setNotice(editor==='name'?'Name saved.':'Password updated.');setEditor(undefined);onUpdated(updated);
    }}/>}
  </>;
}
const s=StyleSheet.create({
  historyRow:{flexDirection:'row',gap:10},
  historyTile:{flex:1,minHeight:58,flexDirection:'row',justifyContent:'center',alignItems:'center',gap:7,borderRadius:15,padding:8},
  bundleTint:{backgroundColor:'#CABCE3'},
  passTint:{backgroundColor:'#A7D9D3'},
  roomTint:{backgroundColor:'#B7CBED'},
  accountDivider:{borderTopWidth:1,borderTopColor:'#DBE4EC'},
  personalIcon:{backgroundColor:'#F0EAFA'},managed:{fontSize:12,color:'#316D58',fontWeight:'600'},
  signOut:{flexDirection:'row',gap:7,borderColor:'#F2BBC0'},signOutText:{color:'#C52937',fontSize:15,fontWeight:'700'},
  heading:{fontSize:20,fontWeight:'800',color:'#0D2036'},title:{fontWeight:'700',color:'#102339',fontSize:15},
  card:{backgroundColor:'white',borderRadius:18,paddingHorizontal:16,paddingVertical:12,boxShadow:'0 3px 9px rgba(16,35,57,.07)'},
  identity:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:8,marginBottom:6},avatar:{width:52,height:52,alignItems:'center',justifyContent:'center'},
  initials:{fontSize:19,fontWeight:'800',color:'white'},name:{fontSize:17,fontWeight:'700',color:'#102339'},copy:{flex:1,minWidth:0,gap:2},
  fact:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:14,paddingVertical:9,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#DFE7EE'},
  label:{color:'#51697A',fontSize:13,lineHeight:19,flexShrink:1},value:{color:'#102339',fontSize:14,fontWeight:'700',maxWidth:'65%',textAlign:'right'},green:{color:'#087D47'},
  section:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},account:{flexDirection:'row',alignItems:'center',gap:11,paddingVertical:12},
  locked:{color:'#725522',fontSize:12,fontWeight:'600'},
  icon:{width:38,height:38,borderRadius:11,alignItems:'center',justifyContent:'center',backgroundColor:'#DFF5FA'},
  action:{minHeight:46,borderRadius:12,backgroundColor:'white',borderWidth:1,borderColor:'#DCE5EC',justifyContent:'center',alignItems:'center'},
  actionText:{fontSize:15,fontWeight:'700',color:'#15374D'},edit:{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center'},link:{color:'#086B84',fontWeight:'600'},
  note:{color:'#51697A',fontSize:14,lineHeight:21,paddingVertical:8},error:{color:'#A02A35'},faded:{opacity:0.55},
  input:{minHeight:46,borderRadius:12,borderWidth:1,borderColor:'#CEDCE5',padding:12,color:'#102339',fontSize:16},
});
