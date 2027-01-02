import { useCallback, useEffect, useRef, useState } from 'react'
import type { InterpretationContent } from '@shared/schemas'
import type { ChatMessage } from '@shared/ipc'
import type { Depth, JournalEntry, ReadingRecord, Spread, StoredInterpretation } from '@shared/types'
import { AI_LANGUAGES, getLanguageInfo, type AiLanguage } from '@shared/languages'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { depthLabel } from '@/lib/strings'
import { SpreadBoard } from './SpreadBoard'
import { ArcaneLoader, RichInline } from './ui'

const READING_PHRASES = [
  'Consulting the arcana…',
  'Reading the threads between the cards…',
  'Tracing the symbols…',
  'Steeping the spread in quiet insight…',
  'Weaving the cards into a story…',
  'Listening for the deeper message…',
  'Gathering reflections from the deck…'
]

const Section = ({ title, items }: { title: string; items: string[] }) => items.length ? (
  <section className="panel mb-3"><h3 className="h2 mb-2">{title}</h3><ul className="list-disc pl-5 space-y-1">{items.map((t, i) => <li key={i}><RichInline text={t} /></li>)}</ul></section>) : null

export function ReadingResult({ reading: initial, spread, onChange, autoAi = false }: { reading: ReadingRecord; spread: Spread; onChange: (r: ReadingRecord) => void; autoAi?: boolean }) {
  const { settings, flash, go, cardById } = useApp()
  const [reading, setReading] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [aiState, setAiState] = useState<{ running: boolean; tokens: number; mode?: 'read' | 'translate'; targetLang?: AiLanguage; statusNote?: string; note?: string; failedAction?: 'read' | 'translate' }>({ running: false, tokens: 0 })
  const [versions, setVersions] = useState<StoredInterpretation[]>([])
  const [activeInterpId, setActiveInterpId] = useState<number | null>(null)
  const [translateOpen, setTranslateOpen] = useState(false)
  const translateRef = useRef<HTMLDivElement>(null)
  const [modelReady, setModelReady] = useState(false)
  const jobRef = useRef<string | null>(null)
  const autoRanRef = useRef<string | null>(null)
  const loadVersions = useCallback((id: string) => {
    api.readings.interpretations({ id }).then((list) => {
      setVersions(list)
      setActiveInterpId((cur) => (cur && list.some((v) => v.id === cur) ? cur : list[0]?.id ?? null))
    }).catch(() => undefined)
  }, [])
  useEffect(() => {
    setReading(initial)
    if (initial.interpretation?.id) loadVersions(initial.id)
  }, [initial, loadVersions]) // parent may finish interpreting after first render
  useEffect(() => {
    jobRef.current = null
    setTranslateOpen(false)
    setAiState({ running: false, tokens: 0 })
    setActiveInterpId(null)
    loadVersions(initial.id)
  }, [initial.id, loadVersions])
  const update = useCallback((r: ReadingRecord) => { setReading(r); onChange(r); loadVersions(r.id) }, [onChange, loadVersions])
  const interp = (activeInterpId ? versions.find((v) => v.id === activeInterpId) : undefined) ?? reading.interpretation
  const c: InterpretationContent | undefined = interp?.content

  useEffect(() => {
    let alive = true
    api.ai.status().then((s) => { if (alive) setModelReady(s.ready) }).catch(() => undefined)
    return () => { alive = false }
  }, [])
  useEffect(() => {
    const offTok = api.on('ai:token', (p: { jobId: string; readingId?: string }) => {
      if (jobRef.current ? p.jobId === jobRef.current : p.readingId === reading.id) {
        setAiState((s) => ({ ...s, running: true, tokens: s.tokens + 1 }))
      }
    })
    const offStatus = api.on('ai:status', (p: { jobId: string; readingId?: string; message?: string }) => {
      if ((jobRef.current ? p.jobId === jobRef.current : p.readingId === reading.id) && p.message) {
        setAiState((s) => ({ ...s, statusNote: p.message }))
      }
    })
    const offDone = api.on('ai:done', async (p: { jobId: string; readingId: string; source: string; action?: 'translate'; language?: AiLanguage; reason?: string }) => {
      if (jobRef.current ? p.jobId !== jobRef.current : p.readingId !== reading.id) return
      jobRef.current = null
      if (p.action === 'translate') {
        const langName = getLanguageInfo(p.language).nativeLabel
        setAiState({
          running: false,
          tokens: 0,
          targetLang: p.language,
          failedAction: p.source === 'ai' ? undefined : 'translate',
          note: p.source === 'ai' ? undefined : `Translation unavailable (${p.reason ?? 'unknown'}). Kept your current reading.`
        })
        if (p.source === 'ai') flash(`Translated to ${langName}`)
      } else {
        setAiState({
          running: false,
          tokens: 0,
          failedAction: p.source === 'ai' ? undefined : 'read',
          note: p.source === 'ai' ? undefined : `AI reading unavailable (${p.reason ?? 'unknown'}). Showing the offline reading.`
        })
      }
      setActiveInterpId(null)
      const r = await api.readings.get({ id: p.readingId }); if (r) update(r)
    })
    return () => { offTok(); offStatus(); offDone() }
  }, [update, reading.id, flash])

  useEffect(() => {
    if (!translateOpen) return
    const onDown = (e: MouseEvent) => {
      if (translateRef.current && !translateRef.current.contains(e.target as Node)) setTranslateOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTranslateOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [translateOpen])

  const runAi = useCallback(async (id: string) => {
    setAiState({ running: true, tokens: 0, mode: 'read' })
    try { jobRef.current = (await api.ai.generate({ readingId: id })).jobId } catch (e) { setAiState({ running: false, tokens: 0, note: errMsg(e) }) }
  }, [])

  const runTranslate = useCallback(async (language: AiLanguage) => {
    setTranslateOpen(false)
    setAiState({ running: true, tokens: 0, mode: 'translate', targetLang: language })
    try {
      jobRef.current = (await api.ai.translate({ readingId: reading.id, language })).jobId
    } catch (e) {
      setAiState({ running: false, tokens: 0, note: errMsg(e) })
    }
  }, [reading.id])

  // Automatically interpret with AI when a model is connected, auto-AI is enabled, and this reading isn't AI-written yet.
  useEffect(() => {
    if (!modelReady || !autoAi) return
    if (settings.ai_enabled === 'false') return
    if (interp?.source === 'ai') return
    if (autoRanRef.current === reading.id) return
    autoRanRef.current = reading.id
    void runAi(reading.id)
  }, [modelReady, autoAi, settings.ai_enabled, interp?.source, reading.id, runAi])

  const regenerate = async (depth: Depth) => {
    setBusy(true)
    autoRanRef.current = reading.id
    try {
      const r = await api.readings.interpret({ id: reading.id, depth })
      update(r)
      if (modelReady && settings.ai_enabled !== 'false') void runAi(r.id)
    } catch (e) { flash(errMsg(e)) } finally { setBusy(false) }
  }
  const saveJournal = async () => {
    try {
      const body = `**Question:** ${reading.question || '(none)'}\n\n${reading.cards.map((d) => `- ${spread.positions[d.positionIndex].label}: ${useApp.getState().cardById.get(d.cardId)?.name ?? d.cardId}${d.isReversed ? ' (reversed)' : ''}`).join('\n')}\n\n`
      const e = await api.journal.create({ title: `${spread.name}, ${new Date(reading.createdAt).toLocaleDateString()}`, body, tags: ['reading'], readingId: reading.id })
      if (reading.state === 'interpreted') update(await api.readings.save({ id: reading.id }))
      go('journal', { open: String(e.id) })
    } catch (e) { flash(errMsg(e)) }
  }
  const keep = async () => { try { update(await api.readings.save({ id: reading.id })); flash('Reading saved') } catch (e) { flash(errMsg(e)) } }
  const doExport = async (kind: 'markdown' | 'pdf') => { try { if (await api.export[kind]({ id: reading.id, interpId: interp?.id })) flash('Exported') } catch (e) { flash(errMsg(e)) } }

  const actionButtons = (
    <div className="flex gap-2 flex-wrap my-3">
      {reading.state !== 'saved' && <button className="btn btn-primary !py-1 text-sm" onClick={keep}>Save reading</button>}
      <button className="btn !py-1 text-sm" onClick={saveJournal}>Save to journal</button>
      <button className="btn !py-1 text-sm" onClick={() => doExport('markdown')}>Export Markdown</button>
      <button className="btn !py-1 text-sm" onClick={() => doExport('pdf')}>Export PDF</button>
      <button className="btn !py-1 text-sm" onClick={() => go('new')}>New reading</button>
    </div>
  )

  return (
    <div>
      {actionButtons}
      <div className="mb-6">
        <SpreadBoard spread={spread} reading={reading} />
      </div>
      <div className="flex items-center gap-2 flex-wrap mb-4">
        <span className="chip" title="How this reading was written">{interp?.source === 'ai' ? '✦ AI' : 'Rules'}</span>
        <div role="group" aria-label="Reading depth" className="flex gap-1">
          {(['quick', 'standard', 'deep'] as Depth[]).map((d) => <button key={d} disabled={busy} className={`btn !py-1 ${reading.depth === d ? 'btn-primary' : ''}`} aria-pressed={reading.depth === d} onClick={() => regenerate(d)}>{depthLabel[d]}</button>)}
        </div>
        {modelReady ? (
          <>
            <button
              className={`btn !py-1 ${interp?.source !== 'ai' ? 'btn-primary' : ''}`}
              disabled={aiState.running || busy}
              onClick={() => runAi(reading.id)}
            >
              {interp?.source === 'ai' ? '✦ Re-read with AI' : '✦ Read with AI'}
            </button>
            {c && (
              <div className="relative" ref={translateRef}>
                <button
                  type="button"
                  className="btn !py-1"
                  disabled={aiState.running || busy}
                  aria-haspopup="menu"
                  aria-expanded={translateOpen}
                  onClick={() => setTranslateOpen((o) => !o)}
                >
                  文A Translate ▾
                </button>
                {translateOpen && (
                  <div
                    role="menu"
                    aria-label="Translate reading to language"
                    className="absolute left-0 top-full mt-1.5 z-40 min-w-[230px] max-w-[calc(100vw-3rem)] rounded-xl border border-[var(--gold)]/55 bg-[var(--panel)] p-1.5 shadow-2xl"
                  >
                    <div className="px-2.5 py-1 text-[11px] uppercase tracking-wider muted">
                      Available languages ({AI_LANGUAGES.length})
                    </div>
                    {AI_LANGUAGES.map((lang) => {
                      const isDefault = (settings.ai_language || 'en') === lang.id
                      return (
                        <button
                          key={lang.id}
                          type="button"
                          role="menuitem"
                          className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[var(--panel2)] transition-colors flex items-center justify-between gap-2 cursor-pointer"
                          onClick={() => void runTranslate(lang.id)}
                        >
                          <span>
                            <span className="block font-medium text-sm text-[var(--text)]">{lang.nativeLabel}</span>
                            <span className="block text-xs muted">{lang.description}</span>
                          </span>
                          {isDefault && <span className="chip text-[10px] !py-0.5 !px-2">Default</span>}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <button className="btn !py-1 muted" onClick={() => go('settings')} title="Connect Ollama, Bionic Studio, Cloud API, or a local .gguf model in Settings to read & translate">
            Connect AI to re-read
          </button>
        )}
      </div>
      {aiState.running && (
        <ArcaneLoader
          className="mb-3"
          prefix={aiState.mode === 'translate' ? `Translating to ${getLanguageInfo(aiState.targetLang).nativeLabel}: ` : interp?.source === 'ai' ? 'Re-reading: ' : undefined}
          statusNote={aiState.statusNote}
          phrases={
            aiState.mode === 'translate'
              ? [
                  'Carrying each card’s meaning across languages…',
                  'Keeping every word warm and easy to read…',
                  'Polishing the final translation…'
                ]
              : READING_PHRASES
          }
          subtitle={
            aiState.mode === 'translate'
              ? 'Translating this exact reading without changing the cards…'
              : 'Weaving your cards, positions, and symbolism together…'
          }
          action={<button className="btn !py-1" onClick={() => api.ai.cancel()}>Cancel</button>}
        />
      )}
      {aiState.note && (
        <div role="status" className="flex items-center gap-2 flex-wrap mb-3">
          <p className="muted text-sm">{aiState.note}</p>
          {modelReady && aiState.failedAction && (
            <button
              type="button"
              className="btn !py-0.5 !px-3 text-xs"
              disabled={aiState.running || busy}
              onClick={() => aiState.failedAction === 'translate' && aiState.targetLang ? void runTranslate(aiState.targetLang) : void runAi(reading.id)}
            >
              ↻ Retry AI
            </button>
          )}
        </div>
      )}
      {versions.some((v) => v.source === 'ai') && (
        <div role="tablist" aria-label="Reading versions" className="flex items-center gap-1.5 flex-wrap mb-3">
          <span className="muted text-xs mr-1">Versions:</span>
          {versions.map((v) => {
            const label = v.source === 'rules'
              ? 'Rules'
              : v.promptVersion?.startsWith('tr-')
                ? getLanguageInfo(v.promptVersion.slice(3)).nativeLabel
                : /[\u0B80-\u0BFF]/.test(v.content.overall)
                  ? 'Original (தமிழ்)'
                  : 'Original (English)'
            const selected = interp?.id === v.id
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`chip ${selected ? 'chip-on' : ''}`}
                onClick={() => setActiveInterpId(v.id)}
              >
                {label}
              </button>
            )
          })}
          {versions.length === 1 && modelReady && (
            <span className="muted text-xs ml-1">
              Use “文A Translate ▾” above to keep another language as a switchable tab.
            </span>
          )}
        </div>
      )}
      {c?.notice && <div className="panel mb-3 border-[var(--gold)]" role="note">{c.notice}</div>}
      {c && <>
        <section className="panel mb-3"><h3 className="h2 mb-2">Overall message</h3>
          <div className="space-y-3 leading-relaxed">
            {c.overall.split(/\n{2,}/).filter((para) => para.trim()).map((para, i) => <p key={i}><RichInline text={para.trim()} /></p>)}
          </div>
          {c.tendency && <p className="mt-3"><strong>{c.tendency.label}.</strong> <span className="muted"><RichInline text={c.tendency.reasoning} /></span></p>}</section>
        <section className="panel mb-3"><h3 className="h2 mb-2">Card by card</h3>
          <ul className="space-y-4">{c.perCard.map((p) => {
            const card = cardById.get(p.cardId)
            const drawn = reading.cards.find((d) => d.cardId === p.cardId)
            return (
              <li key={p.cardId + p.position}>
                <div className="font-semibold flex items-center gap-2 flex-wrap mb-1">
                  <span>{p.position}</span>
                  {card && <span className="chip">{card.name}{drawn?.isReversed ? ' · Reversed' : ''}</span>}
                </div>
                <p className="leading-relaxed"><RichInline text={p.text} /></p>
              </li>
            )
          })}</ul></section>
        <Section title="How the cards relate" items={c.relationships} /><Section title="Opportunities" items={c.opportunities} /><Section title="Challenges" items={c.challenges} />
        <Section title="Suggested actions" items={c.actions} /><Section title="Reflection questions" items={c.reflectionQuestions} />
      </>}
      {actionButtons}
      <ReadingNotes reading={reading} onSaved={update} />
      <FollowUp readingId={reading.id} hasReversed={reading.cards.some((d) => d.isReversed)} ready={modelReady} />
    </div>
  )
}

function ReadingNotes({ reading, onSaved }: { reading: ReadingRecord; onSaved: (r: ReadingRecord) => void }) {
  const flash = useApp((s) => s.flash)
  const [notes, setNotes] = useState(reading.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState(false)
  const [linked, setLinked] = useState<JournalEntry[]>([])

  useEffect(() => {
    setNotes(reading.notes ?? '')
    setSavedAt(false)
    api.journal.list({ readingId: reading.id }).then(setLinked).catch(() => undefined)
  }, [reading.id, reading.notes])

  const dirty = notes !== (reading.notes ?? '')

  const saveNotes = async () => {
    setSaving(true)
    try {
      const next = await api.readings.setNotes({ id: reading.id, notes })
      onSaved(next)
      setSavedAt(true)
      flash('Comment saved')
    } catch (e) {
      flash(errMsg(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel mb-3" aria-label="Comments and notes">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <h3 className="h2">Comments &amp; notes</h3>
        <span className="muted text-xs">{dirty ? 'Unsaved changes' : savedAt || notes.trim() ? 'Saved · included in PDF & Markdown export' : 'Included in PDF & Markdown export'}</span>
      </div>
      <textarea
        className="input mb-2"
        rows={3}
        maxLength={10000}
        aria-label="Your comments on this reading"
        placeholder="Write your thoughts, reflections, or follow-up observations…"
        value={notes}
        onChange={(e) => { setNotes(e.target.value); setSavedAt(false) }}
      />
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary !py-1 text-sm" disabled={saving || !dirty} onClick={() => void saveNotes()}>
          {saving ? 'Saving…' : 'Save comment'}
        </button>
      </div>
      {linked.length > 0 && (
        <div className="mt-3 pt-3 border-t border-[var(--line)]">
          <div className="text-xs uppercase tracking-wider muted mb-1.5">Linked journal entries</div>
          <ul className="space-y-2">
            {linked.map((j) => (
              <li key={j.id} className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/40 p-2.5 text-sm">
                {j.title && <div className="font-semibold mb-0.5">{j.title}</div>}
                {j.body && <p className="muted whitespace-pre-wrap leading-snug">{j.body.slice(0, 400)}{j.body.length > 400 ? '…' : ''}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function FollowUp({ readingId, hasReversed, ready }: { readingId: string; hasReversed: boolean; ready: boolean }) {
  const [msgs, setMsgs] = useState<ChatMessage[]>([]); const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [note, setNote] = useState('')
  const starters = [
    'What is one small step I should focus on first?',
    'How do these cards connect to each other?',
    hasReversed ? 'Explain the reversed card simply.' : 'What should I watch out for gently?'
  ]
  useEffect(() => {
    setMsgs([])
    setText('')
    setNote('')
    api.ai.messages({ readingId }).then(setMsgs).catch(() => undefined)
  }, [readingId])
  const send = async (override?: string) => {
    const message = (override ?? text).trim(); if (!message) return
    setBusy(true); setNote('')
    try {
      const r = await api.ai.followUp({ readingId, message })
      if (r.ok) { setMsgs(await api.ai.messages({ readingId })); setText('') } else setNote(r.message ?? (r.reason === 'no model selected' ? 'Select a local model in Settings to chat about this reading.' : `The reader could not answer (${r.reason}).`))
    } catch (e) { setNote(errMsg(e)) } finally { setBusy(false) }
  }
  if (!ready && msgs.length === 0) return <section className="panel"><h3 className="h2 mb-1">Follow-up chat</h3><p className="muted">Connect Ollama, LM Studio / Bionic, or a local .gguf model in Settings to ask follow-up questions about this reading. Everything stays on your device.</p></section>
  return (
    <section className="panel" aria-label="Follow-up chat">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <h3 className="h2">Follow-up chat</h3>
        {msgs.length > 0 && <span className="muted text-xs">Saved · included in PDF &amp; Markdown export</span>}
      </div>
      <ul className="space-y-2 mb-3 max-h-64 overflow-auto">{msgs.map((m, i) => <li key={i} className={m.role === 'user' ? 'text-right' : ''}><span className={`inline-block px-3 py-2 rounded-2xl ${m.role === 'user' ? 'bg-[var(--panel2)]' : 'border border-[var(--line)]'}`}>{m.role === 'assistant' ? <RichInline text={m.content} /> : m.content}</span></li>)}</ul>
      {ready && !text.trim() && (
        <div className="flex items-center gap-1.5 flex-wrap mb-2.5" aria-label="Suggested follow-up questions">
          {starters.map((q) => (
            <button key={q} type="button" disabled={busy} className="chip text-xs" onClick={() => void send(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      {note && <p role="alert" className="mb-2">{note}</p>}
      <div className="flex gap-2"><input className="input" aria-label="Ask a follow-up question" placeholder="Ask about this reading…" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send() }} /><button className="btn btn-primary" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? '…' : 'Ask'}</button></div>
    </section>
  )
}
