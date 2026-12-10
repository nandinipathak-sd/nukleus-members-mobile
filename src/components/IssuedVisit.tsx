import {useEffect,useState} from 'react'
import {Pressable,Text,View} from 'react-native'
import MemberSheet from './MemberSheet'
import {request,placeName,type Place} from '../lib/memberApi'
import {BrandLoader} from './Brand'

type Visit = {code:string;date:string;person?:string;room?:Place;centre:Place;status:string;entryCode?:string}

export default function IssuedVisit({code,room,onClose}:{code:string;room:boolean;onClose:()=>void}) {
  const [visit,setVisit]=useState<Visit>()
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    request<Visit>((room?'/bookings/':'/passes/')+encodeURIComponent(code),{signal:controller.signal}).then(data=>{
      if(data.code!==code)throw new Error('Unable to confirm this reference.')
      if(!controller.signal.aborted)setVisit(data)
    }).catch(err=>{if(!controller.signal.aborted)setError(err instanceof Error?err.message:'Unable to load details.')})
    return ()=>controller.abort()
  },[room,code,attempt])
  return <MemberSheet title={room?'Booking details':'Pass details'} onClose={onClose}>
    {visit ? <View style={{gap:8}}><Text selectable>{visit.code}</Text><Text>{visit.person || placeName(visit.room)}</Text>
      <Text>{placeName(visit.centre)} · {visit.date}</Text><Text>{visit.status}</Text>
      {!!visit.entryCode && <Text selectable>Entry code · {visit.entryCode}</Text>}</View> :
      error ? <><Text>{error}</Text><Pressable accessibilityRole="button" onPress={()=>{setError('');retry(n=>n+1)}}><Text>Try again</Text></Pressable></> : <BrandLoader/>}
  </MemberSheet>
}
