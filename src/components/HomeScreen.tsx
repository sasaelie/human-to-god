import { StartingDate, useStartingDate, type NewWorldChoice } from './StartingDate'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { CircleAlert, CircleHelp, Compass, HardDrive, Play, Plus, RotateCw, Save } from 'lucide-react'
import { version } from '../../package.json'
import type { RunningSpeed } from '../types/simulation'
import { NavigationGuide } from './NavigationGuide'
import './home-screen.css'

interface HomeScreenProps {
  canContinue: boolean
  hasProgress: boolean
  lastSavedAt: number | null
  busy: boolean
  error: string | null
  canSave: boolean
  confirmRestore?: boolean
  onContinue(): Promise<'confirm' | undefined> | undefined
  onConfirmContinue(): void
  fixedSeed?: number
  onNew(choice: NewWorldChoice): void
  onSave(): void
  onRetry(): void
}

const confirmations = {
  new: {
    title: 'Remplacer cette partie ?',
    description: 'Le nouvel archipel remplacera cette partie et sa sauvegarde sur cet appareil.',
    action: 'Remplacer la partie',
  },
  restore: {
    title: 'Reprendre la sauvegarde ?',
    description: 'La sauvegarde de cet appareil remplacera la partie en mémoire dans cet onglet.',
    action: 'Confirmer la reprise',
  },
} as const

const dateFormatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'medium' })

export function HomeScreen({
  canContinue, hasProgress, lastSavedAt, busy, error, canSave, confirmRestore = false,
  onContinue, onConfirmContinue, fixedSeed, onNew, onSave, onRetry,
}: HomeScreenProps) {
  const [guideOpen, setGuideOpen] = useState(false)
  const start = useStartingDate(fixedSeed)
  const [confirmation, setConfirmation] = useState<keyof typeof confirmations | 'continue' | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const continueButton = useRef<HTMLButtonElement>(null)
  const dialogId = useId()
  const copy = confirmation ? confirmations[confirmation === 'continue' ? 'restore' : confirmation] : null

  useLayoutEffect(() => {
    if (!confirmation || !dialog.current) return
    const element = dialog.current
    const previous = confirmation === 'continue' ? continueButton.current : document.activeElement
    element.showModal()
    cancel.current?.focus({ preventScroll: true })
    return () => {
      element.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [confirmation])

  const savedDate = lastSavedAt === null ? null : new Date(lastSavedAt)
  const validDate = savedDate !== null && Number.isFinite(savedDate.getTime())
  const state = busy ? 'Opération en cours…' : validDate ? (
    <>Dernière sauvegarde <span aria-hidden="true">·</span> <time dateTime={savedDate.toISOString()}>{dateFormatter.format(savedDate)}</time></>
  ) : error ? 'Sauvegarde locale indisponible' : canContinue ? 'Partie en mémoire' : 'Aucune partie sauvegardée'

  return (
    <main className="home-screen">
      <div className="home-layout">
        <div className="home-chart" aria-hidden="true">
          <img src="/atlas-title.webp" width="1722" height="1204" alt="" fetchPriority="high" draggable={false} />
        </div>
        <div className="home-frame" aria-hidden="true"><i /><i /><i /><i /></div>
        <div className="home-content">
          <header className="home-brand">
            <div className="home-sigil"><img src="/atlas.svg" alt="" width="48" height="48" /></div>
            <h1><span>Human</span>{' '}<span><em>to</em> God</span></h1>
            <p className="home-subtitle"><i aria-hidden="true" />À l’aube de l’humanité<i aria-hidden="true" /></p>
          </header>
          <div className="home-menu">
            {!hasProgress && <StartingDate {...start} disabled={busy} />}
            <div className="home-actions" role="group" aria-label="Partie">
              {canContinue && <button type="button" ref={continueButton} className="home-action home-main-action" disabled={busy} onClick={async () => {
                if (await onContinue() === 'confirm') setConfirmation('continue')
              }}>
                <Play size={18} aria-hidden="true" />Continuer
              </button>}
              <button type="button" className={`home-action ${canContinue ? 'home-secondary' : 'home-main-action'}`} disabled={busy}
                onClick={() => hasProgress ? setConfirmation('new') : onNew(start.choice)}>
                {canContinue ? <Plus size={18} aria-hidden="true" /> : <Compass size={19} aria-hidden="true" />}Nouvelle partie
              </button>
              {canSave && <button type="button" className="home-action home-save" disabled={busy} onClick={onSave}>
                <Save size={16} aria-hidden="true" />Sauvegarder
              </button>}
            </div>
            <button type="button" className="home-guide-link" aria-haspopup="dialog"
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true })
                setGuideOpen(true)
              }}>
              <CircleHelp size={17} aria-hidden="true" />Guide de jeu
            </button>
            <div className="home-storage" role="status">
              <HardDrive size={14} aria-hidden="true" /><span>{state}</span>
            </div>
            <p className="home-version">Version {version}</p>
            {error && <div className="home-error">
              <p role="alert"><CircleAlert size={16} aria-hidden="true" />{error}</p>
              <button type="button" disabled={busy} onClick={() => confirmRestore ? setConfirmation('restore') : onRetry()}>
                <RotateCw size={14} aria-hidden="true" />Réessayer
              </button>
            </div>}
          </div>
        </div>
      </div>
      {guideOpen && <NavigationGuide onClose={() => setGuideOpen(false)} />}
      {copy && <dialog ref={dialog} className="home-confirm" aria-labelledby={`${dialogId}-title`} aria-describedby={`${dialogId}-description`}
        onCancel={event => { event.preventDefault(); setConfirmation(null) }}>
        <h2 id={`${dialogId}-title`}>{copy.title}</h2>
        <p id={`${dialogId}-description`}>{copy.description}</p>
        {confirmation === 'new' && <StartingDate {...start} disabled={busy} />}
        <div>
          <button type="button" className="home-secondary" ref={cancel} onClick={() => setConfirmation(null)}>Annuler</button>
          <button type="button" className="home-main-action" disabled={busy} onClick={() => {
            setConfirmation(null)
            if (confirmation === 'new') onNew(start.choice)
            else if (confirmation === 'continue') onConfirmContinue()
            else onRetry()
          }}>{copy.action}</button>
        </div>
      </dialog>}
    </main>
  )
}

