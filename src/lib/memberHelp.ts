import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { MemberApiError as MemberError, request, getProfile } from './memberApi'
import {memberTimestamp} from './notificationData'

type Options=NonNullable<Parameters<typeof request>[1]>
async function memberRequest<T>(path:string,options:Options){
  try{return await request<T>(path,options)}
  catch(err){
    if(err instanceof MemberError && err.code==='NOT_FOUND' && err.message==='Member API route not found.'){
      throw new MemberError(503,'TICKETS_UNAVAILABLE','The centre help service is temporarily unavailable.')
    }
    if(err instanceof MemberError && err.code==='NOT_SIGNED_IN'){
      try{await getProfile(options.signal)}catch(identityError){
        if(identityError instanceof MemberError && identityError.code==='NOT_SIGNED_IN')throw identityError
      }
      throw new MemberError(503,'TICKETS_UNAVAILABLE','The centre help service is temporarily unavailable.')
    }
    throw err
  }
}

export type Row = Record<string, unknown>
export function row(v:unknown):Row { return v && typeof v==='object' && !Array.isArray(v)?v as Row:{} }
export function text(...values:unknown[]){return values.find((v):v is string=>typeof v==='string' && !!v.trim()) || ''}
export function list(v:unknown,field:string):unknown[] {
  const items=Array.isArray(v)?v:row(v)[field]
  if(!Array.isArray(items))throw new Error('The centre returned incomplete information. Please try again or contact reception.')
  return items
}
export function message(err:unknown){
  if(err instanceof MemberError && err.code==='TICKETS_UNAVAILABLE')return 'Requests can’t be raised in the app just now. Please contact your centre’s reception.'
  return err instanceof Error?err.message:'Please try again.'
}
export function useHelpRead<T>(path:string,parse:(value:unknown)=>T,onError:(error:unknown)=>void,live=false,refreshVersion=0){
  const [version,refresh]=useState(0)
  const pending=useRef<AbortController|null>(null)
  const retry=useCallback(()=>refresh(n=>n+1),[])
  const [result,setResult]=useState<{path:string;data?:T;error?:string;code?:string}>()
  useEffect(()=>{
    if(!path)return
    async function read(){
      if(pending.current)return
      const ctl=new AbortController()
      pending.current=ctl
      try{
        const data=parse(await memberRequest<unknown>(path,{signal:ctl.signal}))
        if(!ctl.signal.aborted)setResult({path,data})
      }catch(err){
        if(!ctl.signal.aborted){
          onError(err)
          const transient=err instanceof MemberError && (err.status===0 || err.status>=500 || err.status===429)
          setResult(old=>({path,data:live && transient && old?.path===path?old.data:undefined,
            error:message(err),code:err instanceof MemberError?err.code:undefined}))
        }
      }finally{if(pending.current===ctl)pending.current=null}
    }
    void read()
    const timer=live?setInterval(()=>{if(AppState.currentState==='active')void read()},10000):undefined
    const listener=live?AppState.addEventListener('change',state=>{if(state==='active')void read()}):undefined
    return ()=>{
      pending.current?.abort()
      pending.current=null
      clearInterval(timer)
      listener?.remove()
    }
  },[path,version,parse,onError,live,refreshVersion])
  function replaceData(data:T){pending.current?.abort();pending.current=null;setResult({path,data})}
  return {...(result?.path===path?result:{}),replaceData,retry}
}
export function useTicketWrite(onError:(err:unknown)=>void){
  const attempt=useRef({signature:'',key:''})
  const lock=useRef(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [code,setCode]=useState('')
  const [forbidden,setForbidden]=useState('')
  async function send(path:string,body:object|undefined,done:(v:unknown)=>void){
    if(lock.current)return
    lock.current=true;setBusy(true);setError('');setCode('')
    try{
      const signature=JSON.stringify([path,body])
      if(signature!==attempt.current.signature)attempt.current={signature,key:randomUUID()}
      const value=await memberRequest(path,{method:'POST',body,idempotencyKey:attempt.current.key})
      done(value)
      attempt.current.signature=''
    }catch(err){onError(err);setError(message(err));if(err instanceof MemberError){setCode(err.code);if(err.code==='FORBIDDEN')setForbidden(path)}}
    finally{lock.current=false;setBusy(false)}
  }
  return {send,error,code,busy,forbidden}
}
export function choices(v:unknown){
  if(!Array.isArray(v))return []
  return v.map(item=>{
    const r=row(item)
    const numericId=typeof r.id==='number' && Number.isSafeInteger(r.id) && r.id>0 ? r.id : undefined
    const code=text(item,r.code,r.id,numericId?.toString(),r.value,r.key,r.name)
    return {code,label:text(item,r.label,r.name,r.title,code),types:r.types ?? r.problems,numericId,needsNote:r.needsNote===true}
  }).filter(x=>x.code && x.label)
}
export function categoryProblems(source:unknown,category:string){
  const grouped=!Array.isArray(source)
  const entries=grouped?row(source)[category]:source
  if(!Array.isArray(entries))return []
  return choices(entries.filter(item=>{
    const owner=row(item).category
    const id=row(item).categoryId ?? row(owner).id ?? row(owner).code ?? owner
    return id==null ? grouped : String(id)===category
  }))
}
export const ticketRows=(v:unknown)=>list(v,'tickets').map(item=>{
  const r=row(item),ref=text(r.ref)
  if(!ref)throw new Error('The centre returned a ticket without a reference.')
  return {...r,ref}
})
export const checklistDays=(v:unknown)=>list(v,'days').map(item=>{
  const r=row(item)
  if(!text(r.date,r.day))throw new Error('The centre returned an incomplete checklist day.')
  return r
})

const statusLabels:Record<string,string>={
  RECEIVED:'Received',WITH_TEAM:'With the team',WAITING_FOR_YOU:'Waiting for you',WAITING_FOR_MEMBER:'Waiting for you',
  WAITING_ON_MEMBER:'Waiting for you',WAITING_MEMBER:'Waiting for you',WAITING_SUPPLIER:'Waiting on a supplier',
  WAITING_ON_SUPPLIER:'Waiting on a supplier',RESOLVED:'Resolved',CLOSED:'Closed',
}
export function ticketStatus(ticket:Row){
  const supplied=text(ticket.statusText).trim()
  if(supplied)return supplied
  const key=text(ticket.statusKey).trim().toUpperCase()
  const label=text(ticket.statusLabel)
  const knownText=Object.values(statusLabels).some(status=>status.toLowerCase()===label.toLowerCase())
  if(statusLabels[key] && (!label || knownText || statusLabels[label.toUpperCase()]))return statusLabels[key]
  const value=text(label,ticket.status,key)
  return statusLabels[value.toUpperCase()] || value.replace(/_/g,' ')
}
export function ticketDate(raw:unknown){
  const date=new Date(memberTimestamp(text(raw)))
  return Number.isFinite(date.getTime())?date.toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'}):''
}
function workDate(value:unknown){
  const raw=text(value)
  if(!raw)return ''
  const date=new Date(raw)
  return Number.isFinite(date.getTime())?date.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}):''
}
type WorkItem = { title: string; detail?: string; date?: string; done?: boolean }
export function teamWork(ticket:Row){
  const departments: WorkItem[] = []
  const requests: WorkItem[] = []
  const vendors: WorkItem[] = []
  if(Array.isArray(ticket.helpingDepartments)) for(const item of ticket.helpingDepartments){
    const name=text(item)
    if(name) departments.push({title:name})
  }
  if(Array.isArray(ticket.departmentRequests)) for(const item of ticket.departmentRequests){
    const {department,title,dueAt,done}=row(item)
    const name=text(title,department)
    if(name) requests.push({title:name,detail:text(title)?text(department):'',date:workDate(dueAt),done:typeof done==='boolean'?done:undefined})
  }
  if(Array.isArray(ticket.vendors)) for(const item of ticket.vendors){
    const {name,workDone,at}=row(item)
    if(text(name,workDone)) vendors.push({title:text(name,workDone),detail:text(name)?text(workDone):'',date:workDate(at)})
  }
  return [
    {label:'Helping departments',items:departments,dateLabel:''},
    {label:'Department requests',items:requests,dateLabel:'Due'},
    {label:'Vendor work',items:vendors,dateLabel:'Updated'},
  ].filter(group=>group.items.length)
}

