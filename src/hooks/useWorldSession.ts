import { useEffect, useRef, useState } from 'react'
import { generateWorld } from '../engine/mapGenerator'
import { SimulationEngine } from '../engine/SimulationEngine'
import { InvalidSaveError, SaveConflictError, WorldStorage } from '../storage/worldStorage'

interface Session {
  engine: SimulationEngine
  restored: boolean
  id: number
}

interface SaveState {
  screen: 'home' | 'game'
  played: boolean
  hasUnreadableSave: boolean
  session: Session | null
  status: 'idle' | 'loading' | 'saving' | 'resetting' | 'error'
  lastSavedAt: number | null
  error: string | null
  confirmRestore: boolean
}

const initial: SaveState = {
  screen: 'home',
  played: false,
  hasUnreadableSave: false,
  session: null,
  status: 'loading',
  lastSavedAt: null,
  error: null,
  confirmRestore: false,
}

function worldOptions() {
  const query = new URLSearchParams(window.location.search)
  const raw = query.get('seed')
  const seed = raw && /^\d{1,10}$/.test(raw) && Number(raw) <= 0xffffffff ? Number(raw) : undefined
  const layout = query.get('layout')
  return { seed, layout: layout === 'portrait' || layout === 'landscape' ? layout : undefined } as const
}

function storageMessage(error: unknown, operation: 'read' | 'save' | 'reset') {
  if (error instanceof SaveConflictError)
    return 'Un autre onglet a modifié la sauvegarde. Vous pouvez reprendre cette version.'
  if (error instanceof InvalidSaveError)
    return 'La sauvegarde est illisible ou vient d’une autre version. Vous pouvez la remplacer avec Nouvelle partie.'
  if (operation === 'read')
    return 'La sauvegarde locale est inaccessible. Vous pouvez jouer en mémoire et retenter la lecture.'
  if (operation === 'reset')
    return 'Impossible d’enregistrer la nouvelle partie. Votre partie en cours est conservée.'
  if (error instanceof Error && error.name === 'QuotaExceededError')
    return 'L’espace de stockage de cet appareil est plein. La partie continue en mémoire.'
  return 'Échec de la sauvegarde sur cet appareil. La partie continue en mémoire.'
}

