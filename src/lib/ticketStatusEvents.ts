import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { getNotifications, isTicketUpdate, memberTimestamp, ticketNoticeStatus, type MemberNotice, type NotificationId } from './notificationData'

function loadPage(signal: AbortSignal, before?: NotificationId) {
  return getNotifications(50, signal, before)
}

function watchActive(update: () => void) {
  const active = () => { if (AppState.currentState === 'active') update() }
  const timer = setInterval(active, 15000)
  const listener = AppState.addEventListener('change', state => { if (state === 'active') update() })
  return () => { clearInterval(timer); listener.remove() }
}

export type TicketStatusEvent = {id: string; text: string; at: string}

type Page = {notifications: MemberNotice[]; more: boolean}
type Snapshot = {newestId?: string; events: TicketStatusEvent[]}
const empty: Snapshot = {events: []}

function statusEvent(notice: MemberNotice, ticket: string): TicketStatusEvent | undefined {
  if (!isTicketUpdate(notice) || notice.ref?.kind !== 'ticket' || notice.ref.code !== ticket) return
  // Older inbox rows contain the ticket subject in body. Only an explicit comment is a progress note.
  const text = notice.comment?.trim() || ticketNoticeStatus(notice) || notice.title?.trim()
  if (!text || typeof notice.at !== 'string') return
  const date = new Date(memberTimestamp(notice.at.trim()))
  if (!Number.isFinite(date.getTime())) return
  return {id: 'status:' + notice.id, text, at: date.toISOString()}
}

// IMS pages newest first. After the first read, stop at the previous head.
export async function readStatusHistory(
  ticket: string, previous: Snapshot, signal: AbortSignal,
  load: (signal: AbortSignal, before?: NotificationId) => Promise<Page>,
): Promise<Snapshot> {
  const cursors = new Set<string>()
  const incoming: TicketStatusEvent[] = []
  let before: NotificationId | undefined
  let newestId: string | undefined
  let reachedPrevious = false
  for (;;) {
    if (signal.aborted) throw new Error('Request cancelled.')
    const page = await load(signal, before)
    if (before === undefined && page.notifications.length) newestId = String(page.notifications[0].id)
    for (const notice of page.notifications) {
      if (String(notice.id) === previous.newestId) {
        reachedPrevious = true
        break
      }
      const event = statusEvent(notice, ticket)
      if (event) incoming.push(event)
    }
    if (reachedPrevious || !page.more) break
    before = page.notifications[page.notifications.length - 1]?.id
    if (before === undefined || cursors.has(String(before))) throw new Error('Older status updates could not be loaded.')
    cursors.add(String(before))
  }
  if (reachedPrevious && newestId === previous.newestId) return previous
  const all = new Map<string, TicketStatusEvent>()
  if (reachedPrevious) for (const event of previous.events) all.set(event.id, event)
  for (const event of incoming.reverse()) all.set(event.id, event)
  return {newestId, events: [...all.values()].sort((a,b) => a.at.localeCompare(b.at))}
}

export function useTicketStatusEvents(code: string, refreshVersion?: number) {
  const [state,setState] = useState({code: '', events: empty.events, error: ''})
  const refresh = useRef<() => void>(() => {})
  const retry = useCallback(() => refresh.current(), [])
  useEffect(() => {
    if (!code) return
    const controller = new AbortController()
    let snapshot = empty
    let busy = false
    async function update() {
      if (busy || controller.signal.aborted) return
      busy = true
      try {
        snapshot = await readStatusHistory(code, snapshot, controller.signal, loadPage)
        if (!controller.signal.aborted) setState({code, events: snapshot.events, error: ''})
      } catch {
        if (!controller.signal.aborted) setState({code, events: snapshot.events, error: 'Status history could not be refreshed.'})
      } finally {
        busy = false
      }
    }
    refresh.current = update
    void update()
    const unsubscribe = watchActive(update)
    return () => {
      controller.abort()
      unsubscribe()
      refresh.current = () => {}
    }
  }, [code])
  const lastVersion = useRef(refreshVersion)
  useEffect(() => {
    if (refreshVersion !== lastVersion.current) retry()
    lastVersion.current = refreshVersion
  }, [refreshVersion, retry])
  return {events: state.code === code ? state.events : empty.events, error: state.code === code ? state.error : '', retry}
}