export function withTeam(ticket:Row) {
  return [ticket.statusKey,ticket.statusText,ticket.statusLabel,ticket.status].some(value=>
    /^with[ _-]+(?:the[ _-]+)?team$/i.test(text(value).trim()))
}

export function workBadge(ticket:Row) {
  const lifecycle=ticketStatus(ticket)
  if (!withTeam(ticket) || /closed|resolved|cancel|waiting|received/i.test(lifecycle)) return lifecycle
  const explicit=text(ticket.tcsStatusLabel,ticket.tcsStatus,ticket.workStatus,ticket.status).trim()
  if (explicit && !/^with[ _-]+(?:the[ _-]+)?team$/i.test(explicit)) {
    const words=explicit.replace(/_/g,' ')
    return words===words.toUpperCase()?words[0]+words.slice(1).toLowerCase():words
  }
  const tasks=Array.isArray(ticket.departmentRequests)?ticket.departmentRequests.map(row):[]
  if (tasks.some(task=>task.done===false)) return 'In progress'
  if (tasks.length && tasks.every(task=>task.done===true)) return 'Team work complete'
  return 'Assigned'
}

export function handlingTeam(ticket:Row) {
  const departments=Array.isArray(ticket.helpingDepartments)?ticket.helpingDepartments.map(value=>text(value,row(value).name)):[]
  const tasks=Array.isArray(ticket.departmentRequests)?ticket.departmentRequests.map(row):[]
  return [...new Set([...departments,...tasks.filter(task=>task.done!==true).map(task=>text(task.department))].filter(Boolean))].join(', ') || 'Centre team'
}
