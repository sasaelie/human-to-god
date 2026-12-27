import { StartingDate, useStartingDate, type NewWorldChoice } from './StartingDate'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArchiveRestore, Clock3, FolderOpen, House, Save, TriangleAlert, X } from 'lucide-react'

export type GameSaveStatus = 'idle' | 'loading' | 'saving' | 'resetting' | 'error'

interface GameMenuProps {
  status: GameSaveStatus
  lastSavedAt: number | null
  error: string | null
  confirmRestore?: boolean
  onSave: () => void
  onRetry: () => void
  fixedSeed?: number
  onReset: (choice: NewWorldChoice) => void
  onClose: () => void
  onHome: () => void
}

type Confirmation = 'reset' | 'restore'

const savedDate = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

const confirmationCopy = {
  reset: {
    heading: 'Remplacer cette partie ?',
    message: 'Le nouvel archipel remplacera la partie actuelle et sa sauvegarde sur cet appareil.',
    action: 'Remplacer la partie',
  },
  restore: {
    heading: 'Reprendre la sauvegarde ?',
    message: 'La partie en cours dans cet onglet sera remplacée par la sauvegarde de cet appareil.',
    action: 'Confirmer la reprise',
  },
} satisfies Record<Confirmation, { heading: string; message: string; action: string }>

const progressText = {
  loading: 'Lecture de la sauvegarde…',
  saving: 'Sauvegarde en cours…',
  resetting: 'Création de la nouvelle partie…',
} as const

export function GameMenu({
  fixedSeed, status, lastSavedAt, error, confirmRestore = false, onSave, onRetry, onReset, onClose, onHome,
}: GameMenuProps) {
  const start = useStartingDate(fixedSeed)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const resetButton = useRef<HTMLButtonElement>(null)
  const previousAction = useRef<Confirmation | null>(null)
  const titleId = useId()
  const warningId = useId()
  const busy = status === 'loading' || status === 'saving' || status === 'resetting'
  const copy = confirmation && confirmationCopy[confirmation]
  const unknownSaveDate = status === 'loading' ? 'Lecture en cours…' :
    status === 'error' ? 'Date indisponible' : 'Aucune pour le moment'
  const failed = status === 'error'
  const canRestore = failed && confirmRestore

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const opener = document.activeElement
    element.showModal()
    return () => {
      element.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    if (confirmation) cancelButton.current?.focus({ preventScroll: true })
    else if (previousAction.current) {
      const trigger = previousAction.current === 'reset' ? resetButton.current : saveButton.current
      if (trigger && !trigger.disabled) trigger.focus({ preventScroll: true })
      else dialog.current?.querySelector('button')?.focus({ preventScroll: true })
      previousAction.current = null
    }
  }, [confirmation])

  function askToConfirm(action: Confirmation) {
    previousAction.current = action
    setConfirmation(action)
  }

  function closeOrBack() {
    if (confirmation) setConfirmation(null)
    else onClose()
  }

  function confirm() {
    if (busy) return
    setConfirmation(null)
    if (confirmation === 'reset') onReset(start.choice)
    if (confirmation === 'restore' && canRestore) onRetry()
  }

  return (
    <dialog
      ref={dialog} className="game-menu glass" aria-labelledby={titleId}
      aria-describedby={confirmation ? warningId : undefined}
      onCancel={event => { event.preventDefault(); closeOrBack() }}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const box = event.currentTarget.getBoundingClientRect()
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
          closeOrBack()
        }
      }}
    >
      <header className="game-menu-head">
        {confirmation ? <TriangleAlert aria-hidden="true" /> : <FolderOpen aria-hidden="true" />}
        <h2 id={titleId}>{copy ? copy.heading : 'Gérer la partie'}</h2>
        <button type="button" onClick={onClose} aria-label="Fermer le menu de partie">
          <X aria-hidden="true" size={19} />
        </button>
      </header>
      <div className="game-menu-body">
        {copy ? (
          <>
            <p id={warningId}>{copy.message}</p>
            {confirmation === 'reset' && <StartingDate {...start} disabled={busy} />}
            <div className="game-menu-choices">
              <button type="button" ref={cancelButton} onClick={() => setConfirmation(null)}>Annuler</button>
              <button
                type="button" className="game-menu-replace"
                disabled={busy || (confirmation === 'restore' && !canRestore)} onClick={confirm}
              >
                {copy.action}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="game-menu-period"><Clock3 aria-hidden="true" size={17} />
              Sauvegarde automatique toutes les 30 secondes sur cet appareil.
            </p>
            <p>L’île se met en pause quand vous quittez le jeu ou masquez l’onglet. À votre retour, touchez Reprendre pour retrouver la vitesse précédente.</p>
            <dl className="game-menu-date">
              <dt>Dernière sauvegarde</dt>
              <dd aria-live="polite">
                {lastSavedAt === null
                  ? unknownSaveDate
                  : <time dateTime={new Date(lastSavedAt).toISOString()}>{savedDate.format(lastSavedAt)}</time>}
              </dd>
            </dl>
            {busy && <p className="game-menu-progress" role="status">{progressText[status]}</p>}
            {failed && <p className="game-menu-error" role="alert"><TriangleAlert aria-hidden="true" size={17} />
              {error || 'La sauvegarde locale est indisponible.'}
            </p>}
            <button
              type="button" className="game-menu-save" ref={saveButton} disabled={busy}
              onClick={() => {
                if (canRestore) askToConfirm('restore')
                else if (failed) onRetry()
                else onSave()
              }}
            >
              {canRestore ? <ArchiveRestore size={17} aria-hidden="true" /> : <Save size={17} aria-hidden="true" />}
              {canRestore ? 'Reprendre la sauvegarde' : failed ? 'Réessayer' : 'Sauvegarder'}
            </button>
            <button
              type="button" className="game-menu-new" ref={resetButton} disabled={busy}
              onClick={() => askToConfirm('reset')}
            >
              Nouvelle partie
            </button>
          </>
        )}
        <button type="button" className="game-menu-home" disabled={busy} onClick={onHome}>
          <House aria-hidden="true" size={17} />
          Retour à l’accueil
        </button>
      </div>
    </dialog>
  )
}
