import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { IPC, type Channel, type In, type Reply, type CreateReadingResult } from '@shared/ipc'
import { templateReading } from '@shared/engine/reader'
import { readingToMarkdown, readingToHtml, type PdfCardThumb, type PdfTemplate } from '@shared/export'
import { DISCLAIMER } from '@shared/engine/safety'
import type { ProfileManager } from '../services/profiles'
import type { DeckService } from '../services/decks'
import { ModelManager, detectHardware, memoryCheck } from '../services/models'
import { AiReader } from '../services/ai/aiReader'
import { backupCurrentProfile, restoreProfile } from '../services/backup'
import type { AiConnection } from '../services/ai/connection'
import { OllamaClient, validateOllamaUrl, pickModel } from '../services/ai/ollama'
import { OpenAiClient, validateOpenAiUrl, pickOpenAiModel } from '../services/ai/openaiCompat'
import type { ImageFetcher, PoolSpec } from '../services/imageFetcher'
import { renderArtCredits } from '@shared/credits'
import { totalmem } from 'node:os'
import type { AiLanguage, AiStyle, PromptCard } from '../services/ai/prompt'
import { sniffImage } from '../services/imageSafety'

export interface Deps {
  pm: ProfileManager
  decks: DeckService
  models: ModelManager
  ai: AiReader
  aiConn: AiConnection
  fetcher: ImageFetcher
  emit: (event: 'ai:token' | 'ai:done' | 'model:progress' | 'decks:progress', payload: unknown) => void
  /** Native dialogs and PDF rendering live in main.ts; the renderer never supplies file paths. */
  ui: {
    saveFile(defaultName: string, filters: { name: string; extensions: string[] }[]): Promise<string | null>
    openFile(filters: { name: string; extensions: string[] }[]): Promise<string | null>
    openImage(): Promise<string | null>
    htmlToPdf(html: string): Promise<Buffer>
  }
  appVersion: string
  credits: () => { art: string; data: string }
}

type Handler<C extends Channel> = (input: In<C>) => unknown | Promise<unknown>
export type HandlerMap = { [C in Channel]: Handler<C> }

/** Free-licensed art only (public domain or Creative Commons on Wikimedia Commons). Commercial erotic tarot decks are not scraped. */
const POOL_PRESETS: Record<'kamasutra' | 'shunga' | 'erotic-art', PoolSpec> = {
  kamasutra: { name: 'Kama Sutra (web art)', adult: true, caption: true, queries: ['Kama Sutra miniature painting', 'Kamasutra Indian miniature couple', 'Khajuraho sculpture lovers', 'Rajasthani miniature lovers', 'Mughal miniature lovers'] },
  shunga: { name: 'Shunga prints (web art)', adult: true, caption: true, queries: ['shunga woodblock print', 'shunga Hokusai', 'shunga Utamaro', 'ukiyo-e erotic print couple'] },
  'erotic-art': { name: 'Classical erotic art (web)', adult: true, caption: true, queries: ['erotic art painting nude lovers', 'classical erotic painting', 'art nouveau lovers embrace', 'romantic nude couple painting public domain'] }
}

