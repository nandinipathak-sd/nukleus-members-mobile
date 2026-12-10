import { useEffect, useRef, useState } from 'react'
import { request } from '../lib/memberApi'

export const aadhaarType = 'Aadhaar (DigiLocker)'
type Check = { code: string; status: string; url?: string; aadhaarName?: string; masked?: string; error?: string; expiresAt?: string }

export function useAadhaar(person: string, resumeCode?: string) {
  const [check, setCheck] = useState<Check>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const [owner,setOwner]=useState({person,resumeCode})
  if(owner.person!==person || owner.resumeCode!==resumeCode){
    setOwner({person,resumeCode})
    setCheck(resumeCode ? {code:resumeCode,status:'pending'} : undefined)
    setError('')
    setBusy(false)
  }
  useEffect(() => () => { active.current?.abort(); active.current = null }, [person,resumeCode])

  async function start(open: (url: string) => void | Promise<void>) {
    if (!person.trim() || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setCheck(undefined)
    setError('')
    try {
      const result = await request<Check>('/kyc/aadhaar', { method: 'POST', body: { person: person.trim() }, signal: controller.signal })
      if (controller.signal.aborted) return
      if (!result?.code || !result.url || !/^https:\/\//i.test(result.url)) throw new Error('DigiLocker did not return a secure verification link. Please try again.')
      setCheck(result)
      await open(result.url)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to start DigiLocker.')
    } finally {
      if (!controller.signal.aborted) { active.current = null; setBusy(false) }
    }
  }
  const code = check?.code
  const status = check?.status
  const expires = check?.expiresAt
  useEffect(() => {
    if (!code || status !== 'pending') return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      if (expires && Date.parse(expires) <= Date.now()) {
        setCheck(current => current && {...current, status:'expired'})
        return
      }
      try {
        const result = await request<Check>('/kyc/aadhaar/' + encodeURIComponent(code!), {signal: controller.signal})
        if (controller.signal.aborted) return
        if (result.code !== code || !result.status) throw new Error('Unable to confirm the Aadhaar check.')
        setCheck(current => ({...current, ...result}))
        setError('')
        if (result.status !== 'pending') return
      } catch (cause) {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : 'Unable to check verification.')
      }
      timer = setTimeout(poll, 3000)
    }
    timer = setTimeout(poll, 3000)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [code, status, expires, person])
  useEffect(()=>{
    if(status!=='verified' || !expires)return
    const timer=setTimeout(()=>setCheck(current=>current && {...current,status:'expired'}),Math.max(0,Date.parse(expires)-Date.now()))
    return ()=>clearTimeout(timer)
  },[status,expires,code])
  const verified = status === 'verified'
  const advice = /does not match/i.test(check?.error || '') ? ' Correct the name on the pass and try again.' : ''
  const message = error || (verified ? ['Aadhaar verified', check?.aadhaarName, check?.masked].filter(Boolean).join(' · ') :
    status === 'pending' ? 'Complete verification in DigiLocker. This page will update automatically.' :
    (check?.error ? check.error + advice : '') || (status ? 'Verification was not completed. Please try again.' : ''))
  return { start, busy, pending: status === 'pending', url: check?.url, code: verified ? code : undefined, message, retry: !!status }
}
