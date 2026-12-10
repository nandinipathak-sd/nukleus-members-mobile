import {useEffect,useState} from 'react'
import { request } from '../lib/memberApi'
type Profile = { identity?: {email?:string}; billing?: {companyName?:string; gstin?:string} }
export function useCheckoutProfile() {
  const [profile,setProfile] = useState<Profile>()
  useEffect(()=>{
    const controller = new AbortController()
    request<Profile>('/me',{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted) setProfile(result)
    }).catch(()=>{})
    return ()=>controller.abort()
  },[])
  const email = profile?.identity?.email?.trim()
  const notice = email ? 'The proforma invoice will be emailed to '+email+'.' :
    profile ? 'Your proforma invoice will be created. Your account has no email address for delivery.' : ''
  return {profile,email,notice}
}

export function useBillingDraft(initial?: {companyName:string;gstin:string}) {
  const {profile}=useCheckoutProfile()
  const [companyDraft,setCompany]=useState<string | undefined>(initial?.companyName)
  const [taxDraft,setGstin]=useState<string | undefined>(initial?.gstin)
  return {company:companyDraft ?? profile?.billing?.companyName ?? '',gstin:taxDraft ?? profile?.billing?.gstin ?? '',setCompany,setGstin}
}
