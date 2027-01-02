import { z } from 'zod'
import type { Card, DailyCard, DeckInfo, FavoriteCard, HardwareInfo, Insights, JournalEntry, ModelInfo, ModelSettings, ProfileSummary, ReadingRecord, Spread, StoredInterpretation } from './types'
import { DepthSchema } from './schemas'
import { CLOUD_PROVIDER_IDS, type CloudProviderId } from './cloudProviders'
import { AI_LANGUAGE_IDS } from './languages'

const id = z.object({ id: z.string().min(1).max(64) })
const tags = z.array(z.string().max(40)).max(20)

/** Every renderer->main call is a named channel with a Zod-validated input. No raw SQL, no file paths from the renderer. */
export const IPC = {
  'profiles:list': z.undefined(),
  'profiles:current': z.undefined(),
  'profiles:create': z.object({ name: z.string(), avatar: z.string().max(8).optional(), description: z.string().max(200).optional(), pin: z.string().max(32).optional() }),
  'profiles:update': z.object({ id: z.string(), name: z.string().optional(), avatar: z.string().max(8).optional(), description: z.string().max(200).optional(), pin: z.string().max(32).nullable().optional(), currentPin: z.string().max(32).optional() }),
  'profiles:open': z.object({ id: z.string(), pin: z.string().max(32).optional() }),
  'profiles:close': z.undefined(),
  'profiles:delete': z.object({ id: z.string(), pin: z.string().max(32).optional() }),
  'profiles:undoDelete': id,
  'catalog:cards': z.undefined(),
  'catalog:spreads': z.undefined(),
  'catalog:decks': z.undefined(),
  'settings:get': z.undefined(),
  'settings:set': z.object({ key: z.enum(['deck_id', 'reversal_probability', 'default_depth', 'theme', 'reduced_motion', 'streak_enabled', 'ai_enabled', 'ai_style', 'ai_language', 'auto_fetch_images', 'adult_enabled', 'pdf_template', 'pdf_thumbnails']), value: z.string().max(40) }),
  'readings:create': z.object({ spreadId: z.string(), question: z.string().max(500).optional(), depth: DepthSchema.optional(), month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
  'readings:get': id, 'readings:spread': id, 'readings:shuffle': id, 'readings:reveal': id, 'readings:revealAll': id, 'readings:save': id, 'readings:remove': id,
  'readings:setNotes': z.object({ id: z.string().min(1).max(64), notes: z.string().max(10000) }),
  'readings:pick': z.object({ id: z.string(), index: z.number().int().min(0).max(200) }),
  'readings:interpret': z.object({ id: z.string(), depth: DepthSchema.optional() }),
  'readings:interpretations': id,
  'readings:list': z.undefined(), 'readings:unfinished': z.undefined(),
  'daily:get': z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  'daily:list': z.undefined(),
  'daily:getReflection': z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  'daily:saveReflection': z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), cardId: z.string().min(1).max(60), isReversed: z.boolean(), text: z.string().max(4000), source: z.string().max(20).optional() }),
  'daily:doneSummaries': z.undefined(),
  'daily:markSummaryDone': z.object({ period: z.enum(['weekly', 'monthly']), key: z.string().min(1).max(20), journalId: z.number().int().nullable().optional() }),
  'daily:purgeMonth': z.object({ ym: z.string().regex(/^\d{4}-\d{2}$/) }),
  'favorites:list': z.undefined(),
  'favorites:toggle': z.object({ cardId: z.string() }),
  'favorites:note': z.object({ cardId: z.string(), note: z.string().max(2000) }),
  'journal:list': z.object({ query: z.string().max(100).optional(), tag: z.string().max(40).optional(), readingId: z.string().optional() }),
  'journal:create': z.object({ title: z.string().max(200).optional(), body: z.string().max(50000).optional(), tags: tags.optional(), readingId: z.string().nullable().optional() }),
  'journal:update': z.object({ id: z.number().int(), title: z.string().max(200).optional(), body: z.string().max(50000).optional(), tags: tags.optional(), readingId: z.string().nullable().optional() }),
  'journal:remove': z.object({ id: z.number().int() }),
  'spreads:createCustom': z.object({ name: z.string(), description: z.string().max(300).optional(), positions: z.array(z.object({ label: z.string(), description: z.string().max(200).optional() })).min(1).max(12) }),
  'spreads:removeCustom': id,
  'insights:get': z.object({ today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ym: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
  'export:markdown': z.object({ id: z.string().min(1).max(64), interpId: z.number().int().optional() }),
  'export:pdf': z.object({ id: z.string().min(1).max(64), interpId: z.number().int().optional() }),
  'export:booklet': z.object({ ym: z.string().regex(/^\d{4}-\d{2}$/) }),
  'export:backup': z.undefined(), 'export:restore': z.undefined(),
  'ai:status': z.undefined(), 'ai:models': z.undefined(), 'ai:hardware': z.undefined(),
  'ai:getSettings': z.undefined(),
  'ai:setSettings': z.object({ threads: z.number().optional(), contextLength: z.number().optional(), temperature: z.number().optional(), maxTokens: z.number().optional(), idleUnloadMinutes: z.number().optional() }),
  'ai:download': z.object({ url: z.string().url().max(500), sha256: z.string().max(64), fileName: z.string().max(120).optional() }),
  'ai:cancelDownload': z.object({ fileName: z.string().max(120) }),
  'ai:importLocal': z.undefined(),
  'ai:select': z.object({ fileName: z.string().max(120).nullable() }),
  'ai:remove': z.object({ fileName: z.string().max(120) }),
  'ai:memoryCheck': z.object({ fileName: z.string().max(120) }),
  'ai:generate': z.object({ readingId: z.string() }),
  'ai:translate': z.object({ readingId: z.string(), language: z.enum(AI_LANGUAGE_IDS) }),
  'ai:cancel': z.undefined(),
  'ai:unload': z.undefined(),
  'ai:followUp': z.object({ readingId: z.string(), message: z.string().min(1).max(500) }),
  'ai:daily': z.object({ cardId: z.string().min(1).max(60), isReversed: z.boolean(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  'ai:periodSummary': z.object({
    period: z.enum(['weekly', 'monthly']),
    label: z.string().min(1).max(80),
    cards: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), cardId: z.string().min(1).max(60), isReversed: z.boolean() })).min(1).max(40)
  }),
  'ai:messages': z.object({ readingId: z.string() }),
  'ai:connGet': z.undefined(),
  'ai:connSet': z.object({
    provider: z.enum(['auto', 'ollama', 'openai', 'gguf', 'cloud']).optional(),
    ollamaUrl: z.string().max(200).optional(),
    ollamaModel: z.string().max(200).nullable().optional(),
    openaiUrl: z.string().max(200).optional(),
    openaiModel: z.string().max(200).nullable().optional(),
    openaiApiKey: z.string().max(200).nullable().optional(),
    allowRemote: z.boolean().optional(),
    activeCloudId: z.string().max(64).nullable().optional(),
    cloudFallback: z.boolean().optional()
  }),
  'ai:cloudSave': z.object({
    id: z.string().max(64).optional(),
    label: z.string().max(80),
    provider: z.enum(CLOUD_PROVIDER_IDS),
    baseUrl: z.string().max(300),
    model: z.string().max(200).nullable(),
    apiKey: z.string().max(400).nullable().optional(),
    makeActive: z.boolean().optional(),
    enableFallback: z.boolean().optional()
  }),
  'ai:cloudDelete': id,
  'ai:cloudTest': z.object({
    id: z.string().max(64).optional(),
    provider: z.enum(CLOUD_PROVIDER_IDS),
    baseUrl: z.string().max(300),
    apiKey: z.string().max(400).nullable().optional()
  }),
  'ai:connDetect': z.object({
    kind: z.enum(['ollama', 'openai']).optional(),
    url: z.string().max(200).optional(),
    apiKey: z.string().max(200).nullable().optional(),
    allowRemote: z.boolean().optional()
  }),
  'decks:cards': z.object({ deckId: z.string().max(80) }),
  'decks:clone': z.object({ sourceId: z.string().max(80), name: z.string().max(60) }),
  'decks:rename': z.object({ id: z.string().max(80), name: z.string().max(60) }),
  'decks:delete': z.object({ id: z.string().max(80) }),
  'decks:setImage': z.object({ deckId: z.string().max(80), cardId: z.string().max(60) }),
  'decks:reset': z.object({ deckId: z.string().max(80), cardId: z.string().max(60) }),
  'decks:fetchMissing': z.object({ deckId: z.string().max(80) }),
  'decks:fetchCard': z.object({ deckId: z.string().max(80), cardId: z.string().max(60) }),
  'decks:cancelFetch': z.undefined(),
  'decks:buildPool': z.object({ preset: z.enum(['kamasutra', 'shunga', 'erotic-art']) }),
  'about:credits': z.undefined(),
  'about:checkUpdate': z.undefined()
} as const
export type Channel = keyof typeof IPC
export type In<C extends Channel> = z.infer<(typeof IPC)[C]>

