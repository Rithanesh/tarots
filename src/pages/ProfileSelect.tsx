import { useEffect, useState } from 'react'
import type { ProfileSummary } from '@shared/types'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { Field, Modal } from '@/components/ui'
import { PinBoxes } from '@/components/PinBoxes'
import { S } from '@/lib/strings'

const AVATARS = ['🌙', '🔮', '⭐', '🌿', '🦉', '🕯️', '🌊', '🔥']

export function ProfileSelect() {
  const { enterProfile, flash } = useApp()
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [creating, setCreating] = useState(false)
  const [unlock, setUnlock] = useState<ProfileSummary | null>(null)
  const [deleting, setDeleting] = useState<ProfileSummary | null>(null)
  const [undo, setUndo] = useState<{ p: ProfileSummary; until: number } | null>(null)
  const [now, setNow] = useState(Date.now())
  const load = () => api.profiles.list().then(setProfiles).catch((e) => flash(errMsg(e)))
  useEffect(() => { void load() }, [])
  useEffect(() => {
    if (!undo) return
    const t = setInterval(() => {
      setNow(Date.now())
      if (Date.now() > undo.until) { setUndo(null); void load() }
    }, 500)
    return () => clearInterval(t)
  }, [undo])

  const open = async (p: ProfileSummary, pin?: string): Promise<boolean> => {
    try {
      const opened = await api.profiles.open({ id: p.id, pin })
      if (opened) {
        await enterProfile(opened)
        return true
      }
      return false
    } catch (e) {
      flash(errMsg(e))
      return false
    }
  }

  return (
    <div
      className="h-full relative overflow-auto grid place-items-center p-8"
      style={{
        background:
          'radial-gradient(700px 420px at 50% 0%, rgba(124,90,210,0.22), transparent 65%), radial-gradient(500px 320px at 50% 100%, rgba(245,215,142,0.09), transparent 70%), var(--bg)'
      }}
    >
      <div className="w-full max-w-3xl">
        <header className="text-center mb-10">
          <div className="text-xs tracking-[0.35em] uppercase text-[var(--gold)]/80 mb-2" aria-hidden>
            ✦ &nbsp; · &nbsp; ☽ &nbsp; · &nbsp; ✦
          </div>
          <h1 className="text-4xl font-semibold tracking-wide text-[var(--text)] mb-2">
            {S.appName}
          </h1>
          <p className="muted text-base">Who is reading today?</p>
        </header>

        <ul className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
          {profiles.map((p) => (
            <li key={p.id} className="relative group">
              <button
                className="panel w-full h-full !p-6 text-center flex flex-col items-center gap-2 transition-all duration-150 hover:bg-[var(--panel2)] hover:border-[var(--gold)]/70 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(0,0,0,0.35)] cursor-pointer"
                onClick={() => (p.hasPin ? setUnlock(p) : void open(p))}
                aria-label={`Open profile ${p.name}${p.hasPin ? ' (locked)' : ''}`}
              >
                <div className="w-20 h-20 rounded-full grid place-items-center text-4xl bg-[var(--bg)] border border-[var(--gold)]/45 shadow-[0_0_24px_rgba(245,215,142,0.12)] group-hover:border-[var(--gold)] transition-colors mb-1" aria-hidden>
                  {p.avatar}
                </div>
                <div className="text-xl font-medium flex items-center gap-1.5">
                  <span>{p.name}</span>
                  {p.hasPin && <span className="text-sm text-[var(--gold)]" aria-hidden title="PIN locked">🔒</span>}
                </div>
                <span className="chip">{p.readingCount} reading{p.readingCount === 1 ? '' : 's'}</span>
                <div className="muted text-xs mt-0.5">
                  {p.lastActive ? `Last active ${new Date(p.lastActive).toLocaleDateString()}` : 'New profile'}
                </div>
              </button>
              <button
                className="btn absolute top-3 right-3 !px-2.5 !py-0.5 text-xs opacity-70 group-hover:opacity-100 hover:border-[var(--danger)] hover:text-[var(--danger)] transition-opacity"
                onClick={() => setDeleting(p)}
                aria-label={`Delete profile ${p.name}`}
              >
                Delete
              </button>
            </li>
          ))}
          <li>
            <button
              className="panel w-full h-full min-h-[210px] !p-6 border-dashed flex flex-col items-center justify-center gap-2 hover:bg-[var(--panel2)] hover:border-[var(--gold)]/70 hover:-translate-y-0.5 transition-all cursor-pointer"
              onClick={() => setCreating(true)}
            >
              <span className="w-16 h-16 rounded-full grid place-items-center text-3xl text-[var(--gold)] bg-[var(--bg)] border border-[var(--line)]">＋</span>
              <span className="text-lg">New profile</span>
              <span className="muted text-xs">Separate private journal & decks</span>
            </button>
          </li>
        </ul>

        {undo && (
          <div className="panel mt-6 flex items-center justify-between gap-3 flex-wrap" role="status">
            <span>Deleted “{undo.p.name}”. Undo in {Math.max(0, Math.ceil((undo.until - now) / 1000))}s.</span>
            <button
              className="btn btn-primary"
              onClick={async () => {
                try { await api.profiles.undoDelete({ id: undo.p.id }); setUndo(null); void load() } catch (e) { flash(errMsg(e)) }
              }}
            >
              Undo
            </button>
          </div>
        )}

        <p className="muted text-xs text-center mt-10">{S.disclaimer}</p>
      </div>

      {creating && <CreateProfile onClose={() => setCreating(false)} onDone={async (p) => { setCreating(false); await load(); await open(p) }} />}
      {unlock && <Unlock p={unlock} onClose={() => setUnlock(null)} onSubmit={(pin) => open(unlock, pin)} />}
      {deleting && (
        <DeleteProfileModal
          p={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(until) => { setUndo({ p: deleting, until }); setDeleting(null); void load() }}
        />
      )}
    </div>
  )
}