/** Express real absence time independently of simulation speed or replay CPU time. */
export function formatAbsence(seconds: number): string {
  const rounded = Math.max(0, Math.ceil(seconds))
  const days = Math.floor(rounded / 86400)
  const hours = Math.floor(rounded / 3600) % 24
  const minutes = Math.floor(rounded / 60) % 60
  const remainder = rounded % 60
  const parts = []
  if (days) parts.push(`${days} j`)
  if (hours) parts.push(`${hours} h`)
  if (minutes) parts.push(`${minutes} min`)
  if (remainder || !parts.length) parts.push(`${remainder} s`)
  return parts.join(' ')
}

interface LegacyAbsenceProps {
  seconds: number
  speed: RunningSpeed
  busy: boolean
  error: string | null
  onResolve(replay: boolean): void
  onHome(): void
}

export function LegacyAbsenceScreen({ seconds, speed, busy, error, onResolve, onHome }: LegacyAbsenceProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])

  return <main className="catch-up-screen">
    <section className="catch-up-panel glass legacy-absence" aria-labelledby={id}>
      <img src="/atlas.svg" width="43" height="43" alt="" />
      <h1 id={id} ref={heading} tabIndex={-1}>Reprendre cette ancienne partie</h1>
      <p>L’ancienne règle comptait les absences comme du temps de jeu. La durée relevée à l’ouverture de la sauvegarde est de <strong>{formatAbsence(seconds)}</strong>.</p>
      <div className="legacy-choice">
        <button type="button" className="home-action home-main-action" aria-describedby={id + '-pause'} disabled={busy} onClick={() => onResolve(false)}>Reprendre en pause</button>
        <p id={id + '-pause'}>Retrouvez immédiatement l’île à l’instant sauvegardé. Cette absence sera comptée comme une pause.</p>
      </div>
      <div className="legacy-choice">
        <button type="button" className="home-action home-secondary" aria-describedby={id + '-replay'} disabled={busy} onClick={() => onResolve(true)}>Rejouer l’ancienne absence à ×{speed}</button>
        <p id={id + '-replay'}>Les habitants vivront cette période à la vitesse sauvegardée. La carte s’ouvrira en pause à la fin du calcul.</p>
      </div>
      {error && <p className="legacy-error" role="alert">{error}</p>}
      <button type="button" className="home-action home-save" disabled={busy} onClick={onHome}>Retour à l’accueil</button>
    </section>
  </main>
}

interface CatchUpProps {
  totalSeconds: number
  remainingSeconds: number
  onHome(): void
  onPlayNowPaused(): void
}

export function CatchUpScreen({ totalSeconds, remainingSeconds, onHome, onPlayNowPaused }: CatchUpProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const durationId = useId()
  const remaining = Math.max(0, Math.min(remainingSeconds, totalSeconds))
  const percent = totalSeconds > 0 ? Math.floor(100 * (totalSeconds - remaining) / totalSeconds) : 100

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])

  return (
    <main className="catch-up-screen">
      <section className="catch-up-panel glass" aria-labelledby="catch-up-title">
        <img src="/atlas.svg" width="43" height="43" alt="" />
        <h1 id="catch-up-title" ref={heading} tabIndex={-1}>Reprise de l’archipel</h1>
        <p>L’île rejoue l’absence que vous avez choisie. La carte s’ouvrira en pause à la fin du calcul.</p>
        <div className="catch-up-meter">
          <label htmlFor="catch-up-progress">Temps d’absence simulé</label>
          <span aria-hidden="true">{percent} %</span>
          <progress
            id="catch-up-progress" max={100} value={percent}
            aria-describedby={durationId}
          />
        </div>
        <p id={durationId}>Temps d’absence à simuler <b>{formatAbsence(remaining)}</b></p>
        <button type="button" className="home-action home-main-action" aria-describedby={`${durationId}-pause`} onClick={onPlayNowPaused}>
          Jouer maintenant en pause
        </button>
        <p id={`${durationId}-pause`}>L’île garde les événements déjà simulés et compte le reste de l’absence comme une pause.</p>
        <button type="button" className="home-action home-secondary" onClick={onHome}>
          Retour à l’accueil
        </button>
      </section>
    </main>
  )
}