export type CreateReadingResult = { ok: true; reading: ReadingRecord } | { ok: false; crisis: true; message: string }
export type Reply<T> = { ok: true; data: T } | { ok: false; error: string }
export interface CloudProfileConfig { id: string; label: string; provider: CloudProviderId; baseUrl: string; model: string | null; hasApiKey: boolean }
export interface AiStatus { ready: boolean; label: string; via: 'ollama' | 'openai' | 'gguf' | 'cloud' | null; note?: string; loaded: boolean; selected: string | null; enabled: boolean; ollamaReachable: boolean; openaiReachable?: boolean; cloudConfigured?: boolean }
export interface OllamaDetection { reachable: boolean; version: string | null; models: { name: string; sizeBytes: number }[]; suggested: { name: string; reason: string } | null; error?: string }
export interface AiConnectionConfig { provider: 'auto' | 'ollama' | 'openai' | 'gguf' | 'cloud'; ollamaUrl: string; ollamaModel: string | null; openaiUrl: string; openaiModel: string | null; openaiApiKey: string | null; hasOpenAiApiKey?: boolean; allowRemote: boolean; cloudProfiles: CloudProfileConfig[]; activeCloudId: string | null; cloudFallback: boolean }
export interface DeckCardStatus { cardId: string; name: string; hasImage: boolean; customized: boolean; source: string }
export interface FetchSummary { deckId: string; added: string[]; failed: { cardId: string; reason: string }[]; rejected: number }
export interface ChatMessage { role: 'user' | 'assistant'; content: string; createdAt: number }
export type UpdateCheckResult = { ok: true; currentVersion: string; latestTag: string; url: string; hasUpdate: boolean; prerelease: boolean } | { ok: false; currentVersion: string; error: string }
export type ReadingListItem = ReadingRecord & { spreadName: string }

