import { useEffect, useState, type ReactNode } from 'react';
import { ImageBackground, Pressable, StyleSheet, Text, View } from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import HomeIcon from './HomeIcon';
import MemberSheet from './MemberSheet';
import {getHomeBookings, MemberApiError, type MemberAccount} from '../lib/memberApi';
import {getDashboardPasses} from '../lib/homeData';
import {timeLabel} from '../lib/roomBooking';

export default function PersonalBookingHome({name,account,onDay,onRoom,onExpired,children}:{
  name:string;account:MemberAccount;onDay:()=>void;onRoom:()=>void;onExpired:()=>void;children:ReactNode;
}){
  const [sheet,setSheet]=useState<'bookings'|'passes'>();
  const [bookings,setBookings]=useState<Awaited<ReturnType<typeof getHomeBookings>>>();
  const [passes,setPasses]=useState<Awaited<ReturnType<typeof getDashboardPasses>>>();
  const [bookingError,setBookingError]=useState(''),[passError,setPassError]=useState('');
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const ctl=new AbortController();
    getHomeBookings(account,ctl.signal).then(rows=>{if(!ctl.signal.aborted){setBookings(rows);setBookingError('');}}).catch(err=>{
      if(ctl.signal.aborted)return;
      if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();
      else setBookingError('Room bookings could not be loaded.');
    });
    return ()=>ctl.abort();
  },[account,onExpired,attempt]);
  useEffect(()=>{
    if(sheet!=='passes')return;
    const ctl=new AbortController();
    getDashboardPasses(account,ctl.signal).then(rows=>{if(!ctl.signal.aborted){setPasses(rows);setPassError('');}}).catch(err=>{
      if(ctl.signal.aborted)return;
      if(err instanceof MemberApiError && err.code==='NOT_SIGNED_IN')onExpired();
      else setPassError('Day passes could not be loaded.');
    });
    return ()=>ctl.abort();
  },[sheet,account,onExpired,attempt]);
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  const rows=sheet==='passes'?passes:bookings;
  const error=sheet==='passes'?passError:bookingError;
  const again=<Pressable accessibilityRole="button" onPress={()=>retry(n=>n+1)}><Text style={s.link}>Retry</Text></Pressable>;
  const next=bookings?.[0];
  function slot(b:NonNullable<typeof next>){return [b.date,b.start!=null && b.mins!=null?timeLabel(b.start)+' – '+timeLabel(b.start+b.mins):'',b.centre].filter(Boolean).join(' · ');}
  return <>
    <View><Text style={s.greeting}>Good {hour<12?'morning':hour<17?'afternoon':'evening'},</Text><Text accessibilityRole="header" style={s.name}>{name}</Text><Text style={s.note}>Book workspaces, meeting rooms and day passes across Nukleus centres.</Text></View>
    <ImageBackground source={require('../../assets/login-lobby.jpg')} resizeMode="cover" style={s.banner}>
      <LinearGradient colors={['transparent','#091727DF']} style={s.overlay}><Text style={s.bannerTitle}>Find. Book. Work.</Text><Text style={s.bannerNote}>Flexible workspaces, ready for your team.</Text></LinearGradient>
    </ImageBackground>
    <View style={s.row}>{([['Day pass','passCard',onDay],['Meeting room','rooms',onRoom],['My room','calendar',()=>setSheet('bookings')],['My passes','passes',()=>setSheet('passes')]] as const).map(([label,icon,action],i)=>
      <Pressable accessibilityRole="button" key={label} onPress={action} style={[s.tile,i===0 && s.active]}><HomeIcon name={icon} color="#183449" size={22}/><Text style={s.tileText}>{label}</Text></Pressable>)}</View>
    <Text accessibilityRole="header" style={s.title}>Quick booking</Text>{children}
    <View style={s.bar}><Text accessibilityRole="header" style={s.title}>My bookings</Text><Pressable accessibilityRole="button" onPress={()=>setSheet('bookings')}><Text style={s.link}>View all ›</Text></Pressable></View>
    {next?<Pressable accessibilityRole="button" style={s.item} onPress={()=>setSheet('bookings')}><HomeIcon name="calendar" color="#08758C"/><View style={{flex:1}}><Text style={s.strong}>{next.title}</Text><Text style={s.note}>{slot(next)}</Text></View></Pressable>:
      <View><Text style={s.note}>{bookingError || (bookings?'No upcoming room bookings.':'Loading your bookings…')}</Text>{!!bookingError && again}</View>}
    {sheet && <MemberSheet title={sheet==='passes'?'My passes':'My room'} onClose={()=>setSheet(undefined)}>
      {error?<><Text>{error}</Text>{again}</>:rows?.length?rows.map(b=><View key={b.code} style={s.record}><Text style={s.strong}>{b.title}</Text><Text style={s.note}>{slot(b)}</Text><Text style={s.note}>{b.code} · {b.status}</Text></View>):<Text>{rows?'No upcoming '+(sheet==='passes'?'passes.':'room bookings.'):'Loading…'}</Text>}
    </MemberSheet>}
  </>;
}
const s=StyleSheet.create({
  greeting:{color:'#183449',fontSize:16},name:{color:'#102339',fontSize:25,fontWeight:'800'},note:{color:'#516879',fontSize:13,lineHeight:19},
  banner:{height:145,borderRadius:15,overflow:'hidden'},overlay:{flex:1,justifyContent:'flex-end',padding:16},bannerTitle:{fontSize:23,color:'white',fontWeight:'800'},bannerNote:{color:'white',fontSize:12},
  row:{flexDirection:'row',gap:6},tile:{flex:1,minHeight:68,paddingHorizontal:2,paddingVertical:8,borderRadius:12,alignItems:'center',justifyContent:'center',gap:5,backgroundColor:'#EDF3F6'},active:{backgroundColor:'#D8F0F4'},tileText:{textAlign:'center',color:'#183449',fontWeight:'600',fontSize:12},
  bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},title:{fontWeight:'800',color:'#102339',fontSize:18},strong:{fontWeight:'700',color:'#183449'},link:{fontWeight:'700',color:'#076A82',padding:4},item:{flexDirection:'row',gap:12,alignItems:'center',padding:12,borderRadius:12,backgroundColor:'white'},record:{paddingVertical:10,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#CAD8DE'}
});
