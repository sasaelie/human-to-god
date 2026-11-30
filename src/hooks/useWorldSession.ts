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
  session: Session | null
  status: 'idle' | 'loading' | 'saving' | 'resetting' | 'error'
  lastSavedAt: number | null
  error: string | null
  confirmRestore: boolean
}

const initial: SaveState = {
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
  const actions = useRef<{ save(): void; retry(): void; reset(): void } | null>(null)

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

    function update(patch: Partial<SaveState>) {
      current = { ...current, ...patch }
      if (!disposed) setState(current)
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

    async function read() {
      if (busy || disposed) return
      busy = true
      update({ status: 'loading', error: null })
      let saveInitial = false
      try {
        const stored = await storage.load()
        if (disposed) return
        const nextSession = stored
          ? session(new SimulationEngine(stored.world, undefined, stored.clock), true)
          : (current.session ?? session(newEngine(), false))
        update({
          session: nextSession,
          status: 'idle',
          lastSavedAt: stored?.savedAt ?? null,
          confirmRestore: false,
        })
        saveInitial = stored === null
      } catch (error) {
        if (disposed) return
        if (!current.session) update({ session: session(newEngine(), false) })
        fail(error, 'read')
      } finally {
        busy = false
      }
      if (saveInitial) void save()
    }

    async function reset() {
      if (disposed || busy) return
      busy = true
      update({ status: 'resetting', error: null })
      try {
        const engine = newEngine()
        const savedAt = await storage.reset({ world: engine.world, clock: engine.clock })
        update({
          session: session(engine, false),
          status: 'idle',
          lastSavedAt: savedAt,
          confirmRestore: false,
        })
      } catch (error) {
        fail(error, 'reset')
      } finally {
        busy = false
      }
    }

    actions.current = { save, reset, retry: () => (current.confirmRestore ? void read() : void save()) }
    void read()
    const timer = window.setInterval(() => {
      if (!document.hidden) void save()
    }, 30_000)
    const onHidden = () => {
      if (document.hidden) void save()
    }
    const onPageHide = () => {
      void save()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      disposed = true
      actions.current = null
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      storage.close()
    }
  }, [])

  return {
    ...state,
    onSave: () => actions.current?.save(),
    onRetry: () => actions.current?.retry(),
    onReset: () => actions.current?.reset(),
  }
}