export function createHandlers(d: Deps): HandlerMap {
  let fetchAbort: AbortController | null = null
  const S = () => d.pm.requireSession()
  const cardOf = (id: string) => {
    const c = d.pm.content.cardById.get(id)
    if (!c) throw new Error('Unknown card')
    return c
  }

  function promptCards(readingId: string): { cards: PromptCard[]; spreadName: string; mode: string; question: string; depth: 'quick' | 'standard' | 'deep'; summary: string } {
    const s = S(); const r = s.getReading(readingId)
    if (!r || !['revealed', 'interpreted', 'saved'].includes(r.state)) throw new Error('Reveal all cards first')
    const spread = s.getSpreadFor(readingId)
    const cards: PromptCard[] = r.cards.map((c) => ({ position: spread.positions[c.positionIndex].label, positionDescription: spread.positions[c.positionIndex].description, card: cardOf(c.cardId), reversed: c.isReversed }))
    const t = templateReading({ seed: readingId, mode: r.mode, question: r.question, depth: r.depth, spread, draw: cards.map((c) => ({ card: c.card, reversed: c.reversed, position: c.position })), combos: d.pm.content.combos })
    return { cards, spreadName: spread.name, mode: r.mode, question: r.question, depth: r.depth, summary: `${t.overall} ${t.perCard.map((p) => p.text).join(' ')}` }
  }
  const readingText = (readingId: string) => { const p = promptCards(readingId); return `${p.spreadName}. Question: ${p.question || 'none'}. ` + p.cards.map((c) => `${c.position}: ${c.card.name}${c.reversed ? ' (reversed)' : ''}`).join('; ') }

  const h: HandlerMap = {
    'profiles:list': () => d.pm.list(),
    'profiles:current': () => { const c = d.pm.current; return c ? d.pm.list().find((p) => p.id === c.profileId) ?? null : null },
    'profiles:create': (i) => d.pm.create(i),
    'profiles:update': ({ id, ...rest }) => d.pm.update(id, rest),
    'profiles:open': ({ id, pin }) => {
      d.ai.cancelAll() // cancel running jobs and drop chat context before data changes hands
      d.pm.open(id, pin)
      return d.pm.list().find((p) => p.id === id) ?? null
    },
    'profiles:close': () => { d.ai.cancelAll(); d.pm.closeCurrent() },
    'profiles:delete': ({ id, pin }) => { if (d.pm.current?.profileId === id) d.ai.cancelAll(); return d.pm.delete(id, pin) },
    'profiles:undoDelete': ({ id }) => d.pm.undoDelete(id),

    'catalog:cards': () => d.pm.content.cards,
    'catalog:spreads': () => S().listSpreads(),
    'catalog:decks': () => d.decks.list(),

    'settings:get': () => ({ ...S().getSettings() }),
    'settings:set': ({ key, value }) => {
      const sess = S(); sess.setSetting(key, value)
      if (key === 'adult_enabled' && value !== 'true' && !d.decks.list().some((x) => x.id === sess.getSettings().deck_id)) sess.setSetting('deck_id', 'arcana-original') // an adult deck was in use
      return { ...sess.getSettings() }
    },

    'readings:create': (i): CreateReadingResult => S().createReading(i),
    'readings:get': ({ id }) => S().getReading(id),
    'readings:spread': ({ id }) => S().getSpreadFor(id),
    'readings:shuffle': ({ id }) => S().shuffle(id),
    'readings:pick': ({ id, index }) => S().pick(id, index),
    'readings:reveal': ({ id }) => S().reveal(id),
    'readings:revealAll': ({ id }) => S().revealAll(id),
    'readings:interpret': ({ id, depth }) => S().interpret(id, depth),
    'readings:save': ({ id }) => S().save(id),
    'readings:remove': ({ id }) => S().deleteReading(id),
    'readings:list': () => S().listReadings(),
    'readings:unfinished': () => S().findUnfinished(),

    'daily:get': ({ date }) => S().getDailyCard(date),
    'daily:list': () => S().listDailyCards(),
    'daily:getReflection': ({ date }) => S().getDailyReflection(date),
    'daily:saveReflection': (i) => S().saveDailyReflection(i),
    'daily:doneSummaries': () => S().listDoneSummaries(),
    'daily:markSummaryDone': ({ period, key, journalId }) => S().markSummaryDone(period, key, journalId),
    'daily:purgeMonth': ({ ym }) => S().purgeDailyMonth(ym),
    'favorites:list': () => S().listFavorites(),
    'favorites:toggle': ({ cardId }) => S().toggleFavorite(cardId),
    'favorites:note': ({ cardId, note }) => S().setCardNote(cardId, note),
    'journal:list': (i) => S().listJournal(i),
    'journal:create': (i) => S().createJournal(i),
    'journal:update': ({ id, ...rest }) => S().updateJournal(id, rest),
    'journal:remove': ({ id }) => S().deleteJournal(id),
    'spreads:createCustom': (i) => S().createCustomSpread(i),
    'spreads:removeCustom': ({ id }) => S().deleteCustomSpread(id),
    'insights:get': ({ today }) => S().getInsights(today),

    'export:markdown': async ({ id }) => {
      const s = S(); const r = s.getReading(id); if (!r?.interpretation) throw new Error('Nothing to export yet')
      const md = readingToMarkdown(r, s.getSpreadFor(id), d.pm.content.cardById, r.interpretation.content, r.interpretation.source === 'ai' ? 'AI' : 'Rules')
      const path = await d.ui.saveFile(`tarot-reading-${new Date(r.createdAt).toISOString().slice(0, 10)}.md`, [{ name: 'Markdown', extensions: ['md'] }])
      if (!path) return false
      writeFileSync(path, md, 'utf8'); return true
    },
    'export:pdf': async ({ id }) => {
      const s = S(); const r = s.getReading(id); if (!r?.interpretation) throw new Error('Nothing to export yet')
      const spread = s.getSpreadFor(id)
      const badge = r.interpretation.source === 'ai' ? 'AI' : 'Rules'
      const md = readingToMarkdown(r, spread, d.pm.content.cardById, r.interpretation.content, badge)
      const template = (s.getSettings().pdf_template || 'parchment') as PdfTemplate
      const wantThumbs = s.getSettings().pdf_thumbnails !== 'false'
      const thumbnails: PdfCardThumb[] = []
      if (wantThumbs && r.cards.length <= 12) {
        for (const c of r.cards) {
          const hit = d.decks.resolve(r.deckId || s.getSettings().deck_id || 'arcana-original', c.cardId)
          if (!hit) continue
          try {
            const bytes = readFileSync(hit.path)
            if (bytes.byteLength > 250_000) continue
            const sniffed = sniffImage(bytes)
            if (!sniffed) continue
            const mime = sniffed === 'svg' ? 'image/svg+xml' : sniffed === 'jpg' ? 'image/jpeg' : `image/${sniffed}`
            thumbnails.push({
              position: spread.positions[c.positionIndex]?.label ?? `Pos ${c.positionIndex + 1}`,
              name: d.pm.content.cardById.get(c.cardId)?.name ?? c.cardId,
              reversed: c.isReversed,
              dataUri: `data:${mime};base64,${bytes.toString('base64')}`
            })
          } catch { /* skip unreadable thumb */ }
        }
      }
      const path = await d.ui.saveFile(`tarot-reading-${new Date(r.createdAt).toISOString().slice(0, 10)}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }])
      if (!path) return false
      const html = readingToHtml(md, {
        template,
        spreadName: spread.name,
        date: new Date(r.createdAt).toLocaleString(),
        readingType: `${spread.name} · ${badge} (${r.depth})`,
        thumbnails
      })
      writeFileSync(path, await d.ui.htmlToPdf(html)); return true
    },
    'export:backup': async () => {
      S()
      const path = await d.ui.saveFile(`tarot-profile-backup-${new Date().toISOString().slice(0, 10)}.zip`, [{ name: 'Backup', extensions: ['zip'] }])
      if (!path) return false
      await backupCurrentProfile(d.pm, path, d.appVersion); return true
    },
    'export:restore': async () => {
      const path = await d.ui.openFile([{ name: 'Backup', extensions: ['zip'] }])
      return path ? restoreProfile(d.pm, path) : null
    },

    'ai:status': async () => {
      const r = await d.aiConn.resolve()
      const [oll, oai] = await Promise.all([d.aiConn.detect(), d.aiConn.detectOpenAi()])
      const cloudConfigured = d.aiConn.get().cloudProfiles.length > 0
      return { ready: !!r.ref, label: r.label, via: r.via, note: r.note, loaded: d.ai.loadedModel !== null, selected: d.models.selected(), enabled: d.pm.current?.getSettings().ai_enabled === 'true', ollamaReachable: oll.reachable, openaiReachable: oai.reachable, cloudConfigured }
    },
    'ai:models': () => d.models.list(),
    'ai:hardware': () => detectHardware(),
    'ai:getSettings': () => d.models.getSettings(),
    'ai:setSettings': (i) => d.models.setSettings(i),
    'ai:download': async (i) => d.models.download(i, (done, total) => d.emit('model:progress', { fileName: i.fileName, done, total })),
    'ai:cancelDownload': ({ fileName }) => d.models.cancelDownload(fileName),
    'ai:importLocal': async () => { const p = await d.ui.openFile([{ name: 'GGUF model', extensions: ['gguf'] }]); return p ? d.models.importLocal(p) : null },
    'ai:select': async ({ fileName }) => { if (d.ai.loadedModel) await d.ai.unload(); d.models.select(fileName) },
    'ai:remove': async ({ fileName }) => { if (d.ai.loadedModel) await d.ai.unload(); d.models.remove(fileName) },
    'ai:memoryCheck': ({ fileName }) => { const m = d.models.list().find((x) => x.fileName === fileName); return m?.sizeBytes ? memoryCheck(m.sizeBytes) : { ok: true, message: 'Size unknown.' } },
    'ai:generate': async ({ readingId }) => {
      const session = S(); const jobId = randomUUID()
      const p = promptCards(readingId)
      const resolved = await d.aiConn.resolve(); const modelPath = resolved.ref; const modelId = resolved.label || null
      const style = (session.getSettings().ai_style || 'warm') as AiStyle
      const language = (session.getSettings().ai_language === 'ta' ? 'ta' : 'en') as AiLanguage
      void d.ai.generateReading({ jobId, modelPath, question: p.question, spreadName: p.spreadName, mode: p.mode, style, language, depth: p.depth, cards: p.cards, templateSummary: p.summary, allCards: d.pm.content.cards, onToken: (text) => d.emit('ai:token', { jobId, readingId, text }) })
        .then((out) => {
          if (session.isClosed) return // profile switched mid-job: discard
          if (out.source === 'ai') {
            session.storeInterpretation(readingId, { source: 'ai', modelId, depth: p.depth, promptVersion: out.promptVersion, content: out.content })
            const cur = session.getReading(readingId)
            if (cur && cur.state !== 'saved') session.save(readingId)
            d.emit('ai:done', { jobId, readingId, source: 'ai' })
          }
          else d.emit('ai:done', { jobId, readingId, source: 'rules', reason: out.reason })
        })
      return { jobId }
    },
    'ai:translate': async ({ readingId, language }) => {
      const session = S()
      const jobId = randomUUID()
      const rec = session.getReading(readingId)
      if (!rec?.interpretation?.content) throw new Error('No interpretation to translate yet')
      const resolved = await d.aiConn.resolve()
      const modelPath = resolved.ref
      const modelId = resolved.label || null
      const sourceContent = rec.interpretation.content
      void d.ai
        .translateReading({
          jobId,
          modelPath,
          content: sourceContent,
          targetLanguage: language,
          allCards: d.pm.content.cards,
          onToken: (text) => d.emit('ai:token', { jobId, readingId, text })
        })
        .then((out) => {
          if (session.isClosed) return
          if (out.source === 'ai') {
            session.storeInterpretation(readingId, {
              source: 'ai',
              modelId,
              depth: rec.depth,
              promptVersion: out.promptVersion,
              content: out.content
            })
            const cur = session.getReading(readingId)
            if (cur && cur.state !== 'saved') session.save(readingId)
            d.emit('ai:done', { jobId, readingId, source: 'ai', action: 'translate', language })
          } else {
            d.emit('ai:done', { jobId, readingId, source: 'rules', action: 'translate', language, reason: out.reason })
          }
        })
      return { jobId }
    },
    'ai:cancel': () => d.ai.cancelAll(),
    'ai:unload': () => d.ai.unload(),
    'ai:followUp': async ({ readingId, message }) => {
      const session = S(); const jobId = randomUUID()
      const history = session.listMessages(readingId, 6)
      const language = (session.getSettings().ai_language === 'ta' ? 'ta' : 'en') as AiLanguage
      const out = await d.ai.followUp({ jobId, modelPath: (await d.aiConn.resolve()).ref, reading: readingText(readingId), history, message, language, onToken: (text) => d.emit('ai:token', { jobId, readingId, text }) })
      if (session.isClosed) return { ok: false as const, reason: 'profile changed' }
      if (!out.ok) return out.reason === 'distress'
        ? { ok: false as const, reason: 'distress', message: 'It sounds like things may be heavy right now. Please consider reaching out to someone you trust or a local support service. The reading chat is paused.' }
        : { ok: false as const, reason: out.reason }
      session.addMessage(readingId, 'user', message); session.addMessage(readingId, 'assistant', out.text)
      return out
    },
    'ai:daily': async ({ cardId, isReversed, date }) => {
      const session = S()
      const jobId = randomUUID()
      const card = cardOf(cardId)
      const resolved = await d.aiConn.resolve()
      const language = (session.getSettings().ai_language === 'ta' ? 'ta' : 'en') as AiLanguage
      const out = await d.ai.generateDaily({
        jobId,
        modelPath: resolved.ref,
        card,
        isReversed,
        date,
        language,
        onToken: (text) => d.emit('ai:token', { jobId, readingId: `daily:${date}`, text })
      })
      if (session.isClosed) return { ok: false as const, reason: 'profile changed' }
      return out
    },
    'ai:periodSummary': async ({ period, label, cards }) => {
      const session = S()
      const jobId = randomUUID()
      const resolved = await d.aiConn.resolve()
      const mapped = cards.map((c) => ({ date: c.date, card: cardOf(c.cardId), isReversed: c.isReversed }))
      const language = (session.getSettings().ai_language === 'ta' ? 'ta' : 'en') as AiLanguage
      const out = await d.ai.generatePeriodSummary({
        jobId,
        modelPath: resolved.ref,
        period,
        label,
        cards: mapped,
        language,
        onToken: (text) => d.emit('ai:token', { jobId, readingId: `summary:${period}:${label}`, text })
      })
      if (session.isClosed) return { ok: false as const, reason: 'profile changed' }
      return out
    },
    'ai:messages': ({ readingId }) => S().listMessages(readingId),
    'ai:connGet': () => d.aiConn.publicConfig(),
    'ai:connSet': async (i) => {
      await d.ai.unload()
      return d.aiConn.publicConfig(d.aiConn.set(i))
    },
    'ai:cloudSave': async (i) => {
      await d.ai.unload()
      return d.aiConn.publicConfig(d.aiConn.saveCloudProfile(i))
    },
    'ai:cloudDelete': async ({ id }) => {
      await d.ai.unload()
      return d.aiConn.publicConfig(d.aiConn.deleteCloudProfile(id))
    },
    'ai:cloudTest': async (i) => d.aiConn.testCloud(i),
    'ai:connDetect': async ({ kind, url, apiKey, allowRemote }) => {
      if (kind === 'openai') {
        if (url === undefined) return d.aiConn.detectOpenAi(true)
        const cur = d.aiConn.get()
        const base = validateOpenAiUrl(url, allowRemote ?? cur.allowRemote)
        try {
          const cl = new OpenAiClient(base, apiKey !== undefined && apiKey !== null && apiKey !== '' ? apiKey : cur.openaiApiKey)
          const models = await cl.models()
          return { reachable: true, version: null, models, suggested: pickOpenAiModel(models) }
        } catch (e) {
          return { reachable: false, version: null, models: [], suggested: null, error: e instanceof Error ? e.message : 'failed' }
        }
      }
      if (url === undefined) return d.aiConn.detect(true)
      // Test an address before saving it.
      const cur = d.aiConn.get(); const base = validateOllamaUrl(url, allowRemote ?? cur.allowRemote)
      try { const cl = new OllamaClient(base); const version = await cl.version(); if (!version) return { reachable: false, version: null, models: [], suggested: null }
        const models = await cl.models(); return { reachable: true, version, models, suggested: pickModel(models, totalmem()) } }
      catch (e) { return { reachable: false, version: null, models: [], suggested: null, error: e instanceof Error ? e.message : 'failed' } }
    },

    'decks:cards': ({ deckId }) => d.decks.cardStatus(deckId),
    'decks:clone': ({ sourceId, name }) => d.decks.clone(sourceId, name),
    'decks:rename': ({ id, name }) => d.decks.rename(id, name),
    'decks:delete': ({ id }) => { d.decks.delete(id); const s = d.pm.current; if (s?.getSettings().deck_id === id) s.setSetting('deck_id', 'arcana-original') },
    'decks:setImage': async ({ deckId, cardId }) => { const p = await d.ui.openImage(); if (!p) return false; d.decks.setImageFromPath(deckId, cardId, p); return true },
    'decks:reset': ({ deckId, cardId }) => d.decks.resetCard(deckId, cardId),
    'decks:fetchMissing': async ({ deckId }) => {
      fetchAbort?.abort(); const ac = (fetchAbort = new AbortController())
      const names = new Map(d.pm.content.cards.map((c) => [c.id, c.name]))
      try { return await d.fetcher.fillMissing(deckId, (done, total, cardId) => d.emit('decks:progress', { done, total, cardId }), names, ac.signal) } finally { if (fetchAbort === ac) fetchAbort = null }
    },
    'decks:fetchCard': async ({ deckId, cardId }) => ({ deckId: (await d.fetcher.fetchOne(deckId, cardId, cardOf(cardId).name)).deckId }),
    'decks:cancelFetch': () => { fetchAbort?.abort() },
    'decks:buildPool': async ({ preset }) => {
      if (!S().adultEnabled) throw new Error('Turn on adult content (18+) in Settings first')
      const spec = POOL_PRESETS[preset]
      fetchAbort?.abort(); const ac = (fetchAbort = new AbortController())
      try { return await d.fetcher.buildPooledDeck(spec, d.pm.content.cards.map((c) => ({ id: c.id, name: c.name })), (done, total) => d.emit('decks:progress', { done, total, cardId: '' }), ac.signal) } finally { if (fetchAbort === ac) fetchAbort = null }
    },
    'about:credits': () => ({ ...d.credits(), art: d.credits().art + '\n\n## Your decks\n\n' + renderArtCredits(d.decks.list().filter((x) => x.userDeck).map((x) => ({ ...d.decks.manifestForCredits(x.id) }))), disclaimer: DISCLAIMER })
  }
  return h
}

/** Validates input with Zod, runs the handler, and converts errors into a plain Reply (never leaks stacks). */
export async function dispatch(handlers: HandlerMap, channel: string, raw: unknown): Promise<Reply<unknown>> {
  if (!Object.prototype.hasOwnProperty.call(IPC, channel)) return { ok: false, error: 'Unknown channel' }
  const c = channel as Channel
  const parsed = IPC[c].safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Invalid input' }
  try { return { ok: true, data: await (handlers[c] as (i: unknown) => unknown)(parsed.data) ?? null } }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'Something went wrong' } }
}

export function loadCredits(read: (p: string) => string = (p) => readFileSync(p, 'utf8'), dir = 'docs'): { art: string; data: string } {
  const tryRead = (f: string) => { try { return read(`${dir}/${f}`) } catch { return '' } }
  return { art: tryRead('ART_CREDITS.md'), data: tryRead('DATA_CREDITS.md') }
}
