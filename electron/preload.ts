import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, EVENT_NAMES } from '@shared/channels'

type Reply<T> = { ok: true; data: T } | { ok: false; error: string }
type EventName = (typeof EVENT_NAMES)[number]

// Only named functions are exposed. Each maps to one validated channel; nothing generic reaches the renderer.
const api: Record<string, Record<string, (input?: unknown) => Promise<unknown>>> = {}
for (const channel of CHANNELS) {
  const [ns, fn] = channel.split(':')
  ;(api[ns] ??= {})[fn] = async (input?: unknown) => {
    const res = (await ipcRenderer.invoke(channel, input)) as Reply<unknown>
    if (!res.ok) throw new Error(res.error)
    return res.data
  }
}
const on = (event: EventName, cb: (payload: unknown) => void) => {
  if (!(EVENT_NAMES as readonly string[]).includes(event)) throw new Error('Unknown event')
  const h = (_: unknown, p: unknown) => cb(p)
  ipcRenderer.on(event, h)
  return () => ipcRenderer.removeListener(event, h)
}
contextBridge.exposeInMainWorld('tarot', { ...api, on })
