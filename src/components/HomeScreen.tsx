import { useId, useLayoutEffect, useRef, useState } from 'react'
import { CircleAlert, Compass, HardDrive, Play, Plus, RotateCw, Save } from 'lucide-react'
import './home-screen.css'

interface HomeScreenProps {
  canContinue: boolean
  hasProgress: boolean
  lastSavedAt: number | null
  busy: boolean
  error: string | null
  canSave: boolean
  confirmRestore?: boolean
  onContinue(): void
  onNew(): void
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
  onContinue, onNew, onSave, onRetry,
}: HomeScreenProps) {
  const [confirmation, setConfirmation] = useState<keyof typeof confirmations | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const dialogId = useId()
  const copy = confirmation ? confirmations[confirmation] : null

  useLayoutEffect(() => {
    if (!confirmation || !dialog.current) return
    const element = dialog.current
    const previous = document.activeElement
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
            <div className="home-actions" role="group" aria-label="Partie">
              {canContinue && <button type="button" className="home-action home-main-action" disabled={busy} onClick={onContinue}>
                <Play size={18} aria-hidden="true" />Continuer
              </button>}
              <button type="button" className={`home-action ${canContinue ? 'home-secondary' : 'home-main-action'}`} disabled={busy}
                onClick={() => hasProgress ? setConfirmation('new') : onNew()}>
                {canContinue ? <Plus size={18} aria-hidden="true" /> : <Compass size={19} aria-hidden="true" />}Nouvelle partie
              </button>
              {canSave && <button type="button" className="home-action home-save" disabled={busy} onClick={onSave}>
                <Save size={16} aria-hidden="true" />Sauvegarder
              </button>}
            </div>
            <div className="home-storage" role="status">
              <HardDrive size={14} aria-hidden="true" /><span>{state}</span>
            </div>
            {error && <div className="home-error">
              <p role="alert"><CircleAlert size={16} aria-hidden="true" />{error}</p>
              <button type="button" disabled={busy} onClick={() => confirmRestore ? setConfirmation('restore') : onRetry()}>
                <RotateCw size={14} aria-hidden="true" />Réessayer
              </button>
            </div>}
          </div>
        </div>
      </div>
      {copy && <dialog ref={dialog} className="home-confirm" aria-labelledby={`${dialogId}-title`} aria-describedby={`${dialogId}-description`}
        onCancel={event => { event.preventDefault(); setConfirmation(null) }}>
        <h2 id={`${dialogId}-title`}>{copy.title}</h2>
        <p id={`${dialogId}-description`}>{copy.description}</p>
        <div>
          <button type="button" className="home-secondary" ref={cancel} onClick={() => setConfirmation(null)}>Annuler</button>
          <button type="button" className="home-main-action" disabled={busy} onClick={() => {
            setConfirmation(null)
            if (confirmation === 'new') onNew()
            else onRetry()
          }}>{copy.action}</button>
        </div>
      </dialog>}
    </main>
  )
}
