import { useEffect, useState } from 'react'
import type { HardwareInfo, ModelInfo, ModelSettings } from '@shared/types'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { Field, Markdown, Modal, PageHeader } from '@/components/ui'
import { CardImage } from '@/components/CardImage'
import { DeckStudio } from '@/components/DeckStudio'
import { AiConnection } from '@/components/AiConnection'
import { S } from '@/lib/strings'
import { AI_LANGUAGES } from '@shared/languages'

const Sec = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="panel mb-4"><h2 className="h2 mb-3">{title}</h2>{children}</section>
const gb = (n: number | null) => (n ? `${(n / 1024 ** 3).toFixed(1)} GB` : 'size unknown')

type SettingsTab = 'general' | 'decks' | 'ai' | 'profile' | 'about'

const TABS: { id: SettingsTab; label: string; keywords: string }[] = [
  { id: 'general', label: 'General', keywords: 'appearance theme dark light motion readings reversal depth streak pdf template export parchment celestial botanical minimal' },
  { id: 'decks', label: 'Decks', keywords: 'default deck studio clone custom image web wikimedia adult 18+ kamasutra shunga' },
  { id: 'ai', label: 'AI Model', keywords: 'ai model bionic lm studio ollama openai anthropic claude gemini openrouter deepseek groq cloud api key custom language english tamil தமிழ் gguf download url sha-256 threads context temperature tokens idle unload' },
  { id: 'profile', label: 'Profile & Data', keywords: 'profile pin name backup restore zip switch data privacy' },
  { id: 'about', label: 'About', keywords: 'about credits licenses version privacy disclaimer' }
]

const PDF_TEMPLATES = [
  { id: 'parchment', name: 'Gilded Parchment', desc: 'Warm ivory paper with double gold frame', bg: '#faf5ea', ink: '#2a1f3d', accent: '#9a6b19' },
  { id: 'celestial', name: 'Celestial Night', desc: 'Deep twilight indigo with glowing gold', bg: '#161028', ink: '#f2eaff', accent: '#f5d78e' },
  { id: 'botanical', name: 'Botanical Sage', desc: 'Soft sage-ivory with brass accents', bg: '#f2f5ee', ink: '#233329', accent: '#8a6b2f' },
  { id: 'minimal', name: 'Minimal Ink', desc: 'Crisp white editorial layout for printing', bg: '#ffffff', ink: '#1f1b24', accent: '#7a5912' }
] as const

