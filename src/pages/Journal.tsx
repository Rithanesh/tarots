import { useEffect, useState } from 'react'
import type { JournalEntry } from '@shared/types'
import { api, errMsg } from '@/lib/api'
import { useApp } from '@/stores/app'
import { Field, Markdown, Modal, PageHeader } from '@/components/ui'

export function Journal() {
  const { flash, params } = useApp()
  const [entries, setEntries] = useState<JournalEntry[]>([]); const [allTags, setAllTags] = useState<string[]>([]); const [query, setQuery] = useState(''); const [tag, setTag] = useState('')
  const [edit, setEdit] = useState<JournalEntry | 'new' | null>(null); const [confirm, setConfirm] = useState<JournalEntry | null>(null)
  const load = async () => {
    try {
      const list = await api.journal.list({ query: query || undefined, tag: tag || undefined })
      setEntries(list)
      if (!query && !tag) setAllTags([...new Set(list.flatMap((e) => e.tags))].sort())
      else setAllTags((prev) => [...new Set([...prev, ...list.flatMap((e) => e.tags)])].sort())
    } catch (e) { flash(errMsg(e)) }
  }
  useEffect(() => { const t = setTimeout(() => { void load() }, 150); return () => clearTimeout(t) }, [query, tag]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.open) api.journal.list({}).then((l) => { const e = l.find((x) => x.id === Number(params.open)); if (e) setEdit(e) }).catch(() => undefined) }, [params.open])
  return (
    <div className="max-w-4xl">
      <PageHeader title="Journal"><button className="btn btn-primary" onClick={() => setEdit('new')}>＋ New entry</button></PageHeader>
      <div className="flex items-center gap-2 mb-3 flex-wrap"><input className="input !w-64" type="search" aria-label="Search journal" placeholder="Search entries…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {allTags.map((t) => <button key={t} className={`chip ${tag === t ? 'chip-on' : ''}`} aria-pressed={tag === t} onClick={() => setTag(tag === t ? '' : t)}>#{t}</button>)}</div>
      {entries.length === 0 ? <p className="muted">{query || tag ? 'No entries match.' : 'Nothing here yet. Write down what a reading stirred up.'}</p> :
        <ul className="space-y-2">{entries.map((e) => (
          <li key={e.id} className="panel"><div className="flex justify-between gap-2"><button className="text-left flex-1" onClick={() => setEdit(e)}>
            <div className="font-semibold">{e.title || 'Untitled'}</div><div className="muted text-sm">{new Date(e.updatedAt).toLocaleString()}{e.readingId && ' · linked to a reading'}</div>
            <div className="text-sm line-clamp-2 mt-1">{e.body.replace(/(^|\n)\s*(?:[#>-]+|\d+\.)\s*/g, '$1').replace(/[*_`]/g, '').slice(0, 200)}</div>
            <div className="flex gap-1 mt-1">{e.tags.map((t) => <span key={t} className="chip">#{t}</span>)}</div></button>
            <button className="btn btn-danger !py-1 self-start" onClick={() => setConfirm(e)} aria-label={`Delete entry ${e.title || 'Untitled'}`}>Delete</button></div></li>))}</ul>}
      {edit && <Editor entry={edit === 'new' ? null : edit} onClose={() => { setEdit(null); void load() }} />}
      {confirm && <Modal title="Delete entry?" onClose={() => setConfirm(null)}><p className="mb-3">This cannot be undone.</p><div className="flex justify-end gap-2"><button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
        <button className="btn btn-danger" onClick={async () => { try { await api.journal.remove({ id: confirm.id }); setConfirm(null); void load() } catch (e) { flash(errMsg(e)) } }}>Delete</button></div></Modal>}
    </div>
  )
}

function Editor({ entry, onClose }: { entry: JournalEntry | null; onClose: () => void }) {
  const flash = useApp((s) => s.flash)
  const [title, setTitle] = useState(entry?.title ?? ''); const [body, setBody] = useState(entry?.body ?? ''); const [tags, setTags] = useState(entry?.tags.join(', ') ?? ''); const [preview, setPreview] = useState(false)
  const save = async () => {
    const t = tags.split(',').map((x) => x.trim()).filter(Boolean)
    try { if (entry) await api.journal.update({ id: entry.id, title, body, tags: t }); else await api.journal.create({ title, body, tags: t }); onClose() } catch (e) { flash(errMsg(e)) }
  }
  return (
    <Modal title={entry ? 'Edit entry' : 'New entry'} onClose={onClose}>
      <Field label="Title"><input autoFocus className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></Field>
      <div className="flex justify-between items-center mb-1"><span className="text-sm muted">Entry (Markdown supported)</span><button className="btn !py-0.5 text-xs" onClick={() => setPreview(!preview)}>{preview ? 'Edit' : 'Preview'}</button></div>
      {preview ? <div className="panel mb-3 min-h-[160px]"><Markdown text={body} /></div> : <textarea className="input mb-3" rows={9} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Entry text" />}
      <Field label="Tags (comma separated)"><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
      <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></div>
    </Modal>
  )
}