export interface Api {
  profiles: {
    list(): Promise<ProfileSummary[]>; current(): Promise<ProfileSummary | null>
    create(i: In<'profiles:create'>): Promise<ProfileSummary>; update(i: In<'profiles:update'>): Promise<ProfileSummary>
    open(i: In<'profiles:open'>): Promise<ProfileSummary | null>; close(): Promise<void>
    delete(i: In<'profiles:delete'>): Promise<{ undoUntil: number }>; undoDelete(i: In<'profiles:undoDelete'>): Promise<ProfileSummary>
  }
  catalog: { cards(): Promise<Card[]>; spreads(): Promise<Spread[]>; decks(): Promise<DeckInfo[]> }
  settings: { get(): Promise<Record<string, string>>; set(i: In<'settings:set'>): Promise<Record<string, string>> }
  readings: {
    create(i: In<'readings:create'>): Promise<CreateReadingResult>; get(i: In<'readings:get'>): Promise<ReadingRecord | null>; spread(i: In<'readings:spread'>): Promise<Spread>
    shuffle(i: In<'readings:shuffle'>): Promise<ReadingRecord>; pick(i: In<'readings:pick'>): Promise<ReadingRecord>
    reveal(i: In<'readings:reveal'>): Promise<ReadingRecord>; revealAll(i: In<'readings:revealAll'>): Promise<ReadingRecord>
    interpret(i: In<'readings:interpret'>): Promise<ReadingRecord>; interpretations(i: In<'readings:interpretations'>): Promise<StoredInterpretation[]>; save(i: In<'readings:save'>): Promise<ReadingRecord>; setNotes(i: In<'readings:setNotes'>): Promise<ReadingRecord>; remove(i: In<'readings:remove'>): Promise<void>
    list(): Promise<ReadingListItem[]>; unfinished(): Promise<ReadingRecord | null>
  }
  daily: {
    get(i: In<'daily:get'>): Promise<DailyCard>
    list(): Promise<DailyCard[]>
    getReflection(i: In<'daily:getReflection'>): Promise<{ date: string; cardId: string; isReversed: boolean; text: string; source: string } | null>
    saveReflection(i: In<'daily:saveReflection'>): Promise<void>
    doneSummaries(): Promise<{ period: 'weekly' | 'monthly'; key: string }[]>
    markSummaryDone(i: In<'daily:markSummaryDone'>): Promise<void>
    purgeMonth(i: In<'daily:purgeMonth'>): Promise<void>
  }
  favorites: { list(): Promise<FavoriteCard[]>; toggle(i: In<'favorites:toggle'>): Promise<boolean>; note(i: In<'favorites:note'>): Promise<void> }
  journal: { list(i: In<'journal:list'>): Promise<JournalEntry[]>; create(i: In<'journal:create'>): Promise<JournalEntry>; update(i: In<'journal:update'>): Promise<JournalEntry>; remove(i: In<'journal:remove'>): Promise<void> }
  spreads: { createCustom(i: In<'spreads:createCustom'>): Promise<Spread>; removeCustom(i: In<'spreads:removeCustom'>): Promise<void> }
  insights: { get(i: In<'insights:get'>): Promise<Insights> }
  export: { markdown(i: In<'export:markdown'>): Promise<boolean>; pdf(i: In<'export:pdf'>): Promise<boolean>; booklet(i: In<'export:booklet'>): Promise<boolean>; backup(): Promise<boolean>; restore(): Promise<ProfileSummary | null> }
  ai: {
    status(): Promise<AiStatus>; models(): Promise<ModelInfo[]>; hardware(): Promise<HardwareInfo>; getSettings(): Promise<ModelSettings>
    setSettings(i: In<'ai:setSettings'>): Promise<ModelSettings>; download(i: In<'ai:download'>): Promise<string>; cancelDownload(i: In<'ai:cancelDownload'>): Promise<void>
    importLocal(): Promise<string | null>; select(i: In<'ai:select'>): Promise<void>; remove(i: In<'ai:remove'>): Promise<void>
    memoryCheck(i: In<'ai:memoryCheck'>): Promise<{ ok: boolean; message: string }>
    generate(i: In<'ai:generate'>): Promise<{ jobId: string }>; translate(i: In<'ai:translate'>): Promise<{ jobId: string }>; cancel(): Promise<void>; unload(): Promise<void>
    followUp(i: In<'ai:followUp'>): Promise<{ ok: true; text: string } | { ok: false; reason: string; message?: string }>
    daily(i: In<'ai:daily'>): Promise<{ ok: true; text: string } | { ok: false; reason: string }>
    periodSummary(i: In<'ai:periodSummary'>): Promise<{ ok: true; text: string } | { ok: false; reason: string }>
    messages(i: In<'ai:messages'>): Promise<ChatMessage[]>
    connGet(): Promise<AiConnectionConfig>; connSet(i: In<'ai:connSet'>): Promise<AiConnectionConfig>; connDetect(i: In<'ai:connDetect'>): Promise<OllamaDetection>
    cloudSave(i: In<'ai:cloudSave'>): Promise<AiConnectionConfig>; cloudDelete(i: In<'ai:cloudDelete'>): Promise<AiConnectionConfig>; cloudTest(i: In<'ai:cloudTest'>): Promise<OllamaDetection>
  }
  decks: {
    cards(i: In<'decks:cards'>): Promise<DeckCardStatus[]>; clone(i: In<'decks:clone'>): Promise<DeckInfo>; rename(i: In<'decks:rename'>): Promise<void>; delete(i: In<'decks:delete'>): Promise<void>
    setImage(i: In<'decks:setImage'>): Promise<boolean>; reset(i: In<'decks:reset'>): Promise<void>
    fetchMissing(i: In<'decks:fetchMissing'>): Promise<FetchSummary>; fetchCard(i: In<'decks:fetchCard'>): Promise<{ deckId: string }>; cancelFetch(): Promise<void>
    buildPool(i: In<'decks:buildPool'>): Promise<FetchSummary & { name: string }>
  }
  about: { credits(): Promise<{ art: string; data: string; disclaimer: string }>; checkUpdate(): Promise<UpdateCheckResult> }
}

export const EVENTS = ['ai:token', 'ai:status', 'ai:done', 'model:progress', 'decks:progress', 'nav'] as const
export type EventName = (typeof EVENTS)[number]
export interface TarotBridge extends Api { on(event: EventName, cb: (payload: any) => void): () => void }
