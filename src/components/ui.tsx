import { useEffect, useRef, useState, type ReactNode } from 'react'

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    // Respect child autoFocus inputs instead of stealing focus back onto the dialog container.
    if (ref.current && !ref.current.contains(document.activeElement)) {
      ref.current.focus()
    }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current() }
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('keydown', k); prev?.focus() }
  }, [])
  return (
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onCloseRef.current() }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="no-drag panel w-full max-w-lg max-h-[90vh] overflow-auto">
        <div className="flex items-center justify-between mb-3"><h2 className="h2">{title}</h2><button className="btn" onClick={() => onCloseRef.current()} aria-label="Close">✕</button></div>
        {children}
      </div>
    </div>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block mb-3"><span className="block text-sm muted mb-1">{label}</span>{children}{hint && <span className="block text-xs muted mt-1">{hint}</span>}</label>
}

export function Toast({ msg }: { msg: string | null }) {
  return <div role="status" aria-live="polite" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60]">{msg && <div className="panel shadow-xl">{msg}</div>}</div>
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="flex items-center justify-between mb-4 gap-3 flex-wrap"><h1 className="h1">{title}</h1><div className="flex gap-2 flex-wrap">{children}</div></div>
}

/** Hover/focus info icon tooltip showing what a reading or feature is for. */
export function InfoTip({ text, label = 'About this reading', align = 'center' }: { text: string; label?: string; align?: 'center' | 'right' | 'left' }) {
  const pos = align === 'right' ? 'right-0' : align === 'left' ? 'left-0' : 'left-1/2 -translate-x-1/2'
  return (
    <span className="relative inline-flex items-center group align-middle shrink-0" onClick={(e) => e.stopPropagation()}>
      <span
        tabIndex={0}
        role="img"
        aria-label={`${label}: ${text}`}
        className="w-4 h-4 rounded-full border border-[var(--line)] bg-[var(--panel2)] text-[10px] leading-none grid place-items-center text-[var(--muted)] hover:border-[var(--gold)] hover:text-[var(--gold)] focus-visible:border-[var(--gold)] focus-visible:text-[var(--gold)] cursor-help transition-colors"
      >
        i
      </span>
      <span
        role="tooltip"
        className={`pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute z-50 bottom-full ${pos} mb-2 w-60 max-w-[calc(100vw-3rem)] rounded-xl border border-[var(--gold)]/60 bg-[var(--bg)]/95 px-3 py-2 text-xs font-normal normal-case leading-snug text-[var(--text)] shadow-xl text-left`}
      >
        {text}
      </span>
    </span>
  )
}

const INLINE_MD_RE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w))/g

/** Safely turns lightweight inline emphasis (**bold**, __bold__, *italic*, _italic_, `highlight`) into React nodes. */
export function renderInline(s: string, keyPrefix = 'in', depth = 0): ReactNode[] {
  if (depth > 2) return [s]
  return s.split(INLINE_MD_RE).map((p, i) => {
    const k = `${keyPrefix}-${i}`
    if (((p.startsWith('**') && p.endsWith('**')) || (p.startsWith('__') && p.endsWith('__'))) && p.length > 4) {
      return <strong key={k}>{renderInline(p.slice(2, -2), k, depth + 1)}</strong>
    }
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) {
      return <span key={k} className="inline-term">{p.slice(1, -1)}</span>
    }
    if (((p.startsWith('*') && p.endsWith('*')) || (p.startsWith('_') && p.endsWith('_'))) && p.length > 2) {
      return <em key={k}>{renderInline(p.slice(1, -1), k, depth + 1)}</em>
    }
    return p
  })
}

export function RichInline({ text }: { text: string }) {
  return <>{renderInline(text)}</>
}

/** Animated crystal ball & orbiting magic orbs loader with cycling wording and elapsed timer. Respects reduced motion. */
export function ArcaneLoader({
  phrases,
  subtitle,
  prefix,
  statusNote,
  action,
  compact = false,
  className = ''
}: {
  phrases: string[]
  subtitle?: string
  prefix?: string
  statusNote?: string
  action?: ReactNode
  compact?: boolean
  className?: string
}) {
  const [idx, setIdx] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    if (phrases.length <= 1) return
    const id = window.setInterval(() => setIdx((n) => (n + 1) % phrases.length), 3600)
    return () => window.clearInterval(id)
  }, [phrases.length])
  const current = phrases[idx % phrases.length] ?? 'Consulting the arcana…'
  const fmtElapsed = elapsed >= 60 ? `${Math.floor(elapsed / 60)}m ${String(elapsed % 60).padStart(2, '0')}s` : `${elapsed}s`
  return (
    <div
      role="status"
      aria-live="polite"
      className={`arcane-panel ${compact ? 'arcane-panel-compact' : ''} flex items-center gap-3.5 flex-wrap sm:flex-nowrap ${className}`}
    >
      <div className={`arcane-orb-stage ${compact ? 'arcane-orb-stage-sm' : ''}`} aria-hidden="true">
        <span className="arcane-orb-halo" />
        <span className="arcane-orb-ring" />
        <span className="arcane-orb-core" />
        <span className="arcane-mote arcane-mote-a" />
        <span className="arcane-mote arcane-mote-b" />
        <span className="arcane-mote arcane-mote-c" />
      </div>
      <div className="min-w-0 flex-1 text-left">
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <div key={current} className={`arcane-phrase font-medium ${compact ? 'text-sm' : 'text-[15px]'} text-[var(--gold)]`}>
            {prefix && <span className="muted font-normal">{prefix}</span>}
            {current}
          </div>
          {!compact && elapsed > 0 && <span className="muted text-xs tabular-nums shrink-0">{fmtElapsed}</span>}
        </div>
        {(statusNote || subtitle) && (
          <div className={`text-xs mt-0.5 leading-snug ${statusNote ? 'text-[var(--accent)]' : 'muted'}`}>
            {statusNote || subtitle}
          </div>
        )}
        <div className="arcane-bar" aria-hidden="true" />
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

/** Minimal, safe Markdown renderer (headings, lists, bold, italics, highlighted terms). No HTML injection. */
export function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = []; let list: string[] = []
  const flush = () => { if (list.length) { out.push(<ul key={'u' + out.length}>{list.map((l, i) => <li key={i}>{renderInline(l, 'l' + i)}</li>)}</ul>); list = [] } }
  text.split('\n').forEach((l, i) => {
    if (/^\s*[-*] /.test(l)) { list.push(l.replace(/^\s*[-*] /, '')); return }
    flush()
    const h = /^(#{1,3}) (.*)/.exec(l)
    if (h) out.push(h[1].length === 1 ? <h1 key={i}>{renderInline(h[2], 'h' + i)}</h1> : h[1].length === 2 ? <h2 key={i}>{renderInline(h[2], 'h' + i)}</h2> : <h3 key={i}>{renderInline(h[2], 'h' + i)}</h3>)
    else if (l.trim()) out.push(<p key={i}>{renderInline(l, 'p' + i)}</p>)
  })
  flush()
  return <div className="prose-lite">{out}</div>
}