function Unlock({ p, onClose, onSubmit }: { p: ProfileSummary; onClose: () => void; onSubmit: (pin: string) => Promise<boolean> }) {
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [invalid, setInvalid] = useState(false)

  const attempt = async (value: string) => {
    if (value.length < 4 || busy) return
    setBusy(true)
    setInvalid(false)
    const ok = await onSubmit(value)
    setBusy(false)
    if (ok) onClose()
    else {
      setInvalid(true)
      setPin('')
    }
  }

  return (
    <Modal title={`Unlock ${p.name}`} onClose={onClose}>
      <div className="text-center py-2">
        <div className="w-20 h-20 mx-auto rounded-full grid place-items-center text-4xl bg-[var(--bg)] border border-[var(--gold)]/60 shadow-[0_0_28px_rgba(245,215,142,0.18)] mb-3" aria-hidden>
          {p.avatar}
        </div>
        <p className="muted text-sm mb-5">Enter your 4-digit PIN to open this profile</p>
        <PinBoxes
          value={pin}
          onChange={(v) => { setInvalid(false); setPin(v) }}
          onComplete={(v) => void attempt(v)}
          autoFocus
          invalid={invalid}
        />
        {invalid && <p role="alert" className="text-sm text-[var(--danger)] mt-2">Incorrect PIN. Please try again.</p>}
        <p className="muted text-xs mt-4 mb-5">{S.pinNote}</p>
        <div className="flex justify-center gap-2">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary px-6" disabled={pin.length < 4 || busy} onClick={() => void attempt(pin)}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function DeleteProfileModal({ p, onClose, onDeleted }: { p: ProfileSummary; onClose: () => void; onDeleted: (undoUntil: number) => void }) {
  const flash = useApp((s) => s.flash)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)

  const confirmDelete = async () => {
    setBusy(true)
    try {
      const r = await api.profiles.delete({ id: p.id, pin: p.hasPin ? pin : undefined })
      onDeleted(r.undoUntil)
    } catch (e) {
      flash(errMsg(e))
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Delete profile?" onClose={onClose}>
      <p className="mb-4">This removes “{p.name}” and all its readings, journal, and notes. You can undo for a short time.</p>
      {p.hasPin && (
        <div className="mb-4">
          <p className="muted text-sm text-center mb-3">Enter your 4-digit PIN to confirm</p>
          <PinBoxes value={pin} onChange={setPin} autoFocus label="Confirm PIN" />
        </div>
      )}
      <div className="flex gap-2 justify-end">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-danger" disabled={busy || (p.hasPin && pin.length < 4)} onClick={() => void confirmDelete()}>
          {busy ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </Modal>
  )
}

function CreateProfile({ onClose, onDone }: { onClose: () => void; onDone: (p: ProfileSummary) => void }) {
  const flash = useApp((s) => s.flash)
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(AVATARS[0])
  const [desc, setDesc] = useState('')
  const [usePin, setUsePin] = useState(false)
  const [pin, setPin] = useState('')

  const submit = async () => {
    try {
      onDone(await api.profiles.create({ name, avatar, description: desc, pin: usePin && pin.length === 4 ? pin : undefined }))
    } catch (e) {
      flash(errMsg(e))
    }
  }

  return (
    <Modal title="New profile" onClose={onClose}>
      <Field label="Name">
        <input autoFocus className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && (!usePin || pin.length === 4)) void submit() }} />
      </Field>
      <Field label="Avatar">
        <div className="flex gap-2 flex-wrap" role="radiogroup" aria-label="Avatar">
          {AVATARS.map((a) => (
            <button key={a} role="radio" aria-checked={avatar === a} className={`btn !px-3 text-xl ${avatar === a ? 'btn-primary' : ''}`} onClick={() => setAvatar(a)}>
              {a}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Description (optional)">
        <input className="input" value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} />
      </Field>
      <label className="flex items-center gap-2.5 text-sm mb-3 cursor-pointer">
        <input type="checkbox" checked={usePin} onChange={(e) => { setUsePin(e.target.checked); if (!e.target.checked) setPin('') }} />
        <span>Lock this profile with a 4-digit PIN (optional)</span>
      </label>
      {usePin && (
        <div className="mb-3 py-2">
          <PinBoxes value={pin} onChange={setPin} label="New PIN" />
          <p className="muted text-xs text-center mt-2">{S.pinNote}</p>
        </div>
      )}
      <div className="flex justify-end gap-2 mt-2">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!name.trim() || (usePin && pin.length !== 4)} onClick={() => void submit()}>Create</button>
      </div>
    </Modal>
  )
}
