import type { Card, InterpretationContent, Spread } from './schemas'
import type { ReadingRecord } from './types'

export type PdfTemplate = 'parchment' | 'celestial' | 'botanical' | 'minimal'

export interface PdfCardThumb {
  position: string
  name: string
  reversed: boolean
  dataUri: string
}

export interface PdfMeta {
  template?: PdfTemplate
  spreadName?: string
  date?: string
  readingType?: string
  thumbnails?: PdfCardThumb[]
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface ReadingExportExtras {
  notes?: string
  journalEntries?: { title: string; body: string }[]
  followUps?: { role: 'user' | 'assistant'; content: string; createdAt?: number }[]
}

export function readingToMarkdown(
  r: ReadingRecord,
  spread: Spread,
  cards: Map<string, Card>,
  c: InterpretationContent,
  badge: 'Rules' | 'AI',
  extras: ReadingExportExtras = {}
): string {
  const out: string[] = [`# ${spread.name}`, '', `*${new Date(r.createdAt).toLocaleString()} · ${r.depth} depth · ${badge} reading*`, '']
  if (r.question) out.push(`**Question:** ${r.question}`, '')
  out.push('## Cards', '')
  for (const d of r.cards) out.push(`- **${spread.positions[d.positionIndex]?.label ?? `Position ${d.positionIndex + 1}`}:** ${cards.get(d.cardId)?.name ?? d.cardId}${d.isReversed ? ' (reversed)' : ''}`)
  out.push('', '## Overall message', '', c.overall, '')
  if (c.notice) out.push(`> ${c.notice}`, '')
  if (c.tendency) out.push(`**Tendency:** ${c.tendency.label}. ${c.tendency.reasoning}`, '')
  out.push('## Card by card', '')
  for (const p of c.perCard) {
    const card = cards.get(p.cardId)
    const drawn = r.cards.find((d) => d.cardId === p.cardId)
    const cardTag = card ? ` — ${card.name}${drawn?.isReversed ? ' (reversed)' : ''}` : ''
    out.push(`### ${p.position}${cardTag}`, '', p.text, '')
  }
  const section = (title: string, items: string[]) => { if (items.length) out.push(`## ${title}`, '', ...items.map((i) => `- ${i}`), '') }
  section('How the cards relate', c.relationships); section('Opportunities', c.opportunities); section('Challenges', c.challenges)
  section('Suggested actions', c.actions); section('Reflection questions', c.reflectionQuestions)
  const noteText = (extras.notes ?? r.notes ?? '').trim()
  const linked = (extras.journalEntries ?? []).filter((e) => e.body.trim() || e.title.trim())
  if (noteText || linked.length) {
    out.push('## Your comments & notes', '')
    if (noteText) {
      for (const para of noteText.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)) out.push(para, '')
    }
    for (const j of linked) {
      if (j.title.trim()) out.push(`### ${j.title.trim()}`, '')
      if (j.body.trim()) out.push(j.body.trim(), '')
    }
  }
  const followUps = extras.followUps ?? []
  if (followUps.length) {
    out.push('## Follow-up questions & answers', '')
    for (const m of followUps) {
      const speaker = m.role === 'user' ? 'You' : 'Reader'
      const when = m.createdAt ? ` *(${new Date(m.createdAt).toLocaleString()})*` : ''
      out.push(`**${speaker}:**${when} ${m.content.trim()}`, '')
    }
  }
  out.push('---', '*For reflection and entertainment. Not medical, legal, financial or mental-health advice.*')
  return out.join('\n')
}

const PDF_THEMES: Record<PdfTemplate, { bg: string; surface: string; ink: string; muted: string; accent: string; border: string; frame: string; quoteBg: string }> = {
  parchment: {
    bg: '#faf5ea',
    surface: '#fffdf8',
    ink: '#2a1f3d',
    muted: '#6e5c4a',
    accent: '#9a6b19',
    border: '#d6be8c',
    frame: 'double #c49f54',
    quoteBg: '#f4ebda'
  },
  celestial: {
    bg: '#161028',
    surface: '#21183b',
    ink: '#f2eaff',
    muted: '#b8a9d6',
    accent: '#f5d78e',
    border: '#463573',
    frame: 'double #b8984e',
    quoteBg: '#2a2049'
  },
  botanical: {
    bg: '#f2f5ee',
    surface: '#fbfcf9',
    ink: '#233329',
    muted: '#5d6e60',
    accent: '#8a6b2f',
    border: '#c3d0be',
    frame: 'double #8ca086',
    quoteBg: '#e7ede3'
  },
  minimal: {
    bg: '#ffffff',
    surface: '#ffffff',
    ink: '#1f1b24',
    muted: '#666070',
    accent: '#7a5912',
    border: '#dfd8ca',
    frame: 'solid #dfd8ca',
    quoteBg: '#f7f5f0'
  }
}