export function Settings() {
  const { settings, setSetting, decks, profile, flash, refreshDecks, leaveProfile } = useApp()
  const [tab, setTab] = useState<SettingsTab>('general')
  const [query, setQuery] = useState('')
  const [about, setAbout] = useState<{ art: string; data: string; disclaimer: string } | null>(null)
  const [updateMsg, setUpdateMsg] = useState<{ text: string; url?: string } | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [editing, setEditing] = useState(false)
  useEffect(() => { void refreshDecks() }, [refreshDecks])

  const backup = async () => { try { if (await api.export.backup()) flash('Backup saved') } catch (e) { flash(errMsg(e)) } }
  const restore = async () => { try { const p = await api.export.restore(); if (p) flash(`Restored as “${p.name}”. Switch profiles to open it.`) } catch (e) { flash(errMsg(e)) } }
  const rev = Number(settings.reversal_probability ?? '0.5')
  const pdfTpl = settings.pdf_template || 'parchment'

  const q = query.trim().toLowerCase()
  const matches = (sectionText: string) => !q || sectionText.toLowerCase().includes(q)
  const showTab = (id: SettingsTab) => !q ? tab === id : true

  const hasAny =
    !q ||
    matches('appearance theme dark light reduce motion') ||
    matches('readings reversed cards depth daily streak') ||
    matches('pdf export template parchment celestial botanical minimal header footer') ||
    matches('default deck images wikimedia') ||
    matches('deck studio clone customize') ||
    matches('adult content 18+ kamasutra shunga erotic') ||
    matches('ai model bionic lm studio ollama openai anthropic claude gemini openrouter deepseek groq cloud api key custom language english tamil தமிழ் gguf download url sha-256 threads context temperature tokens idle unload') ||
    matches('profile and data backup restore pin switch') ||
    matches('about credits licenses version privacy')

  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings">
        <input
          className="input !w-60"
          type="search"
          aria-label="Search settings"
          placeholder="Search settings…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </PageHeader>

      {!q && (
        <div role="tablist" aria-label="Settings sections" className="flex items-center gap-2 flex-wrap mb-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={`chip ${tab === t.id ? 'chip-on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {q && (
        <p className="muted text-xs mb-3">
          Showing settings matching “{query.trim()}” ·{' '}
          <button className="underline" onClick={() => setQuery('')}>Clear</button>
        </p>
      )}

      {!hasAny && <p className="muted">No settings match “{query.trim()}”.</p>}

      {showTab('general') && (
        <>
          {matches('appearance theme dark light reduce motion') && (
            <Sec title="Appearance">
              <Field label="Theme"><select className="input" value={settings.theme} onChange={(e) => setSetting('theme', e.target.value)}><option value="dark">Dark</option><option value="light">Light</option></select></Field>
              <Field label="Reduce motion" hint="“System” follows your OS accessibility setting."><select className="input" value={settings.reduced_motion} onChange={(e) => setSetting('reduced_motion', e.target.value)}><option value="system">Follow system</option><option value="on">Always reduce</option><option value="off">Never reduce</option></select></Field>
            </Sec>
          )}
          {matches('readings reversed cards depth daily streak') && (
            <Sec title="Readings">
              <Field label={`Reversed cards: ${Math.round(rev * 100)}% of draws`} hint="Set to 0% to read upright only."><input type="range" min={0} max={100} step={5} value={Math.round(rev * 100)} onChange={(e) => setSetting('reversal_probability', String(Number(e.target.value) / 100))} className="w-full" aria-label="Reversal percentage" /></Field>
              <Field label="Default reading depth"><select className="input" value={settings.default_depth} onChange={(e) => setSetting('default_depth', e.target.value)}><option value="quick">Quick</option><option value="standard">Standard</option><option value="deep">Deep</option></select></Field>
              <label className="flex gap-2 items-center"><input type="checkbox" checked={settings.streak_enabled === 'true'} onChange={(e) => setSetting('streak_enabled', String(e.target.checked))} /> Show daily streak on Home (off by default; no pressure)</label>
            </Sec>
          )}
          {matches('pdf export template parchment celestial botanical minimal header footer thumbnails') && (
            <Sec title="PDF export template">
              <p className="muted text-sm mb-3">Choose a tarot-styled design for exported PDF readings. Every template includes decorated headers, footers, the reading date, and spread type.</p>
              <div className="grid gap-3 sm:grid-cols-2 mb-3" role="radiogroup" aria-label="PDF export template">
                {PDF_TEMPLATES.map((tpl) => {
                  const active = pdfTpl === tpl.id
                  return (
                    <button
                      key={tpl.id}
                      role="radio"
                      aria-checked={active}
                      onClick={() => { setSetting('pdf_template', tpl.id); flash(`PDF template set to ${tpl.name}`) }}
                      className={`panel !p-3 text-left flex items-center gap-3 cursor-pointer ${active ? 'ring-2 ring-[var(--gold)]' : 'hover:bg-[var(--panel2)]'}`}
                    >
                      <span
                        className="shrink-0 w-12 h-14 rounded-lg grid place-items-center text-sm font-bold shadow-inner"
                        style={{ background: tpl.bg, color: tpl.accent, border: `2px solid ${tpl.accent}` }}
                        aria-hidden
                      >
                        ✦
                      </span>
                      <span className="min-w-0">
                        <span className="font-semibold block">{tpl.name}</span>
                        <span className="muted text-xs block leading-snug">{tpl.desc}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
              <label className="flex gap-2 items-center text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.pdf_thumbnails !== 'false'}
                  onChange={(e) => setSetting('pdf_thumbnails', String(e.target.checked))}
                />
                Include mini card images in exported PDFs
              </label>
            </Sec>
          )}
        </>
      )}

      {showTab('decks') && (
        <>
          {matches('default deck images wikimedia') && (
            <Sec title="Default deck">
              <p className="muted text-sm mb-3">New readings use this deck. Past readings keep the deck they were drawn with. All decks share the same canonical card IDs and descriptions.</p>
              <ul className="grid gap-3 md:grid-cols-2">{decks.map((d) => (
                <li key={d.id} className={`panel ${settings.deck_id === d.id ? 'ring-2 ring-[var(--gold)]' : ''}`}><div className="flex gap-3"><CardImage cardId="back" deckId={d.id} size={56} label="" />
                  <div className="flex-1 min-w-0"><div className="font-semibold flex items-center gap-1.5 flex-wrap"><span>{d.name}</span>{d.userDeck && <span className="chip">yours</span>}{d.adult && <span className="chip">18+</span>}</div><div className="muted text-xs">{d.license}</div><div className="muted text-xs">{d.coveredCards}/78 cards{d.partial ? ' (missing cards use Arcana Original)' : ''}</div>
                    <button className="btn !py-0.5 mt-2" disabled={settings.deck_id === d.id || !d.available} onClick={() => setSetting('deck_id', d.id)}>{settings.deck_id === d.id ? 'Default' : 'Make default'}</button></div></div></li>))}</ul>
              <label className="flex gap-2 items-start mt-3 text-sm"><input type="checkbox" checked={settings.auto_fetch_images === 'true'} onChange={(e) => setSetting('auto_fetch_images', String(e.target.checked))} /><span>Automatically search the web for missing card images. Only contacts Wikimedia Commons, only when images are missing, and keeps public-domain or Creative Commons files. Off by default.</span></label>
            </Sec>
          )}
          {matches('deck studio clone customize') && (
            <Sec title="Deck studio"><p className="muted text-sm mb-3">Make a deck your own: clone one, swap in your favorite images, or let the app find missing art.</p><DeckStudio /></Sec>
          )}
          {matches('adult content 18+ kamasutra shunga erotic') && <AdultSection />}
        </>
      )}

      {showTab('ai') && matches('ai model bionic lm studio ollama openai anthropic claude gemini openrouter deepseek groq cloud api key custom language english tamil தமிழ் gguf download url sha-256 threads context temperature tokens idle unload') && <AiSettings />}

      {showTab('profile') && matches('profile and data backup restore pin switch') && (
        <Sec title="Profile and data">
          <p className="mb-3">Everything lives on this computer in a separate database per profile. Nothing is sent anywhere.</p>
          <div className="flex gap-2 flex-wrap"><button className="btn" onClick={() => setEditing(true)}>Edit “{profile?.name}”</button><button className="btn" onClick={backup}>Back up this profile…</button><button className="btn" onClick={restore}>Restore from backup…</button><button className="btn" onClick={() => leaveProfile()}>Switch profile</button></div>
          <p className="muted text-xs mt-2">Backups are zip files and do not include the PIN. Restoring always creates a new profile.</p>
        </Sec>
      )}

      {showTab('about') && matches('about credits licenses version privacy update') && (
        <Sec title="About"><p className="mb-2">{S.appName} is a personal hobby project. {S.disclaimer}</p>
          <p className="muted text-sm mb-3">Privacy: no accounts, no analytics, no automatic cloud pings. Network requests happen only when you start a download, enable an AI server/API key, or click Check for updates.</p>
          <div className="flex gap-2 flex-wrap">
            <button className="btn" onClick={async () => { try { setAbout(await api.about.credits()) } catch (e) { flash(errMsg(e)) } }}>Credits and licenses</button>
            <button
              className="btn"
              disabled={checkingUpdate}
              onClick={async () => {
                setCheckingUpdate(true)
                try {
                  const res = await api.about.checkUpdate()
                  if (!res.ok) setUpdateMsg({ text: `Update check unavailable (${res.error}). Current: v${res.currentVersion}` })
                  else if (res.hasUpdate) setUpdateMsg({ text: `New ${res.prerelease ? 'pre-release ' : ''}available: ${res.latestTag} (you have v${res.currentVersion}).`, url: res.url })
                  else setUpdateMsg({ text: `You’re up to date (v${res.currentVersion}; latest: ${res.latestTag}).` })
                } catch (e) {
                  setUpdateMsg({ text: errMsg(e) })
                } finally {
                  setCheckingUpdate(false)
                }
              }}
            >
              {checkingUpdate ? 'Checking…' : 'Check for updates'}
            </button>
          </div>
          {updateMsg && (
            <p role="status" className="muted text-sm mt-3">
              {updateMsg.text}
              {updateMsg.url && <span className="block mt-1 break-all text-xs">Release page: <code>{updateMsg.url}</code></span>}
            </p>
          )}
        </Sec>
      )}

      {about && <Modal title="Credits" onClose={() => setAbout(null)}><Markdown text={about.art || 'No art credits file found.'} /><Markdown text={about.data} /><p className="muted text-sm">{about.disclaimer}</p></Modal>}
      {editing && profile && <EditProfile onClose={() => setEditing(false)} />}
    </div>
  )
}

function EditProfile({ onClose }: { onClose: () => void }) {
  const { profile, flash, enterProfile } = useApp()
  const [name, setName] = useState(profile!.name); const [desc, setDesc] = useState(profile!.description); const [pin, setPin] = useState(''); const [cur, setCur] = useState('')
  const save = async (removePin = false) => {
    try { const p = await api.profiles.update({ id: profile!.id, name, description: desc, currentPin: cur || undefined, pin: removePin ? null : pin || undefined }); useApp.setState({ profile: p }); onClose() } catch (e) { flash(errMsg(e)) }
  }
  void enterProfile
  return (
    <Modal title="Edit profile" onClose={onClose}>
      <Field label="Name"><input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Description"><input className="input" value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} /></Field>
      {profile!.hasPin && <Field label="Current PIN"><input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>}
      <Field label={profile!.hasPin ? 'New PIN (leave blank to keep)' : 'Set a PIN (optional)'} hint={S.pinNote}><input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
      <div className="flex justify-between"><div>{profile!.hasPin && <button className="btn" onClick={() => save(true)}>Remove PIN</button>}</div><div className="flex gap-2"><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!name.trim()} onClick={() => save()}>Save</button></div></div>
    </Modal>
  )
}

function AiSettings() {
  const { settings, setSetting, flash } = useApp()
  const [models, setModels] = useState<ModelInfo[]>([]); const [hw, setHw] = useState<HardwareInfo | null>(null); const [ms, setMs] = useState<ModelSettings | null>(null)
  const [selected, setSelected] = useState<string | null>(null); const [progress, setProgress] = useState<{ fileName: string; done: number; total: number | null } | null>(null)
  const [url, setUrl] = useState(''); const [sha, setSha] = useState(''); const [busy, setBusy] = useState(false)
  const load = async () => { try { const [m, h, s, st] = await Promise.all([api.ai.models(), api.ai.hardware(), api.ai.getSettings(), api.ai.status()]); setModels(m); setHw(h); setMs(s); setSelected(st.selected) } catch (e) { flash(errMsg(e)) } }
  useEffect(() => { void load(); return api.on('model:progress', (p) => setProgress(p)) }, [])
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); await load() } catch (e) { flash(errMsg(e)) } finally { setBusy(false); setProgress(null) } }
  const patch = async (p: Partial<ModelSettings>) => { try { setMs(await api.ai.setSettings(p)) } catch (e) { flash(errMsg(e)) } }
  return (
    <Sec title="AI model (optional)">
      <p className="muted text-sm mb-3">The app works fully offline without AI. If you add a model, readings can be written more personally, all on this computer. If the model fails, you keep the offline reading.</p>
      <label className="flex gap-2 items-center mb-3"><input type="checkbox" checked={settings.ai_enabled !== 'false'} onChange={(e) => setSetting('ai_enabled', String(e.target.checked))} /> Write readings with the AI model automatically</label>
      <Field label="AI reading language" hint="Choose the language for AI readings, daily reflections, summaries, and follow-up chat.">
        <select className="input" value={settings.ai_language || 'en'} onChange={(e) => setSetting('ai_language', e.target.value)}>
          {AI_LANGUAGES.map((lang) => (
            <option key={lang.id} value={lang.id}>{lang.nativeLabel} — {lang.description}</option>
          ))}
        </select>
      </Field>
      {ms && ms.contextLength < 8192 && (settings.default_depth === 'deep' || settings.ai_language === 'ta') && (
        <div role="note" className="rounded-xl border border-[var(--gold)]/60 bg-[var(--bg)]/50 px-3 py-2 text-xs mb-3 leading-snug">
          <strong className="text-[var(--gold)]">Heads up:</strong> Context length is currently <strong>{ms.contextLength}</strong>. For <strong>Deep</strong> or <strong>Tamil</strong> readings, consider raising Context length to at least <strong>8192</strong> under <em>Advanced</em> below (and in Bionic Studio / LM Studio if using a local server) so readings don’t get cut off.
        </div>
      )}
      <Field label="AI reading voice / style" hint="Guides how your connected model phrases readings.">
        <select className="input" value={settings.ai_style || 'warm'} onChange={(e) => setSetting('ai_style', e.target.value)}>
          <option value="warm">Warm &amp; gentle — reassuring, compassionate voice</option>
          <option value="direct">Direct &amp; practical — concise, grounded clarity</option>
          <option value="poetic">Poetic &amp; symbolic — lyrical imagery and depth</option>
          <option value="reflective">Psychological &amp; reflective — thoughtful self-inquiry</option>
        </select>
      </Field>
      <AiConnection />
      <h3 className="font-semibold mb-1">Local model files</h3>
      {hw && <p className="text-sm mb-3">This computer: {hw.totalRamGb} GB memory, {hw.cores} cores ({hw.arch}). Suggested size: <strong>{hw.suggestedTier}</strong>.</p>}
      <ul className="space-y-2 mb-3">{models.map((m) => (
        <li key={m.id} className="panel !p-3"><div className="flex justify-between gap-2 flex-wrap"><div><div className="font-semibold">{m.name} {selected === m.fileName && <span className="chip chip-on">in use</span>}</div><div className="muted text-xs">{m.tier} · {gb(m.sizeBytes)} · {m.license}</div></div>
          <div className="flex gap-2 items-center">
            {m.installed ? <>{selected !== m.fileName && <button className="btn !py-1" disabled={busy} onClick={() => run(async () => { const c = await api.ai.memoryCheck({ fileName: m.fileName }); if (!c.ok) flash(c.message); await api.ai.select({ fileName: m.fileName }) })}>Use</button>}
              {selected === m.fileName && <button className="btn !py-1" onClick={() => run(() => api.ai.select({ fileName: null }))}>Stop using</button>}
              <button className="btn btn-danger !py-1" disabled={busy} onClick={() => run(() => api.ai.remove({ fileName: m.fileName }))}>Remove</button></> :
              m.url && m.sha256 ? <button className="btn !py-1" disabled={busy} onClick={() => run(() => api.ai.download({ url: m.url!, sha256: m.sha256!, fileName: m.fileName }))}>Download</button> : <span className="muted text-xs">Add a URL below</span>}
          </div></div></li>))}</ul>
      {progress && <div role="status" className="mb-3"><progress className="w-full" value={progress.done} max={progress.total ?? undefined} /><div className="flex justify-between text-xs muted"><span>{(progress.done / 1024 ** 2).toFixed(0)} MB{progress.total ? ` of ${(progress.total / 1024 ** 2).toFixed(0)} MB` : ''}</span><button className="underline" onClick={() => progress.fileName && api.ai.cancelDownload({ fileName: progress.fileName })}>Cancel</button></div></div>}
      <details className="mb-3"><summary className="cursor-pointer">Download a model by URL</summary>
        <p className="muted text-xs my-2">HTTPS only. A SHA-256 checksum is required and the file is discarded if it does not match. Copy both from the model’s download page.</p>
        <Field label="GGUF file URL"><input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/model.gguf" /></Field>
        <Field label="SHA-256"><input className="input" value={sha} onChange={(e) => setSha(e.target.value.trim())} placeholder="64 hex characters" /></Field>
        <button className="btn" disabled={busy || !url || sha.length !== 64} onClick={() => run(async () => { const f = await api.ai.download({ url, sha256: sha }); flash(`Downloaded ${f}`); setUrl(''); setSha('') })}>Download</button></details>
      <button className="btn mb-3" disabled={busy} onClick={() => run(async () => { const f = await api.ai.importLocal(); if (f) flash(`Imported ${f}`) })}>Import a .gguf file you already have…</button>
      {ms && <details><summary className="cursor-pointer">Advanced</summary>
        <Field label={`CPU threads: ${ms.threads}`}><input type="range" min={1} max={Math.max(2, hw?.cores ?? 8)} value={ms.threads} onChange={(e) => patch({ threads: Number(e.target.value) })} className="w-full" /></Field>
        <Field label={`Context length: ${ms.contextLength}`}><input type="range" min={1024} max={16384} step={1024} value={ms.contextLength} onChange={(e) => patch({ contextLength: Number(e.target.value) })} className="w-full" /></Field>
        <Field label={`Creativity (temperature): ${ms.temperature.toFixed(2)}`}><input type="range" min={0} max={1.5} step={0.05} value={ms.temperature} onChange={(e) => patch({ temperature: Number(e.target.value) })} className="w-full" /></Field>
        <Field label={`Max length (tokens): ${ms.maxTokens}`}><input type="range" min={200} max={8000} step={200} value={Math.min(8000, ms.maxTokens)} onChange={(e) => patch({ maxTokens: Number(e.target.value) })} className="w-full" /></Field>
        <Field label={`Unload after idle: ${ms.idleUnloadMinutes === 0 ? 'never' : ms.idleUnloadMinutes + ' min'}`}><input type="range" min={0} max={60} step={5} value={ms.idleUnloadMinutes} onChange={(e) => patch({ idleUnloadMinutes: Number(e.target.value) })} className="w-full" /></Field>
        <button className="btn" onClick={() => api.ai.unload().then(() => flash('Model unloaded'))}>Unload model now</button></details>}
    </Sec>
  )
}

