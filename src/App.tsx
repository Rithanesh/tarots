import { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { useApp, type Page } from '@/stores/app'
import { api, errMsg } from '@/lib/api'
import { S } from '@/lib/strings'
import { Toast } from '@/components/ui'
import appIcon from '@/assets/app-icon.png'
import { ProfileSelect } from '@/pages/ProfileSelect'
import { Home } from '@/pages/Home'
import { NewReading } from '@/pages/NewReading'
import { ReadingFlow } from '@/pages/ReadingFlow'
import { Readings } from '@/pages/Readings'
import { Journal } from '@/pages/Journal'
import { CardLibrary } from '@/pages/CardLibrary'
import { Spreads } from '@/pages/Spreads'
import { Settings } from '@/pages/Settings'

const NAV: { page: Page; label: string; icon: string }[] = [
  { page: 'home', label: S.nav.home, icon: '☾' }, { page: 'new', label: S.nav.new, icon: '✦' }, { page: 'readings', label: S.nav.readings, icon: '❖' },
  { page: 'journal', label: S.nav.journal, icon: '✎' }, { page: 'library', label: S.nav.library, icon: '▤' }, { page: 'spreads', label: S.nav.spreads, icon: '◈' }, { page: 'settings', label: S.nav.settings, icon: '⚙' }
]

export function App() {
  const { page, profile, settings, toast, ready, go, boot, leaveProfile, flash, decks, imageProblem, fetching, fetchImages } = useApp()
  const [dismissed, setDismissed] = useState(false)
  const systemReduce = useReducedMotion()
  useEffect(() => { boot().catch((e) => flash(errMsg(e))) }, [boot, flash])
  useEffect(() => api.on('nav', (p: Page) => { if (useApp.getState().profile) go(p) }), [go])
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme === 'light' ? 'light' : 'dark'
    const reduce = settings.reduced_motion === 'on' || (settings.reduced_motion !== 'off' && systemReduce)
    document.documentElement.dataset.motion = reduce ? 'reduce' : 'full'
  }, [settings.theme, settings.reduced_motion, systemReduce])

  const curDeck = decks.find((d) => d.id === (settings.deck_id || 'arcana-original'))
  const missing = !!profile && (imageProblem || (!!curDeck && curDeck.coveredCards < 78))
  useEffect(() => { if (missing && settings.auto_fetch_images === 'true' && !fetching) void fetchImages() }, [missing, settings.auto_fetch_images]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <div className="h-full grid place-items-center muted">Loading…</div>
  if (!profile || page === 'profiles') return <><ProfileSelect /><Toast msg={toast} /></>

  return (
    <div className="h-full flex">
      <nav aria-label="Main" className="w-56 shrink-0 border-r border-[var(--line)] flex flex-col p-3 pt-10 drag">
        <div className="px-2 pb-4 no-drag">
          <div className="h2 flex items-center gap-2 !text-[18px] whitespace-nowrap">
            <img src={appIcon} alt="" className="w-7 h-7 rounded-md shrink-0" />
            <span>{S.appName}</span>
          </div>
        </div>
        <ul className="flex-1 space-y-1 no-drag">
          {NAV.map((n) => (
            <li key={n.page}><button className={`w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--panel)] ${page === n.page || (n.page === 'new' && page === 'reading') ? 'bg-[var(--panel2)]' : ''}`} aria-current={page === n.page ? 'page' : undefined} onClick={() => go(n.page)}><span aria-hidden className="inline-block w-6">{n.icon}</span>{n.label}</button></li>
          ))}
        </ul>
        <button className="btn no-drag justify-start min-w-0" onClick={() => leaveProfile()} title="Switch profile"><span aria-hidden className="shrink-0">{profile.avatar}</span><span className="truncate">{profile.name}</span></button>
      </nav>
      <main className="flex-1 overflow-auto p-6 pt-10">
        {(missing && !dismissed || fetching) && (
          <div className="panel mb-4 flex items-center justify-between gap-3 flex-wrap" role="status">
            {fetching ? <span>Looking for card images on Wikimedia Commons… {fetching.total > 0 && `${fetching.done} of ${fetching.total}`}</span>
              : <><span>Some card images are missing. I can search the web for free-licensed ones (public domain or Creative Commons) and add them to a copy of your deck.</span>
                <span className="flex gap-2"><button className="btn btn-primary" onClick={() => fetchImages()}>Find images online</button><button className="btn" onClick={() => setDismissed(true)}>Not now</button></span></>}
          </div>)}
        {page === 'home' && <Home />}{page === 'new' && <NewReading />}{page === 'reading' && <ReadingFlow />}{page === 'readings' && <Readings />}
        {page === 'journal' && <Journal />}{page === 'library' && <CardLibrary />}{page === 'spreads' && <Spreads />}{page === 'settings' && <Settings />}
        <p className="muted text-xs mt-8">{S.disclaimer}</p>
      </main>
      <Toast msg={toast} />
    </div>
  )
}