const SAFE_DATA_URI = /^data:image\/(svg\+xml|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

/** Self-contained tarot-styled printable HTML (no scripts, no remote content) used for PDF export. */
export function readingToHtml(md: string, meta: PdfMeta = {}): string {
  const tpl: PdfTemplate = meta.template && meta.template in PDF_THEMES ? meta.template : 'parchment'
  const t = PDF_THEMES[tpl]
  const lines = md.split('\n')
  const body: string[] = []
  let list = false
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
      .replace(/`([^`\n]+)`/g, '<span class="term">$1</span>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
      .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '<em>$1</em>')

  for (const l of lines) {
    if (list && !l.startsWith('- ')) { body.push('</ul>'); list = false }
    if (l.startsWith('### ')) body.push(`<h3>${inline(l.slice(4))}</h3>`)
    else if (l.startsWith('## ')) body.push(`<h2><span>✦</span> ${inline(l.slice(3))}</h2>`)
    else if (l.startsWith('# ')) body.push(`<h1>${inline(l.slice(2))}</h1>`)
    else if (l.startsWith('- ')) { if (!list) { body.push('<ul>'); list = true } body.push(`<li>${inline(l.slice(2))}</li>`) }
    else if (l.startsWith('> ')) body.push(`<blockquote>${inline(l.slice(2))}</blockquote>`)
    else if (l === '---') body.push('<div class="ornament">✦ &nbsp; · &nbsp; ☽ &nbsp; · &nbsp; ✦</div>')
    else if (l.trim()) body.push(`<p>${inline(l)}</p>`)
  }
  if (list) body.push('</ul>')

  const headLeft = esc(meta.spreadName ? `Tarot Desktop · ${meta.spreadName}` : 'Tarot Desktop')
  const headRight = esc([meta.readingType, meta.date].filter(Boolean).join(' · ') || 'Personal Reading')
  const footerDate = esc(meta.date || new Date().toLocaleDateString())
  const footerType = esc(meta.readingType || 'Tarot Reading')

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>
  @page {
    size: A4;
    margin: 7mm 7mm 7mm 7mm;
    background: ${t.bg};
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${t.bg};
    color: ${t.ink};
    font: 13px/1.55 Georgia, "Times New Roman", "Tamil Sangam MN", "Noto Sans Tamil", "Nirmala UI", "Latha", serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet {
    background: ${t.surface};
    border: 3px ${t.frame};
    border-radius: 8px;
    padding: 16px 20px 14px;
    width: 100%;
    margin: 0 auto;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 10.5px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: ${t.accent};
    border-bottom: 1px solid ${t.border};
    padding-bottom: 8px;
    margin-bottom: 14px;
  }
  .doc-header .brand { font-weight: 700; }
  .doc-header .meta { color: ${t.muted}; font-weight: 400; text-transform: none; letter-spacing: 0.02em; }
  h1 {
    font-size: 28px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-align: center;
    color: ${t.accent};
    margin: 6px 0 6px;
  }
  h1 + p {
    text-align: center;
    color: ${t.muted};
    font-size: 12.5px;
    margin-top: 0;
    margin-bottom: 16px;
  }
  h2 {
    font-size: 16.5px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: ${t.accent};
    border-bottom: 1px solid ${t.border};
    padding-bottom: 4px;
    margin: 22px 0 10px;
    break-after: avoid;
  }
  h2 span { font-size: 12px; margin-right: 4px; opacity: 0.85; }
  h3 {
    font-size: 14.5px;
    color: ${t.accent};
    margin: 14px 0 4px;
    break-after: avoid;
  }
  p { margin: 0 0 10px; }
  ul { margin: 6px 0 12px; padding-left: 20px; }
  li { margin: 4px 0; }
  blockquote {
    border-left: 3px solid ${t.accent};
    background: ${t.quoteBg};
    margin: 12px 0;
    padding: 10px 14px;
    border-radius: 0 6px 6px 0;
    color: ${t.muted};
  }
  .ornament {
    text-align: center;
    color: ${t.accent};
    font-size: 13px;
    letter-spacing: 0.2em;
    margin: 22px 0 10px;
    opacity: 0.85;
  }
  .doc-footer {
    margin-top: 16px;
    padding-top: 8px;
    border-top: 1px solid ${t.border};
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 10px;
    color: ${t.muted};
    letter-spacing: 0.03em;
  }
  .doc-footer .accent { color: ${t.accent}; }
  .thumb-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
    margin: 10px 0 16px;
    break-inside: avoid;
  }
  .thumb {
    width: 68px;
    text-align: center;
    font-size: 9px;
    line-height: 1.25;
    color: ${t.muted};
  }
  .thumb img {
    width: 62px;
    height: auto;
    border-radius: 5px;
    border: 1px solid ${t.border};
    display: block;
    margin: 0 auto 3px;
  }
  .thumb img.rev { transform: rotate(180deg); }
  .thumb strong { display: block; color: ${t.ink}; font-weight: 600; font-size: 9px; }
  .term { color: ${t.accent}; background: ${t.quoteBg}; border-radius: 4px; padding: 0 4px; font-weight: 500; }
</style>
</head>
<body>
  <div class="sheet">
    <header class="doc-header">
      <span class="brand">✦ ${headLeft}</span>
      <span class="meta">${headRight}</span>
    </header>
    ${meta.thumbnails && meta.thumbnails.length > 0 ? `<div class="thumb-row">${meta.thumbnails.filter((th) => SAFE_DATA_URI.test(th.dataUri)).map((th) => `<div class="thumb"><img class="${th.reversed ? 'rev' : ''}" src="${th.dataUri}" alt="${esc(th.name)}"><strong>${esc(th.name)}${th.reversed ? ' ↺' : ''}</strong><span>${esc(th.position)}</span></div>`).join('')}</div>` : ''}
    <main>
      ${body.join('\n      ')}
    </main>
    <footer class="doc-footer">
      <span>${footerType} · ${footerDate}</span>
      <span class="accent">✦ Tarot Desktop</span>
    </footer>
  </div>
</body>
</html>`
}