function AdultSection() {
  const { settings, setSetting, flash, refreshDecks, profile } = useApp()
  const on = settings.adult_enabled === 'true'
  const [confirm, setConfirm] = useState(false); const [busy, setBusy] = useState(false); const [prog, setProg] = useState<{ done: number; total: number } | null>(null)
  const build = async (preset: 'kamasutra' | 'shunga' | 'erotic-art') => {
    setBusy(true); setProg({ done: 0, total: 0 })
    const off = api.on('decks:progress', (p: { done: number; total: number }) => setProg({ done: p.done, total: p.total }))
    try { const r = await api.decks.buildPool({ preset }); await refreshDecks(); flash(`Built “${r.name}” with ${r.added.length} images.${r.failed.length ? ` ${r.failed.length} failed.` : ''} Pick it under Default deck.`) } catch (e) { flash(errMsg(e)) } finally { off(); setBusy(false); setProg(null) }
  }
  return (
    <Sec title="Adult content (18+)">
      <p className="muted text-sm mb-3">Off by default and set per profile. When on, 18+ card decks are shown and you can build art decks from free-licensed images. When off, adult decks are hidden and blocked. All reading spreads remain available to every profile.</p>
      <label className="flex gap-2 items-center mb-2"><input type="checkbox" checked={on} onChange={(e) => (e.target.checked ? setConfirm(true) : setSetting('adult_enabled', 'false'))} /> Show adult content in “{profile?.name}”</label>
      {on && <div className="mt-3">
        <p className="text-sm mb-2">Build a deck from images found on the web. Only public-domain or Creative Commons files from Wikimedia Commons are used, with a safety filter. Copyrighted commercial decks are never scraped: add images you own in Deck studio instead.</p>
        <div className="flex gap-2 flex-wrap"><button className="btn" disabled={busy} onClick={() => build('kamasutra')}>Kama Sutra art</button><button className="btn" disabled={busy} onClick={() => build('shunga')}>Shunga prints</button><button className="btn" disabled={busy} onClick={() => build('erotic-art')}>Classical erotic art</button>
          {busy && <button className="btn" onClick={() => api.decks.cancelFetch()}>Cancel</button>}</div>
        {prog && <p role="status" className="muted text-sm mt-2">Searching and downloading… {prog.total > 0 && `${prog.done} of ${prog.total}`}</p>}
        <p className="muted text-xs mt-2">Tip: give this profile a PIN (Profile and data) if others use this computer. Images are stored only on this computer.</p></div>}
      {confirm && <Modal title="Adult content" onClose={() => setConfirm(false)}>
        <p className="mb-3">This unlocks mature themes and sexually explicit art from public sources. Only continue if you are 18 or older (or the age of majority where you live) and choose to see it.</p>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => setConfirm(false)}>Cancel</button><button className="btn btn-primary" onClick={() => { setConfirm(false); void setSetting('adult_enabled', 'true') }}>I am an adult and want this</button></div></Modal>}
    </Sec>
  )
}
