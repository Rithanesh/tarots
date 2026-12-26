/**
 * Benchmarks a local GGUF model for this app's reading task. Run on your Mac:
 *   npm run bench -- /path/to/model.gguf [runs]
 * Measures load time, tokens/sec, JSON validity and "mentions an undrawn card" rate, then appends a row to docs/BENCHMARKS.md.
 */
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import { basename } from 'node:path'
import { bundledContent } from '../electron/services/content'
import { OUTPUT_SCHEMA, SYSTEM_PROMPT, buildReadingPrompt, validateAiOutput, type PromptCard } from '../electron/services/ai/prompt'

async function main() {
  const [modelPath, runsArg] = process.argv.slice(2)
  if (!modelPath) { console.error('Usage: npm run bench -- /path/to/model.gguf [runs]'); process.exit(1) }
  const runs = Number(runsArg ?? 5)
  const { getLlama, LlamaChatSession } = await import('node-llama-cpp')
  const content = bundledContent()
  const t0 = Date.now()
  const llama = await getLlama(); const model = await llama.loadModel({ modelPath }); const context = await model.createContext({ contextSize: 4096 })
  const loadMs = Date.now() - t0
  const grammar = await llama.createGrammarForJsonSchema(OUTPUT_SCHEMA as never)
  const picks = [['the-star', false], ['four-of-swords', true], ['queen-of-cups', false]] as const
  const cards: PromptCard[] = picks.map(([id, reversed], i) => ({ position: ['Past', 'Present', 'Future'][i], positionDescription: 'a position in the spread', card: content.cardById.get(id)!, reversed }))
  const drawn = cards.map((c) => ({ cardId: c.card.id, position: c.position }))
  let ok = 0, tokens = 0, genMs = 0
  const reasons: Record<string, number> = {}
  for (let i = 0; i < runs; i++) {
    const session = new LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: SYSTEM_PROMPT })
    const start = Date.now()
    const out = await session.prompt(buildReadingPrompt({ question: 'How can I rest without guilt?', spreadName: 'Question', depth: 'standard', cards, templateSummary: 'A calm draw about restoring energy.' }), { grammar, maxTokens: 1200, temperature: 0.7 })
    genMs += Date.now() - start; tokens += model.tokenize(out).length
    const v = validateAiOutput(out, drawn, content.cards)
    if (v.ok) ok++; else reasons[v.reason] = (reasons[v.reason] ?? 0) + 1
    session.dispose()
  }
  const row = `| ${basename(modelPath)} | ${(totalmem() / 1024 ** 3).toFixed(0)} GB / ${cpus().length} cores | ${(loadMs / 1000).toFixed(1)}s | ${(tokens / (genMs / 1000)).toFixed(1)} tok/s | ${ok}/${runs} valid | ${JSON.stringify(reasons)} | ${new Date().toISOString().slice(0, 10)} |\n`
  if (!existsSync('docs/BENCHMARKS.md')) writeFileSync('docs/BENCHMARKS.md', '# Benchmarks\n\n| Model | Machine | Load | Speed | Valid output | Failure reasons | Date |\n|---|---|---|---|---|---|---|\n')
  appendFileSync('docs/BENCHMARKS.md', row)
  console.log(row)
  await model.dispose()
}
main().catch((e) => { console.error(e); process.exit(1) })
