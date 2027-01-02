import { useState } from 'react'
import { CLOUD_PROVIDERS, getCloudPreset, type CloudProviderId } from '@shared/cloudProviders'
import type { AiConnectionConfig, CloudProfileConfig } from '@shared/ipc'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { Field } from './ui'

interface Props {
  cfg: AiConnectionConfig
  busy: boolean
  setBusy: (b: boolean) => void
  onConfig: (next: AiConnectionConfig) => void
  onSavePatch: (patch: Partial<AiConnectionConfig>, msg?: string) => Promise<void>
  onRefreshActive: () => void
}

/** Manages saved BYOK cloud API key profiles (OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Groq, Custom). */
export function CloudConnections({ cfg, busy, setBusy, onConfig, onSavePatch, onRefreshActive }: Props) {
  const flash = useApp((s) => s.flash)
  const [testing, setTesting] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [provider, setProvider] = useState<CloudProviderId>('openai')
  const [label, setLabel] = useState('')
  const [url, setUrl] = useState(getCloudPreset('openai').defaultUrl)
  const [model, setModel] = useState(getCloudPreset('openai').defaultModel)
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState<{ name: string; sizeBytes: number }[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)

  const resetForm = (nextProvider: CloudProviderId = 'openai') => {
    const preset = getCloudPreset(nextProvider)
    setEditId(null)
    setProvider(nextProvider)
    setLabel('')
    setUrl(preset.defaultUrl)
    setModel(preset.defaultModel)
    setApiKey('')
    setModels([])
    setNote(null)
  }

  const pickProvider = (nextProvider: CloudProviderId) => {
    const preset = getCloudPreset(nextProvider)
    setProvider(nextProvider)
    if (!editId) {
      setUrl(preset.defaultUrl)
      setModel(preset.defaultModel)
    }
    setModels([])
    setNote(null)
  }

  const startEdit = (p: CloudProfileConfig) => {
    setEditId(p.id)
    setProvider(p.provider)
    setLabel(p.label)
    setUrl(p.baseUrl)
    setModel(p.model ?? '')
    setApiKey('')
    setModels([])
    setNote(null)
    setFormOpen(true)
  }

  const testDraft = async () => {
    setBusy(true)
    setTesting(true)
    setNote(null)
    try {
      const res = await api.ai.cloudTest({ id: editId ?? undefined, provider, baseUrl: url, apiKey: apiKey.trim() || null })
      if (res.reachable) {
        setModels(res.models)
        if (!model.trim() && res.suggested?.name) setModel(res.suggested.name)
        const msg = `Connected (${res.models.length} model${res.models.length === 1 ? '' : 's'} available)`
        setNote(msg)
        flash(msg)
      } else {
        const msg = res.error || 'Could not reach provider.'
        setNote(msg)
        flash(msg)
      }
    } catch (e) {
      const msg = errMsg(e)
      setNote(msg)
      flash(msg)
    } finally {
      setBusy(false)
      setTesting(false)
    }
  }

  const testSaved = async (p: CloudProfileConfig) => {
    setBusy(true)
    setTesting(true)
    try {
      const res = await api.ai.cloudTest({ id: p.id, provider: p.provider, baseUrl: p.baseUrl })
      flash(res.reachable ? `${p.label}: connected (${res.models.length} model${res.models.length === 1 ? '' : 's'})` : `${p.label}: ${res.error || 'connection failed'}`)
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
      setTesting(false)
    }
  }

  const saveKey = async () => {
    setBusy(true)
    try {
      const preset = getCloudPreset(provider)
      const next = await api.ai.cloudSave({
        id: editId ?? undefined,
        label: label.trim() || preset.label,
        provider,
        baseUrl: url.trim() || preset.defaultUrl,
        model: model.trim() || null,
        apiKey: apiKey.trim() || null,
        makeActive: !editId || cfg.activeCloudId === editId
      })
      onConfig(next)
      resetForm(provider)
      setFormOpen(false)
      onRefreshActive()
      flash('Cloud API key saved (encrypted with OS keychain when available)')
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const deleteKey = async (p: CloudProfileConfig) => {
    setBusy(true)
    try {
      const next = await api.ai.cloudDelete({ id: p.id })
      onConfig(next)
      if (editId === p.id) {
        resetForm()
        setFormOpen(false)
      }
      onRefreshActive()
      flash(`Removed ${p.label}`)
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const preset = getCloudPreset(provider)

  return (
    <div className="panel !p-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="flex items-center gap-2 flex-wrap">
          <strong>Cloud API keys</strong>
          <span className={`chip ${cfg.cloudProfiles.length > 0 ? 'chip-on' : ''}`}>{cfg.cloudProfiles.length} saved</span>
        </div>
        <button
          type="button"
          className="btn !py-1 !px-3 text-sm"
          disabled={busy}
          onClick={() => {
            resetForm('openai')
            setFormOpen((v) => (editId ? true : !v))
          }}
        >
          {formOpen && !editId ? 'Close form' : '＋ Add API key'}
        </button>
      </div>

      <p className="text-sm mb-2.5 muted">
        Use OpenAI, Anthropic (Claude), Google Gemini, OpenRouter, DeepSeek, Groq, or any custom OpenAI-compatible gateway when local models are unavailable.
        Keys stay on this computer (encrypted with your OS keychain when available) and hidden after saving. Readings are sent to a cloud provider only when selected or used as fallback.
      </p>

      <label className="flex gap-2.5 items-start mb-3 text-sm cursor-pointer">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={cfg.cloudFallback}
          onChange={(e) => void onSavePatch({ cloudFallback: e.target.checked }, e.target.checked ? 'Cloud fallback enabled' : 'Cloud fallback disabled')}
        />
        <span className="leading-snug muted">
          Fall back to the active cloud API key in <strong>Automatic</strong> mode when Ollama, LM Studio / Bionic, and local .gguf models are unavailable.
        </span>
      </label>

      {cfg.cloudProfiles.length > 0 && (
        <ul className="space-y-2 mb-3">
          {cfg.cloudProfiles.map((p) => {
            const pPreset = getCloudPreset(p.provider)
            const isActive = cfg.activeCloudId === p.id
            return (
              <li key={p.id} className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/50 p-3 flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{p.label}</span>
                    <span className="chip">{pPreset.label}</span>
                    {isActive && <span className="chip chip-on">Active</span>}
                  </div>
                  <div className="text-xs muted mt-1 break-all">
                    {p.baseUrl} · Model: <strong className="text-[var(--text)]">{p.model || pPreset.defaultModel || '(not set)'}</strong>
                  </div>
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {!isActive && (
                    <button type="button" className="btn !py-1 !px-3 text-xs" disabled={busy} onClick={() => void onSavePatch({ activeCloudId: p.id }, `Active cloud key: ${p.label}`)}>
                      Use
                    </button>
                  )}
                  <button type="button" className="btn !py-1 !px-3 text-xs" disabled={busy} onClick={() => void testSaved(p)}>Test</button>
                  <button type="button" className="btn !py-1 !px-3 text-xs" disabled={busy} onClick={() => startEdit(p)}>Edit</button>
                  <button type="button" className="btn btn-danger !py-1 !px-3 text-xs" disabled={busy} onClick={() => void deleteKey(p)}>Remove</button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {(formOpen || cfg.cloudProfiles.length === 0) && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/40 p-3 mt-2">
          <div className="font-semibold text-sm mb-2">{editId ? 'Edit cloud API key' : 'Add cloud API key'}</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Provider type">
              <select className="input" value={provider} onChange={(e) => pickProvider(e.target.value as CloudProviderId)}>
                {CLOUD_PROVIDERS.map((pr) => <option key={pr.id} value={pr.id}>{pr.label}</option>)}
              </select>
            </Field>
            <Field label="Label" hint="Optional display name for this key.">
              <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={`e.g. My ${preset.label}`} maxLength={80} />
            </Field>
          </div>
          <Field label="API base URL" hint={preset.note}>
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={preset.defaultUrl} spellCheck={false} />
          </Field>
          <Field
            label="API key"
            hint={editId ? 'A key is already saved (hidden). Leave blank to keep it, or paste a new key to replace it.' : `Starts with ${preset.keyPlaceholder}`}
          >
            <input
              className="input"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={editId ? '•••••••• (saved — leave blank to keep)' : preset.keyPlaceholder}
              spellCheck={false}
              autoComplete="off"
            />
          </Field>
          <Field
            label="Model ID"
            hint={models.length > 0 ? `${models.length} models discovered — pick below or type any ID.` : preset.placeholderModel}
          >
            <div className="space-y-1.5">
              {models.length > 0 && (
                <select className="input" value={models.some((m) => m.name === model) ? model : ''} onChange={(e) => { if (e.target.value) setModel(e.target.value) }}>
                  <option value="">Choose from {models.length} detected models…</option>
                  {models.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
                </select>
              )}
              <input className="input" value={model} onChange={(e) => setModel(e.target.value)} placeholder={preset.defaultModel || 'Enter model ID'} spellCheck={false} />
            </div>
          </Field>
          {note && <p role="status" className="text-xs muted mb-2">{note}</p>}
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn" disabled={busy || (!apiKey.trim() && !editId)} onClick={() => void testDraft()}>
              {testing ? 'Testing…' : 'Test connection'}
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !url.trim() || (!apiKey.trim() && !editId)} onClick={() => void saveKey()}>
              {editId ? 'Update key' : 'Save key'}
            </button>
            {(editId || cfg.cloudProfiles.length > 0) && (
              <button type="button" className="btn" disabled={busy} onClick={() => { resetForm(); setFormOpen(false) }}>Cancel</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
