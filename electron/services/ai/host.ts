import { utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { GenerateRequest, InferenceTransport } from './transport'

/** Runs inference in an Electron utility process so a model crash or OOM never takes down the app. */
export class UtilityTransport implements InferenceTransport {
  private proc: UtilityProcess | null = null
  private pending = new Map<string, { resolve: (t: string) => void; reject: (e: Error) => void; onToken?: (t: string) => void }>()
  constructor(private workerPath = join(__dirname, 'inference.js')) {}

  private ensure(): UtilityProcess {
    if (this.proc) return this.proc
    const p = utilityProcess.fork(this.workerPath, [], { serviceName: 'tarot-inference' })
    p.on('message', (m: { type: string; reqId?: string; text?: string; message?: string }) => {
      const w = m.reqId ? this.pending.get(m.reqId) : undefined
      if (!w) return
      if (m.type === 'token') w.onToken?.(m.text ?? '')
      else if (m.type === 'done') { this.pending.delete(m.reqId!); w.resolve(m.text ?? '') }
      else if (m.type === 'error') { this.pending.delete(m.reqId!); w.reject(new Error(m.message)) }
    })
    p.on('exit', () => {
      this.proc = null
      for (const [, w] of this.pending) w.reject(new Error('The model process stopped unexpectedly (possibly out of memory).'))
      this.pending.clear()
    })
    this.proc = p
    return p
  }
  private call(msg: Record<string, unknown>, onToken?: (t: string) => void): Promise<string> {
    const reqId = (msg.reqId as string) ?? randomUUID()
    return new Promise((resolve, reject) => { this.pending.set(reqId, { resolve, reject, onToken }); this.ensure().postMessage({ ...msg, reqId }) })
  }
  async load(modelPath: string, o: { threads: number; contextLength: number; gpu: boolean }) { await this.call({ type: 'load', modelPath, ...o }) }
  async unload() { if (this.proc) await this.call({ type: 'unload' }) }
  generate(r: GenerateRequest, onToken: (t: string) => void) { return this.call({ type: 'generate', reqId: r.id, prompt: r.prompt, system: r.system, schema: r.schema, temperature: r.temperature, maxTokens: r.maxTokens }, onToken) }
  cancel(id: string) { this.proc?.postMessage({ type: 'cancel', reqId: id }) }
  dispose() { this.proc?.kill(); this.proc = null }
}