export function useWorldSession() {
  const [state, setState] = useState<SaveState>(initial)
  const actions = useRef<{
    save(): void
    retry(): void
    reset(): void
    resume(): void
    home(): void
  } | null>(null)

  useEffect(() => {
    const { seed, layout } = worldOptions()
    // A reproducible map link has its own slot and cannot replace the player's main game.
    const slot =
      seed !== undefined || layout ? `human-to-god-${seed ?? 'random'}-${layout ?? 'auto'}` : undefined
    const storage = new WorldStorage(slot)
    let current = initial
    let disposed = false
    let sequence = 0
    let busy = false
    let queuedSave = false
    let storageUnavailable = false
    let timer: number | undefined

    function update(patch: Partial<SaveState>) {
      const previousScreen = current.screen
      current = { ...current, ...patch }
      if (disposed) return
      if (previousScreen !== current.screen) {
        if (current.screen === 'game') {
          timer = window.setInterval(() => {
            if (!document.hidden) autosave()
          }, 30_000)
        } else {
          window.clearInterval(timer)
        }
      }
      setState(current)
    }

    function newEngine() {
      const orientation =
        layout ?? (window.matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape')
      return new SimulationEngine(
        generateWorld(seed ?? Math.floor(Math.random() * 1000000), orientation),
      )
    }

    function session(engine: SimulationEngine, restored: boolean): Session {
      return { engine, restored, id: ++sequence }
    }

    function fail(error: unknown, operation: 'read' | 'save' | 'reset') {
      update({
        status: 'error',
        error: storageMessage(error, operation),
        confirmRestore:
          current.confirmRestore ||
          operation === 'read' ||
          error instanceof SaveConflictError ||
          error instanceof InvalidSaveError,
      })
    }

    async function save() {
      if (disposed || !current.session || current.confirmRestore) return
      if (busy) {
        if (current.status === 'saving') queuedSave = true
        return
      }
      busy = true
      update({ status: 'saving', error: null })
      const { engine } = current.session
      try {
        const savedAt = await storage.save({ world: engine.world, clock: engine.clock })
        update({ status: 'idle', lastSavedAt: savedAt })
      } catch (error) {
        fail(error, 'save')
      } finally {
        busy = false
        if (queuedSave) {
          queuedSave = false
          if (current.status === 'idle') void save()
        }
      }
    }

    async function read(reason: 'open' | 'continue' | 'retry') {
      if (busy || disposed) return
      busy = true
      update({ status: 'loading', error: null })
      let saveRecoveredSession = false
      try {
        const stored = await storage.load()
        if (disposed) return
        storageUnavailable = false
        // A retry from a memory-only game may discover an empty slot. The player can
        // keep that game. Opening the title screen itself never creates or writes one.
        const keepLocal = !stored && reason === 'retry' && current.played
        const nextSession = stored
          ? session(new SimulationEngine(stored.world, undefined, stored.clock), true)
          : keepLocal
            ? current.session
            : null
        const screen =
          nextSession && (reason === 'continue' || current.screen === 'game') ? 'game' : 'home'
        update({
          session: nextSession,
          screen,
          played: screen === 'game' || keepLocal,
          status: 'idle',
          lastSavedAt: stored?.savedAt ?? null,
          confirmRestore: false,
          hasUnreadableSave: false,
        })
        saveRecoveredSession = keepLocal
      } catch (error) {
        if (disposed) return
        storageUnavailable = !(error instanceof InvalidSaveError)
        if (error instanceof InvalidSaveError) update({ hasUnreadableSave: true })
        fail(error, 'read')
      } finally {
        busy = false
      }
      if (saveRecoveredSession) void save()
    }

    async function reset() {
      if (disposed || busy) return
      const replacing = Boolean(current.session) || current.hasUnreadableSave
      const engine = newEngine()
      if (storageUnavailable) {
        update({ session: session(engine, false), screen: 'game', played: true, lastSavedAt: null })
        return
      }
      busy = true
      update({ status: 'resetting', error: null })
      try {
        const snapshot = { world: engine.world, clock: engine.clock }
        const savedAt = replacing ? await storage.reset(snapshot) : await storage.save(snapshot)
        update({
          session: session(engine, false),
          screen: 'game',
          played: true,
          status: 'idle',
          lastSavedAt: savedAt,
          confirmRestore: false,
          hasUnreadableSave: false,
        })
      } catch (error) {
        // If the first write is denied or the disk is full, a fresh game remains playable.
        // An existing or conflicting save is kept until an explicit replacement succeeds.
        if (!replacing && !(error instanceof SaveConflictError || error instanceof InvalidSaveError)) {
          update({ session: session(engine, false), screen: 'game', played: true })
          fail(error, 'save')
        } else {
          fail(error, 'reset')
        }
      } finally {
        busy = false
      }
    }

    function resume() {
      if (busy || !current.session || current.screen !== 'home') return
      if (current.status === 'error') {
        // Keep locally played progress available after a failed write or read.
        update({ screen: 'game', played: true })
      } else {
        // Another tab may have saved a later version while this title screen was idle.
        void read('continue')
      }
    }

    function home() {
      if (busy || current.screen !== 'game') return
      update({ screen: 'home' })
      if (!current.confirmRestore) void save()
    }

    function autosave() {
      if (current.screen === 'game') void save()
    }

    actions.current = {
      save,
      reset,
      resume,
      home,
      retry: () => (current.confirmRestore || !current.session ? void read('retry') : void save()),
    }
    void read('open')
    const onHidden = () => {
      if (document.hidden) autosave()
    }
    const onFocus = () => {
      // A second tab can create the first save while this title screen is in the background.
      if (current.screen === 'home' && !current.session && current.status === 'idle') void read('open')
    }
    const onPageHide = autosave
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('focus', onFocus)
    return () => {
      disposed = true
      actions.current = null
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('focus', onFocus)
      storage.close()
    }
  }, [])

  return {
    ...state,
    onSave: () => actions.current?.save(),
    onRetry: () => actions.current?.retry(),
    onReset: () => actions.current?.reset(),
    onContinue: () => actions.current?.resume(),
    onHome: () => actions.current?.home(),
  }
}
