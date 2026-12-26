/**
 * Utility-process worker: owns node-llama-cpp. Messages in: load | unload | generate | cancel. Messages out: ready | token | done | error.
 * Written against node-llama-cpp v3. Cannot be exercised without a GGUF model, so it is covered by scripts/bench-models.ts instead of unit tests.
 */
type Msg =
  | { type: 'load'; reqId: string; modelPath: string; threads: number; contextLength: number; gpu: boolean }
  | { type: 'unload'; reqId: string }
  | { type: 'generate'; reqId: string; prompt: string; system: string; schema?: unknown; temperature: number; maxTokens: number }
  | { type: 'cancel'; reqId: string }

const port = (process as unknown as { parentPort: { on(e: 'message', cb: (m: { data: Msg }) => void): void; postMessage(m: unknown): void } }).parentPort
let llama: any = null, model: any = null, context: any = null
const controllers = new Map<string, AbortController>()
const send = (m: unknown) => port.postMessage(m)

async function load(m: Extract<Msg, { type: 'load' }>) {
  await unload()
  const { getLlama } = await import('node-llama-cpp')
  llama = await getLlama({ gpu: m.gpu ? 'auto' : false }).catch(async () => getLlama({ gpu: false })) // Metal on Apple Silicon, CPU fallback
  model = await llama.loadModel({ modelPath: m.modelPath })
  context = await model.createContext({ contextSize: m.contextLength, threads: m.threads })
}
async function unload() {
  try { await context?.dispose() } catch { /* ignore */ }
  try { await model?.dispose() } catch { /* ignore */ }
  context = null; model = null
}
async function generate(m: Extract<Msg, { type: 'generate' }>) {
  if (!context) throw new Error('model not loaded')
  const { LlamaChatSession } = await import('node-llama-cpp')
  const ac = new AbortController(); controllers.set(m.reqId, ac)
  const session = new LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: m.system })
  try {
    const grammar = m.schema ? await llama.createGrammarForJsonSchema(m.schema) : undefined
    let out = ''
    await session.prompt(m.prompt, { grammar, temperature: m.temperature, maxTokens: m.maxTokens, signal: ac.signal, stopOnAbortSignal: true, onTextChunk: (t: string) => { out += t; send({ type: 'token', reqId: m.reqId, text: t }) } })
    if (ac.signal.aborted) throw new Error('cancelled')
    return out
  } finally { controllers.delete(m.reqId); session.dispose() }
}

port.on('message', async ({ data }) => {
  try {
    if (data.type === 'cancel') { controllers.get(data.reqId)?.abort(); return }
    if (data.type === 'load') { await load(data); send({ type: 'done', reqId: data.reqId, text: '' }) }
    else if (data.type === 'unload') { await unload(); send({ type: 'done', reqId: data.reqId, text: '' }) }
    else if (data.type === 'generate') send({ type: 'done', reqId: data.reqId, text: await generate(data) })
  } catch (e) { send({ type: 'error', reqId: (data as { reqId: string }).reqId, message: e instanceof Error ? e.message : String(e) }) }
})
send({ type: 'ready' })
