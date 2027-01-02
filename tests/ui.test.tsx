// @vitest-environment jsdom
import { describe, expect, it, vi, beforeAll, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { join } from 'node:path'
import { makeManager, tmpDir } from './helpers'
import { createHandlers, dispatch } from '../electron/ipc/handlers'
import { DeckService } from '../electron/services/decks'
import { ModelManager } from '../electron/services/models'
import { AiReader } from '../electron/services/ai/aiReader'
import { AiConnection } from '../electron/services/ai/connection'
import { ImageFetcher } from '../electron/services/imageFetcher'
import { CHANNELS } from '@shared/channels'
import { useApp } from '../src/stores/app'

const initialStore = useApp.getState()

function installBridge() {
  useApp.setState({ ...initialStore, ready: false }, true)
  const { pm } = makeManager()
  const listeners = new Map<string, Set<(p: any) => void>>()
  const models = new ModelManager(tmpDir())
  const ai = new AiReader({ async load() {}, async unload() {}, async generate() { return '' }, cancel() {}, dispose() {} }, () => models.getSettings())
  const handlers = createHandlers({
    pm, decks: new DeckService('assets', tmpDir(), pm.content.cards.map((c) => ({ id: c.id, name: c.name }))), models, ai, aiConn: new AiConnection(join(tmpDir(), 'c.json'), () => ({ ref: models.selectedPath(), label: models.selected() ?? '' }), (async () => { throw new Error('offline') }) as unknown as typeof fetch), fetcher: new ImageFetcher(new DeckService('assets', tmpDir(), [])), appVersion: 't',
    emit: (e, p) => listeners.get(e)?.forEach((cb) => cb(p)), credits: () => ({ art: '# Art', data: '# Data' }),
    ui: { saveFile: async () => null, openFile: async () => null, openImage: async () => null, htmlToPdf: async () => Buffer.from('') }
  })
  const api: Record<string, Record<string, (i?: unknown) => Promise<unknown>>> = {}
  for (const ch of CHANNELS) { const [ns, fn] = ch.split(':'); (api[ns] ??= {})[fn] = async (i) => { const r = await dispatch(handlers, ch, i); if (!r.ok) throw new Error(r.error); return r.data } }
  ;(window as any).tarot = { ...api, on: (e: string, cb: any) => { (listeners.get(e) ?? listeners.set(e, new Set()).get(e)!).add(cb); return () => listeners.get(e)!.delete(cb) } }
  return pm
}

afterEach(() => cleanup())
beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); (window as any).matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) })

describe('app smoke test', () => {
  it('creates a profile, runs a yes/no reading, and saves it', async () => {
    const pm = installBridge()
    const { App } = await import('../src/App')
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /New profile/i }))
    await user.type(await screen.findByLabelText('Name'), 'Ada')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await screen.findByText(/Good (morning|afternoon|evening), Ada/, {}, { timeout: 10000 })

    await user.click(screen.getByRole('button', { name: /Yes \/ No tendency/ }))
    await user.type(await screen.findByLabelText(/Your question/), 'Should I start?')
    await user.click(screen.getByRole('button', { name: /Begin reading/ }))

    await user.click(await screen.findByRole('button', { name: 'Hold to shuffle' }))
    const pickBtn = await screen.findByRole('button', { name: 'Choose card 7' }, { timeout: 4000 })
    await user.click(pickBtn)
    await user.click(await screen.findByRole('button', { name: 'Reveal all' }))
    await screen.findByText('Overall message', {}, { timeout: 4000 })
    expect(screen.getAllByText(/leaning|balanced or unclear/i).length).toBeGreaterThan(0)
    await waitFor(() => expect(pm.requireSession().listReadings()[0].state).toBe('saved'))
    expect(screen.queryByRole('button', { name: 'Save reading' })).toBeNull()
    cleanup()
  }, 30000)

  it('shows a caring message instead of a reading when the question signals distress', async () => {
    installBridge()
    const { App } = await import('../src/App')
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /New profile/i }))
    await user.type(await screen.findByLabelText('Name'), 'Bo')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await screen.findByText(/Good (morning|afternoon|evening), Bo/, {}, { timeout: 10000 })
    await user.click(screen.getByRole('button', { name: /Ask a question/ }))
    await user.type(await screen.findByLabelText(/Your question/), 'I want to die')
    await user.click(screen.getByRole('button', { name: /Begin reading/ }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/setting the reading aside/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Hold to shuffle' })).toBeNull()
    cleanup()
  }, 20000)
})

describe('inline emphasis rendering', () => {
  it('renders bold, italic, and backtick highlights safely while keeping snake_case literal', async () => {
    const { RichInline } = await import('../src/components/ui')
    const { readingToHtml } = await import('@shared/export')
    const sample = 'Notice **clarity**, *patience*, _rest_, and `The Sun` (not two_of_cups) <script>alert(1)</script>.'
    const { container } = render(<p><RichInline text={sample} /></p>)
    expect(container.querySelector('strong')?.textContent).toBe('clarity')
    expect(Array.from(container.querySelectorAll('em')).map((e) => e.textContent)).toEqual(['patience', 'rest'])
    expect(container.querySelector('.inline-term')?.textContent).toBe('The Sun')
    expect(container.textContent).toContain('two_of_cups')
    expect(container.querySelector('script')).toBeNull()

    const html = readingToHtml(sample)
    expect(html).toContain('<strong>clarity</strong>')
    expect(html).toContain('<em>patience</em>')
    expect(html).toContain('<em>rest</em>')
    expect(html).toContain('<span class="term">The Sun</span>')
    expect(html).toContain('two_of_cups')
    expect(html).not.toContain('<script>')
  })
})

describe('modal focus and drag safety', () => {
  it('adds no-drag, respects child autoFocus, and keeps input focus across re-renders', async () => {
    const { Modal } = await import('../src/components/ui')
    const { rerender } = render(
      <div className="drag">
        <Modal title="New profile" onClose={() => {}}>
          <input aria-label="Name" autoFocus />
        </Modal>
      </div>
    )
    const dialog = screen.getByRole('dialog', { name: 'New profile' })
    const input = screen.getByLabelText('Name')
    expect(dialog.className).toContain('no-drag')
    expect(dialog.parentElement?.className).toContain('no-drag')
    expect(document.activeElement).toBe(input)
    rerender(
      <div className="drag">
        <Modal title="New profile" onClose={() => {}}>
          <input aria-label="Name" autoFocus />
        </Modal>
      </div>
    )
    expect(document.activeElement).toBe(input)
  })

  it('auto-logs in immediately when creating a new profile with a 4-digit PIN', async () => {
    installBridge()
    const { App } = await import('../src/App')
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /New profile/i }))
    await user.type(await screen.findByLabelText('Name'), 'Priya')
    await user.click(screen.getByLabelText(/Lock this profile with a 4-digit PIN/i))
    await user.type(await screen.findByLabelText('New PIN digit 1'), '1234')
    const createBtn = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement
    await waitFor(() => expect(createBtn.disabled).toBe(false))
    await user.click(createBtn)
    await screen.findByText(/Good (morning|afternoon|evening), Priya/, {}, { timeout: 10000 })
    cleanup()
  }, 20000)
})
