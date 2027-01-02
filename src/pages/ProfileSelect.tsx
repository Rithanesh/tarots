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
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<ProfileSummary | null>(null)
  const [undo, setUndo] = useState<{ p: ProfileSummary; until: number } | null>(null)
  const [now, setNow] = useState(Date.now())

  const load = async () => {
    try {
      const list = await api.profiles.list()
      setProfiles(list)
      setSelectedId((cur) => (cur && list.some((p) => p.id === cur) ? cur : list[0]?.id ?? null))
    } catch (e) {
      flash(errMsg(e))
    }
  }

  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!undo) return
    const t = setInterval(() => {
      setNow(Date.now())
      if (Date.now() > undo.until) {
        setUndo(null)
        void load()
      }
    }, 500)
    return () => clearInterval(t)
  }, [undo]) // eslint-disable-line react-hooks/exhaustive-deps

  const selected = profiles.find((p) => p.id === selectedId) ?? null

  const selectProfile = (id: string) => {
    setSelectedId(id)
    setPin('')
    setInvalid(false)
  }

  const open = async (p: ProfileSummary, pinValue?: string): Promise<boolean> => {
    setBusy(true)
    setInvalid(false)
    try {
      const opened = await api.profiles.open({ id: p.id, pin: pinValue })
      if (opened) {
        await enterProfile(opened)
        return true
      }
      return false
    } catch (e) {
      setInvalid(true)
      setPin('')
      flash(errMsg(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const handlePinComplete = (value: string) => {
    if (!selected || !selected.hasPin || busy || value.length < 4) return
    void open(selected, value)
  }

  return (
    <>
    <div
      className="h-full relative overflow-auto flex flex-col justify-center items-center p-6 md:p-10 drag"
      style={{
        background:
          'radial-gradient(800px 460px at 20% 0%, rgba(124,90,210,0.22), transparent 65%), radial-gradient(600px 420px at 85% 95%, rgba(245,215,142,0.10), transparent 70%), var(--bg)'
      }}
    >
      {/* Ubuntu-style split sign-in shell */}
      <div className="no-drag w-full max-w-4xl rounded-3xl border border-[var(--line)] bg-[var(--panel)]/85 backdrop-blur-md shadow-[0_24px_70px_rgba(0,0,0,0.48)] overflow-hidden grid md:grid-cols-[310px_1fr] min-h-[480px]">
        {/* Left pane: Brand + scrollable profile list */}
        <aside className="border-b md:border-b-0 md:border-r border-[var(--line)] bg-[var(--bg)]/55 flex flex-col">
          <div className="px-6 pt-7 pb-4 border-b border-[var(--line)]/60">
            <div className="text-[10px] tracking-[0.35em] uppercase text-[var(--gold)]/80 mb-1" aria-hidden>
              ✦ &nbsp; · &nbsp; ☽ &nbsp; · &nbsp; ✦
            </div>
            <h1 className="text-2xl font-semibold tracking-wide text-[var(--text)]">
              {S.appName}
            </h1>
            <p className="muted text-xs mt-0.5">Select a profile to continue</p>
          </div>

          <ul className="flex-1 overflow-y-auto p-3 space-y-1.5" aria-label="Profiles">
            {profiles.map((p) => {
              const active = p.id === selected?.id
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => selectProfile(p.id)}
                    onDoubleClick={() => { if (!p.hasPin) void open(p) }}
                    aria-current={active ? 'true' : undefined}
                    aria-label={`Select profile ${p.name}${p.hasPin ? ' (locked)' : ''}`}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition-all cursor-pointer relative ${
                      active
                        ? 'bg-[var(--panel2)] border border-[var(--gold)]/60 shadow-[0_0_20px_rgba(245,215,142,0.12)]'
                        : 'border border-transparent hover:bg-[var(--panel)]/80'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden
                        className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full bg-[var(--gold)]"
                      />
                    )}
                    <span
                      aria-hidden
                      className={`w-11 h-11 rounded-full grid place-items-center text-2xl shrink-0 bg-[var(--bg)] border ${
                        active ? 'border-[var(--gold)]' : 'border-[var(--line)]'
                      }`}
                    >
                      {p.avatar}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-medium truncate">
                        <span className="truncate">{p.name}</span>
                        {p.hasPin && (
                          <span className="text-xs text-[var(--gold)] shrink-0" aria-hidden title="PIN locked">
                            🔒
                          </span>
                        )}
                      </span>
                      <span className="muted text-xs block">
                        {p.readingCount} reading{p.readingCount === 1 ? '' : 's'}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
            {profiles.length === 0 && (
              <li className="px-3 py-6 text-center muted text-sm">
                No profiles yet. Create one below to begin.
              </li>
            )}
          </ul>

          <div className="p-3 border-t border-[var(--line)]/60">
            <button
              type="button"
              className="btn w-full justify-center py-2"
              onClick={() => setCreating(true)}
            >
              ＋ New profile
            </button>
          </div>
        </aside>

        {/* Right pane: Selected profile stage + OTP PIN entry */}
        <section className="flex flex-col items-center justify-center p-8 md:p-12 text-center relative">
          {selected ? (
            <div className="w-full max-w-sm flex flex-col items-center">
              <div
                aria-hidden
                className="w-28 h-28 rounded-full grid place-items-center text-5xl bg-[var(--bg)] border-2 border-[var(--gold)]/70 shadow-[0_0_40px_rgba(245,215,142,0.18)] mb-4"
              >
                {selected.avatar}
              </div>

              <h2 className="text-3xl font-semibold tracking-wide text-[var(--text)] flex items-center gap-2">
                <span>{selected.name}</span>
                {selected.hasPin && <span className="text-base text-[var(--gold)]" aria-hidden>🔒</span>}
              </h2>

              {selected.description && (
                <p className="muted text-sm mt-1 max-w-xs">{selected.description}</p>
              )}

              <div className="flex items-center gap-2 mt-2 mb-6">
                <span className="chip">{selected.readingCount} reading{selected.readingCount === 1 ? '' : 's'}</span>
                <span className="muted text-xs">
                  {selected.lastActive ? `Last active ${new Date(selected.lastActive).toLocaleDateString()}` : 'New profile'}
                </span>
              </div>

              {selected.hasPin ? (
                <div className="w-full">
                  <p className="muted text-sm mb-4">Enter your 4-digit PIN to unlock</p>
                  <PinBoxes
                    key={selected.id}
                    value={pin}
                    onChange={(v) => { setInvalid(false); setPin(v) }}
                    onComplete={handlePinComplete}
                    autoFocus
                    invalid={invalid}
                  />
                  {invalid && (
                    <p role="alert" className="text-sm text-[var(--danger)] mt-2">
                      Incorrect PIN. Please try again.
                    </p>
                  )}
                  <p className="muted text-xs mt-3 mb-5">{S.pinNote}</p>
                  <button
                    type="button"
                    className="btn btn-primary w-full justify-center py-2.5 text-base"
                    disabled={pin.length < 4 || busy}
                    onClick={() => void open(selected, pin)}
                  >
                    {busy ? 'Unlocking…' : 'Unlock'}
                  </button>
                </div>
              ) : (
                <div className="w-full">
                  <p className="muted text-sm mb-6">Ready for a quiet moment with the cards?</p>
                  <button
                    type="button"
                    className="btn btn-primary w-full justify-center py-2.5 text-base"
                    disabled={busy}
                    onClick={() => void open(selected)}
                  >
                    {busy ? 'Opening…' : `Enter as ${selected.name} ✦`}
                  </button>
                </div>
              )}

              <button
                type="button"
                className="muted text-xs mt-6 hover:text-[var(--danger)] transition-colors cursor-pointer"
                onClick={() => setDeleting(selected)}
                aria-label={`Delete profile ${selected.name}`}
              >
                Delete this profile
              </button>
            </div>
          ) : (
            <div className="max-w-sm flex flex-col items-center">
              <div
                aria-hidden
                className="w-24 h-24 rounded-full grid place-items-center text-5xl bg-[var(--bg)] border border-[var(--line)] mb-5"
              >
                🌙
              </div>
              <h2 className="text-2xl font-semibold text-[var(--text)] mb-2">Welcome</h2>
              <p className="muted text-sm mb-6">
                Create a private local profile for your tarot readings, custom decks, and journal. Everything stays on this computer.
              </p>
              <button
                type="button"
                className="btn btn-primary px-7 py-2.5 text-base"
                onClick={() => setCreating(true)}
              >
                Create your first profile ✦
              </button>
            </div>
          )}
        </section>
      </div>

      {undo && (
        <div className="no-drag panel mt-4 w-full max-w-4xl flex items-center justify-between gap-3 flex-wrap" role="status">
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

      <p className="no-drag muted text-xs text-center mt-5">{S.disclaimer}</p>
    </div>

      {creating && (
        <CreateProfile
          onClose={() => setCreating(false)}
          onDone={async (p, createdPin) => {
            setCreating(false)
            await load()
            setSelectedId(p.id)
            await open(p, createdPin)
          }}
        />
      )}
    {deleting && (
      <DeleteProfileModal
        p={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(until) => {
          setUndo({ p: deleting, until })
          setDeleting(null)
          void load()
        }}
      />
    )}
    </>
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

function CreateProfile({ onClose, onDone }: { onClose: () => void; onDone: (p: ProfileSummary, pin?: string) => void | Promise<void> }) {
  const flash = useApp((s) => s.flash)
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(AVATARS[0])
  const [desc, setDesc] = useState('')
  const [usePin, setUsePin] = useState(false)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (busy || !name.trim() || (usePin && pin.length !== 4)) return
    setBusy(true)
    const chosenPin = usePin && pin.length === 4 ? pin : undefined
    try {
      const created = await api.profiles.create({ name, avatar, description: desc, pin: chosenPin })
      await onDone(created, chosenPin)
    } catch (e) {
      flash(errMsg(e))
      setBusy(false)
    }
  }

  return (
    <Modal title="New profile" onClose={onClose}>
      <Field label="Name">
        <input
          autoFocus
          className="input"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && (!usePin || pin.length === 4)) void submit() }}
        />
      </Field>
      <Field label="Avatar">
        <div className="flex gap-2 flex-wrap" role="radiogroup" aria-label="Avatar">
          {AVATARS.map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={avatar === a}
              className={`btn !px-3 text-xl ${avatar === a ? 'btn-primary' : ''}`}
              onClick={() => setAvatar(a)}
            >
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
          <PinBoxes value={pin} onChange={setPin} autoFocus label="New PIN" />
          <p className="muted text-xs text-center mt-2">{S.pinNote}</p>
        </div>
      )}
      <div className="flex justify-end gap-2 mt-2">
        <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !name.trim() || (usePin && pin.length !== 4)} onClick={() => void submit()}>
          {busy ? 'Creating…' : 'Create'}
        </button>
      </div>
    </Modal>
  )
}
