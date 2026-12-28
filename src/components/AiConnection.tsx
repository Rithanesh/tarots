import { useEffect, useState } from 'react'
import { CLOUD_PROVIDERS, getCloudPreset, type CloudProviderId } from '@shared/cloudProviders'
import type { AiConnectionConfig, CloudProfileConfig, OllamaDetection } from '@shared/ipc'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { Field } from './ui'

const gb = (n: number) => (n ? `${(n / 1024 ** 3).toFixed(1)} GB` : '')

/** Model connections: auto-detects Ollama or LM Studio / Bionic, supports local .gguf files, and optional cloud API keys. */
export function AiConnection() {
  const flash = useApp((s) => s.flash)
  const [cfg, setCfg] = useState<AiConnectionConfig | null>(null)
  const [det, setDet] = useState<OllamaDetection | null>(null)
  const [oaiDet, setOaiDet] = useState<OllamaDetection | null>(null)
  const [url, setUrl] = useState('')
  const [manual, setManual] = useState('')
  const [oaiUrl, setOaiUrl] = useState('')
  const [oaiManual, setOaiManual] = useState('')
  const [oaiKey, setOaiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState<'ollama' | 'openai' | 'cloud' | null>(null)
  const [active, setActive] = useState('')

  // Cloud API key form state
  const [editCloudId, setEditCloudId] = useState<string | null>(null)
  const [cloudProvider, setCloudProvider] = useState<CloudProviderId>('openai')
  const [cloudLabel, setCloudLabel] = useState('')
  const [cloudUrl, setCloudUrl] = useState(getCloudPreset('openai').defaultUrl)
  const [cloudModel, setCloudModel] = useState(getCloudPreset('openai').defaultModel)
  const [cloudKey, setCloudKey] = useState('')
  const [cloudModels, setCloudModels] = useState<{ name: string; sizeBytes: number }[]>([])
  const [cloudTestNote, setCloudTestNote] = useState<string | null>(null)
  const [cloudFormOpen, setCloudFormOpen] = useState(false)

  const formatResult = (label: string, res: OllamaDetection, targetUrl: string) => {
    if (res.reachable) {
      const n = res.models.length
      return `${label} detected (${n} model${n === 1 ? '' : 's'})`
    }
    return res.error || `${label} not found at ${targetUrl}`
  }

  const refreshActive = () =>
    api.ai.status().then((s) => setActive(s.ready ? s.label : s.note ?? 'none')).catch(() => undefined)

  const detectAll = async () => {
    const [o, a] = await Promise.all([
      api.ai.connDetect({ kind: 'ollama' }),
      api.ai.connDetect({ kind: 'openai' })
    ])
    setDet(o)
    setOaiDet(a)
    void refreshActive()
  }

  const load = async () => {
    try {
      const c = await api.ai.connGet()
      setCfg(c)
      setUrl(c.ollamaUrl)
      setManual(c.ollamaModel ?? '')
      setOaiUrl(c.openaiUrl)
      setOaiManual(c.openaiModel ?? '')
      setOaiKey(c.openaiApiKey ?? '')
      await detectAll()
    } catch (e) {
      flash(errMsg(e))
    }
  }

  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: Partial<AiConnectionConfig>, msg?: string) => {
    setBusy(true)
    try {
      const next = await api.ai.connSet(patch)
      setCfg(next)
      setUrl(next.ollamaUrl)
      setManual(next.ollamaModel ?? '')
      setOaiUrl(next.openaiUrl)
      setOaiManual(next.openaiModel ?? '')
      setOaiKey(next.openaiApiKey ?? '')
      await detectAll()
      if (msg) flash(msg)
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const resetCloudForm = (provider: CloudProviderId = 'openai') => {
    const preset = getCloudPreset(provider)
    setEditCloudId(null)
    setCloudProvider(provider)
    setCloudLabel('')
    setCloudUrl(preset.defaultUrl)
    setCloudModel(preset.defaultModel)
    setCloudKey('')
    setCloudModels([])
    setCloudTestNote(null)
  }

  const pickCloudProvider = (provider: CloudProviderId) => {
    const preset = getCloudPreset(provider)
    setCloudProvider(provider)
    if (!editCloudId) {
      setCloudUrl(preset.defaultUrl)
      setCloudModel(preset.defaultModel)
    }
    setCloudModels([])
    setCloudTestNote(null)
  }

  const startEditCloud = (p: CloudProfileConfig) => {
    setEditCloudId(p.id)
    setCloudProvider(p.provider)
    setCloudLabel(p.label)
    setCloudUrl(p.baseUrl)
    setCloudModel(p.model ?? '')
    setCloudKey('')
    setCloudModels([])
    setCloudTestNote(null)
    setCloudFormOpen(true)
  }

  const testCloudDraft = async () => {
    setBusy(true)
    setScanning('cloud')
    setCloudTestNote(null)
    try {
      const res = await api.ai.cloudTest({
        id: editCloudId ?? undefined,
        provider: cloudProvider,
        baseUrl: cloudUrl,
        apiKey: cloudKey.trim() || null
      })
      if (res.reachable) {
        setCloudModels(res.models)
        if (!cloudModel.trim() && res.suggested?.name) setCloudModel(res.suggested.name)
        const msg = `Connected (${res.models.length} model${res.models.length === 1 ? '' : 's'} available)`
        setCloudTestNote(msg)
        flash(msg)
      } else {
        const msg = res.error || 'Could not reach provider.'
        setCloudTestNote(msg)
        flash(msg)
      }
    } catch (e) {
      const msg = errMsg(e)
      setCloudTestNote(msg)
      flash(msg)
    } finally {
      setBusy(false)
      setScanning(null)
    }
  }

  const testSavedCloud = async (p: CloudProfileConfig) => {
    setBusy(true)
    setScanning('cloud')
    try {
      const res = await api.ai.cloudTest({ id: p.id, provider: p.provider, baseUrl: p.baseUrl })
      if (res.reachable) {
        flash(`${p.label}: connected (${res.models.length} model${res.models.length === 1 ? '' : 's'})`)
      } else {
        flash(`${p.label}: ${res.error || 'connection failed'}`)
      }
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
      setScanning(null)
    }
  }

  const saveCloud = async () => {
    setBusy(true)
    try {
      const preset = getCloudPreset(cloudProvider)
      const next = await api.ai.cloudSave({
        id: editCloudId ?? undefined,
        label: cloudLabel.trim() || preset.label,
        provider: cloudProvider,
        baseUrl: cloudUrl.trim() || preset.defaultUrl,
        model: cloudModel.trim() || null,
        apiKey: cloudKey.trim() || null,
        makeActive: !editCloudId || cfg?.activeCloudId === editCloudId
      })
      setCfg(next)
      resetCloudForm(cloudProvider)
      setCloudFormOpen(false)
      void refreshActive()
      flash('Cloud API key saved')
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const deleteCloud = async (p: CloudProfileConfig) => {
    setBusy(true)
    try {
      const next = await api.ai.cloudDelete({ id: p.id })
      setCfg(next)
      if (editCloudId === p.id) {
        resetCloudForm()
        setCloudFormOpen(false)
      }
      void refreshActive()
      flash(`Removed ${p.label}`)
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const scanOllama = async () => {
    setBusy(true)
    setScanning('ollama')
    try {
      const res = await api.ai.connDetect({ kind: 'ollama' })
      setDet(res)
      void refreshActive()
      flash(formatResult('Ollama', res, cfg?.ollamaUrl ?? url))
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
      setScanning(null)
    }
  }

  const scanOpenAi = async () => {
    setBusy(true)
    setScanning('openai')
    try {
      const res = await api.ai.connDetect({ kind: 'openai' })
      setOaiDet(res)
      void refreshActive()
      flash(formatResult('LM Studio / Bionic', res, cfg?.openaiUrl ?? oaiUrl))
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
      setScanning(null)
    }
  }

  const testOllama = async () => {
    setBusy(true)
    setScanning('ollama')
    try {
      const res = await api.ai.connDetect({ kind: 'ollama', url, allowRemote: cfg?.allowRemote })
      setDet(res)
      flash(formatResult('Ollama', res, url))
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
      setScanning(null)
    }
  }

  const testOpenAi = async () => {
    setBusy(true)
    setScanning('openai')
    try {
      const res = await api.ai.connDetect({ kind: 'openai', url: oaiUrl, apiKey: oaiKey.trim() || null, allowRemote: cfg?.allowRemote })
      setOaiDet(res)
      flash(formatResult('LM Studio / Bionic', res, oaiUrl))
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
      setScanning(null)
    }
  }

  if (!cfg) return null

  return (
    <div className="mb-4 space-y-3">
      <div>
        <h3 className="font-semibold mb-1">Model connection</h3>
        <p className="muted text-sm mb-3">In use now: <strong>{active || 'none'}</strong></p>
        <div role="radiogroup" aria-label="Model source" className="grid gap-2.5 mb-3">
          {([
            ['auto', 'Automatic', 'Use Ollama if running, otherwise LM Studio / Bionic, otherwise the local .gguf file, and optionally your active cloud API key as fallback.'],
            ['ollama', 'Ollama only', 'Always use an Ollama server.'],
            ['openai', 'LM Studio / Bionic (OpenAI-compatible)', 'Always use a local OpenAI-compatible /v1 server (LM Studio, Bionic, llama-server, LocalAI, Jan).'],
            ['gguf', 'Local model file only', 'Use the .gguf file chosen below. External servers are ignored.'],
            ['cloud', 'Cloud API key only', 'Always use your active saved cloud API key. Readings are sent to that provider.']
          ] as const).map(([v, l, h]) => (
            <label key={v} className="flex gap-2.5 items-start cursor-pointer">
              <input type="radio" name="provider" className="mt-0.5" checked={cfg.provider === v} onChange={() => save({ provider: v })} />
              <span className="leading-snug">
                <span className="font-medium">{l}</span>
                <span className="muted text-xs block mt-0.5">{h}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Ollama server panel */}
      <div className="panel !p-3.5">
        <div className="flex items-center gap-2 flex-wrap mb-2">
          <strong>Ollama</strong>
          {det?.reachable ? <span className="chip chip-on">Detected{det.version ? ` v${det.version}` : ''}</span> : <span className="chip">Not found</span>}
          <button
            className="btn !py-1 !px-3 text-sm"
            disabled={busy}
            onClick={scanOllama}
          >
            {scanning === 'ollama' ? 'Scanning…' : 'Scan again'}
          </button>
        </div>
        {!det?.reachable && (
          <p className="text-sm mb-2 muted">
            {det?.error ?? 'Ollama is not running at this address.'} If you use Ollama, start it, or connect manually below. Get it at ollama.com.
          </p>
        )}
        {det?.reachable && (
          det.models.length === 0 ? (
            <p className="text-sm mb-2">Ollama is running but has no models yet. In a terminal, run <code>ollama pull llama3.2:3b</code>.</p>
          ) : (
            <>
              {det.suggested && (
                <p className="text-sm mb-2">
                  Suggested for this computer: <strong>{det.suggested.name}</strong> <span className="muted">({det.suggested.reason})</span>
                </p>
              )}
              <div className="flex gap-2 flex-wrap items-end">
                <Field label="Model">
                  <select className="input" value={cfg.ollamaModel ?? ''} onChange={(e) => save({ ollamaModel: e.target.value || null })}>
                    <option value="">Pick automatically{det.suggested ? ` (${det.suggested.name})` : ''}</option>
                    {det.models.map((m) => <option key={m.name} value={m.name}>{m.name} {gb(m.sizeBytes)}</option>)}
                  </select>
                </Field>
                {det.suggested && (
                  <button
                    className="btn mb-3"
                    disabled={busy}
                    onClick={() => save({ ollamaModel: det.suggested!.name, provider: cfg.provider === 'gguf' || cfg.provider === 'openai' ? 'auto' : cfg.provider }, `Using ${det.suggested!.name}`)}
                  >
                    Use suggested
                  </button>
                )}
              </div>
            </>
          )
        )}
        <details className="mt-1" open={!det?.reachable && cfg.provider === 'ollama'}>
          <summary className="cursor-pointer">Connect manually</summary>
          <div className="mt-2">
            <Field label="Ollama address" hint="Default is http://127.0.0.1:11434 (this computer).">
              <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
            </Field>
            <label className="flex gap-2.5 items-start mb-3 text-sm cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={cfg.allowRemote} onChange={(e) => save({ allowRemote: e.target.checked })} />
              <span className="leading-snug muted">Allow a server on my network. Your questions and readings would be sent to that machine. Leave off to keep everything on this computer.</span>
            </label>
            <Field label="Model name (optional)" hint="Exactly as Ollama lists it, for example llama3.2:3b.">
              <input className="input" value={manual} onChange={(e) => setManual(e.target.value)} spellCheck={false} />
            </Field>
            <div className="flex gap-2">
              <button className="btn" disabled={busy} onClick={testOllama}>Test connection</button>
              <button
                className="btn btn-primary"
                disabled={busy || !url}
                onClick={() => save({ ollamaUrl: url, ollamaModel: manual.trim() || null, provider: cfg.provider === 'gguf' ? 'ollama' : cfg.provider }, 'Ollama connection saved')}
              >
                Save
              </button>
            </div>
          </div>
        </details>
      </div>

      {/* LM Studio / Bionic / OpenAI-compatible server panel */}
      <div className="panel !p-3.5">
        <div className="flex items-center gap-2 flex-wrap mb-2">
          <strong>LM Studio / Bionic (OpenAI-compatible)</strong>
          {oaiDet?.reachable ? <span className="chip chip-on">Detected</span> : <span className="chip">Not found</span>}
          <button
            className="btn !py-1 !px-3 text-sm"
            disabled={busy}
            onClick={scanOpenAi}
          >
            {scanning === 'openai' ? 'Scanning…' : 'Scan again'}
          </button>
        </div>
        {!oaiDet?.reachable && (
          <p className="text-sm mb-2 muted">
            {oaiDet?.error ?? 'No OpenAI-compatible server detected at this address.'} Start LM Studio / Bionic with its local server enabled, then click Scan again.
          </p>
        )}
        {oaiDet?.reachable && (
          oaiDet.models.length === 0 ? (
            cfg.openaiModel ? (
              <p className="text-sm mb-2">
                Server is reachable. Using configured model: <strong>{cfg.openaiModel}</strong> <span className="muted">(will load on demand if Just-in-time loading is enabled).</span>
              </p>
            ) : (
              <p className="text-sm mb-2">Server is reachable, but no model is loaded yet. Load a chat model in Bionic Studio / LM Studio (or enter its ID below) and click Scan again.</p>
            )
          ) : (
            <>
              {oaiDet.suggested && (
                <p className="text-sm mb-2">
                  Suggested: <strong>{oaiDet.suggested.name}</strong> <span className="muted">({oaiDet.suggested.reason})</span>
                </p>
              )}
              <div className="flex gap-2 flex-wrap items-end">
                <Field label="Model">
                  <select className="input" value={cfg.openaiModel ?? ''} onChange={(e) => save({ openaiModel: e.target.value || null })}>
                    <option value="">Pick automatically{oaiDet.suggested ? ` (${oaiDet.suggested.name})` : ''}</option>
                    {oaiDet.models.map((m) => <option key={m.name} value={m.name}>{m.name} {gb(m.sizeBytes)}</option>)}
                  </select>
                </Field>
                {oaiDet.suggested && (
                  <button
                    className="btn mb-3"
                    disabled={busy}
                    onClick={() => save({ openaiModel: oaiDet.suggested!.name, provider: 'openai' }, `Using ${oaiDet.suggested!.name}`)}
                  >
                    Use suggested
                  </button>
                )}
              </div>
            </>
          )
        )}
        <details className="mt-1" open={!oaiDet?.reachable && cfg.provider === 'openai'}>
          <summary className="cursor-pointer">Connect manually</summary>
          <div className="mt-2">
            <Field label="Server base URL" hint="Default for LM Studio / Bionic is http://127.0.0.1:1234/v1. Other common ports: llama-server 8080, Jan 1337.">
              <input className="input" value={oaiUrl} onChange={(e) => setOaiUrl(e.target.value)} placeholder="http://127.0.0.1:1234/v1" spellCheck={false} />
            </Field>
            <label className="flex gap-2.5 items-start mb-3 text-sm cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={cfg.allowRemote} onChange={(e) => save({ allowRemote: e.target.checked })} />
              <span className="leading-snug muted">Allow a server on my network. Your questions and readings would be sent to that machine. Leave off to keep everything on this computer.</span>
            </label>
            <Field label="Model name (optional)" hint="Leave blank to auto-pick the loaded chat model, or enter the exact model ID shown by the server.">
              <input className="input" value={oaiManual} onChange={(e) => setOaiManual(e.target.value)} placeholder="e.g. llama-3.2-3b-instruct" spellCheck={false} />
            </Field>
            <Field label="API key (optional)" hint={cfg.hasOpenAiApiKey ? 'A key is saved locally (hidden for security). Leave blank to keep it.' : 'Only needed if your server requires a bearer token.'}>
              <div className="flex gap-2 items-center">
                <input
                  className="input"
                  type="password"
                  value={oaiKey}
                  onChange={(e) => setOaiKey(e.target.value)}
                  placeholder={cfg.hasOpenAiApiKey ? '•••••••• (saved)' : 'Leave blank for local servers'}
                  spellCheck={false}
                />
                {cfg.hasOpenAiApiKey && (
                  <button
                    type="button"
                    className="btn !py-1.5 text-xs shrink-0"
                    disabled={busy}
                    onClick={() => void save({ openaiApiKey: null }, 'API key cleared')}
                  >
                    Clear key
                  </button>
                )}
              </div>
            </Field>
            <div className="flex gap-2">
              <button className="btn" disabled={busy} onClick={testOpenAi}>Test connection</button>
              <button
                className="btn btn-primary"
                disabled={busy || !oaiUrl}
                onClick={() => {
                  const patch: Partial<AiConnectionConfig> = {
                    openaiUrl: oaiUrl,
                    openaiModel: oaiManual.trim() || null,
                    provider: cfg.provider === 'gguf' ? 'openai' : cfg.provider
                  }
                  if (oaiKey.trim()) patch.openaiApiKey = oaiKey.trim()
                  void save(patch, 'Server connection saved')
                }}
              >
                Save
              </button>
            </div>
          </div>
        </details>

        <details className="mt-2">
          <summary className="cursor-pointer">Detailed setup instructions</summary>
          <div className="mt-2 space-y-3 text-sm muted leading-relaxed">
            <div>
              <strong className="text-[var(--text)]">Option 1 — Bionic Studio (exact steps):</strong>
              <ol className="list-decimal pl-5 mt-1 space-y-1">
                <li>Open Bionic Studio Settings, then in the left sidebar under <strong>Local Models</strong> click <strong>Local Model API</strong>.</li>
                <li>Turn on the <strong>Local API server</strong> toggle (if it says <em>Stopped</em>, nothing can connect yet).</li>
                <li>Copy the <strong>Base URL</strong> that appears (it ends in <code>/v1</code>, e.g. <code>http://127.0.0.1:1234/v1</code>). Use <strong>Edit port</strong> only if you want a custom port.</li>
                <li>Under <strong>Behavior</strong>, keep <strong>Just-in-time model loading</strong> turned <strong>ON</strong> so Tarot Desktop can trigger model loading automatically — or load a chat model from <strong>Library</strong> / <strong>Loaded Instances</strong> (3B–4B for fast readings, 7B–8B for richer nuance).</li>
                <li>Leave <strong>CORS</strong> <strong>OFF</strong> (Tarot Desktop connects from its main process, not a browser).</li>
                <li><em>Privacy tip:</em> under <strong>Logs</strong>, turn on <strong>Redact request content in logs</strong> if you don’t want your readings saved in server logs.</li>
                <li>Back here: click <strong>Scan again</strong>. If Bionic uses a different port, paste the Base URL under <strong>Connect manually → Server base URL</strong>, click <strong>Test connection</strong>, then <strong>Save</strong>.</li>
              </ol>
            </div>
            <div>
              <strong className="text-[var(--text)]">Option 2 — LM Studio:</strong>
              <ol className="list-decimal pl-5 mt-1 space-y-1">
                <li>Load an instruct chat model (3B–4B fast, 7B–8B deeper).</li>
                <li>Open the <strong>Developer</strong> / <strong>Local Server</strong> tab and start the server on <code>http://127.0.0.1:1234</code>.</li>
                <li>Click <strong>Scan again</strong> above and select your model.</li>
              </ol>
            </div>
            <div>
              <strong className="text-[var(--text)]">Option 3 — Ollama (command line):</strong>
              <ol className="list-decimal pl-5 mt-1 space-y-1">
                <li>Install Ollama from <code>ollama.com</code> and open it once so it runs in the background.</li>
                <li>In Terminal, pull a model: <code>ollama pull llama3.2:3b</code> (light/fast) or <code>ollama pull qwen2.5:7b</code> (deeper).</li>
                <li>Click <strong>Scan again</strong> under the Ollama box above.</li>
              </ol>
            </div>
            <div>
              <strong className="text-[var(--text)]">Option 4 — Other OpenAI-compatible servers (llama.cpp, LocalAI, Jan, vLLM):</strong>
              <p className="mt-1">Start your server with an OpenAI-compatible <code>/v1</code> API, paste its base URL into <strong>Server base URL</strong> (for example <code>http://127.0.0.1:8080/v1</code> for <code>llama-server</code>), add an API key only if required, then click <strong>Test connection</strong> and <strong>Save</strong>.</p>
            </div>
          </div>
        </details>
      </div>

      {/* Cloud API keys panel */}
      <div className="panel !p-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
          <div className="flex items-center gap-2 flex-wrap">
            <strong>Cloud API keys</strong>
            <span className={`chip ${cfg.cloudProfiles.length > 0 ? 'chip-on' : ''}`}>
              {cfg.cloudProfiles.length} saved
            </span>
          </div>
          <button
            type="button"
            className="btn !py-1 !px-3 text-sm"
            disabled={busy}
            onClick={() => {
              resetCloudForm('openai')
              setCloudFormOpen((v) => (editCloudId ? true : !v))
            }}
          >
            {cloudFormOpen && !editCloudId ? 'Close form' : '＋ Add API key'}
          </button>
        </div>

        <p className="text-sm mb-2.5 muted">
          Use OpenAI, Anthropic (Claude), Google Gemini, OpenRouter, DeepSeek, Groq, or any custom OpenAI-compatible gateway when local models are unavailable.
          Keys are stored only on this computer and hidden after saving. Readings are sent to a cloud provider only when selected or used as fallback.
        </p>

        <label className="flex gap-2.5 items-start mb-3 text-sm cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={cfg.cloudFallback}
            onChange={(e) => void save({ cloudFallback: e.target.checked }, e.target.checked ? 'Cloud fallback enabled' : 'Cloud fallback disabled')}
          />
          <span className="leading-snug muted">
            Fall back to the active cloud API key in <strong>Automatic</strong> mode when Ollama, LM Studio / Bionic, and local .gguf models are unavailable.
          </span>
        </label>

        {cfg.cloudProfiles.length > 0 && (
          <ul className="space-y-2 mb-3">
            {cfg.cloudProfiles.map((p) => {
              const preset = getCloudPreset(p.provider)
              const isActive = cfg.activeCloudId === p.id
              return (
                <li key={p.id} className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/50 p-3 flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">{p.label}</span>
                      <span className="chip">{preset.label}</span>
                      {isActive && <span className="chip chip-on">Active</span>}
                    </div>
                    <div className="text-xs muted mt-1 break-all">
                      {p.baseUrl} · Model: <strong className="text-[var(--text)]">{p.model || preset.defaultModel || '(not set)'}</strong>
                    </div>
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {!isActive && (
                      <button
                        type="button"
                        className="btn !py-1 !px-3 text-xs"
                        disabled={busy}
                        onClick={() => void save({ activeCloudId: p.id }, `Active cloud key: ${p.label}`)}
                      >
                        Use
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn !py-1 !px-3 text-xs"
                      disabled={busy}
                      onClick={() => void testSavedCloud(p)}
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      className="btn !py-1 !px-3 text-xs"
                      disabled={busy}
                      onClick={() => startEditCloud(p)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger !py-1 !px-3 text-xs"
                      disabled={busy}
                      onClick={() => void deleteCloud(p)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {(cloudFormOpen || cfg.cloudProfiles.length === 0) && (() => {
          const preset = getCloudPreset(cloudProvider)
          return (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/40 p-3 mt-2">
              <div className="font-semibold text-sm mb-2">
                {editCloudId ? 'Edit cloud API key' : 'Add cloud API key'}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Provider type">
                  <select
                    className="input"
                    value={cloudProvider}
                    onChange={(e) => pickCloudProvider(e.target.value as CloudProviderId)}
                  >
                    {CLOUD_PROVIDERS.map((pr) => (
                      <option key={pr.id} value={pr.id}>{pr.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Label" hint="Optional display name for this key.">
                  <input
                    className="input"
                    value={cloudLabel}
                    onChange={(e) => setCloudLabel(e.target.value)}
                    placeholder={`e.g. My ${preset.label}`}
                    maxLength={80}
                  />
                </Field>
              </div>
              <Field label="API base URL" hint={preset.note}>
                <input
                  className="input"
                  value={cloudUrl}
                  onChange={(e) => setCloudUrl(e.target.value)}
                  placeholder={preset.defaultUrl}
                  spellCheck={false}
                />
              </Field>
              <Field
                label="API key"
                hint={editCloudId ? 'A key is already saved (hidden). Leave blank to keep it, or paste a new key to replace it.' : `Starts with ${preset.keyPlaceholder}`}
              >
                <input
                  className="input"
                  type="password"
                  value={cloudKey}
                  onChange={(e) => setCloudKey(e.target.value)}
                  placeholder={editCloudId ? '•••••••• (saved — leave blank to keep)' : preset.keyPlaceholder}
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
              <Field
                label="Model ID"
                hint={cloudModels.length > 0 ? `${cloudModels.length} models discovered — pick below or type any ID.` : preset.placeholderModel}
              >
                <div className="space-y-1.5">
                  {cloudModels.length > 0 && (
                    <select
                      className="input"
                      value={cloudModels.some((m) => m.name === cloudModel) ? cloudModel : ''}
                      onChange={(e) => { if (e.target.value) setCloudModel(e.target.value) }}
                    >
                      <option value="">Choose from {cloudModels.length} detected models…</option>
                      {cloudModels.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
                    </select>
                  )}
                  <input
                    className="input"
                    value={cloudModel}
                    onChange={(e) => setCloudModel(e.target.value)}
                    placeholder={preset.defaultModel || 'Enter model ID'}
                    spellCheck={false}
                  />
                </div>
              </Field>
              {cloudTestNote && <p role="status" className="text-xs muted mb-2">{cloudTestNote}</p>}
              <div className="flex gap-2 flex-wrap">
                <button type="button" className="btn" disabled={busy || (!cloudKey.trim() && !editCloudId)} onClick={() => void testCloudDraft()}>
                  {scanning === 'cloud' ? 'Testing…' : 'Test connection'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !cloudUrl.trim() || (!cloudKey.trim() && !editCloudId)}
                  onClick={() => void saveCloud()}
                >
                  {editCloudId ? 'Update key' : 'Save key'}
                </button>
                {(editCloudId || cfg.cloudProfiles.length > 0) && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => { resetCloudForm(); setCloudFormOpen(false) }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          )
        })()}
      </div>
    </div>
  )
}
