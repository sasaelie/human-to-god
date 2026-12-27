import { useCallback, useEffect, useRef, useState } from 'react'
import { generateWorld } from '../engine/mapGenerator'
import { SimulationEngine } from '../engine/SimulationEngine'
import { InvalidSaveError, SaveConflictError, UnreadableSaveError, WorldStorage } from '../storage/worldStorage'

import type { GodCommand, GodResult } from '../engine/godPowers'
import type { NewWorldChoice, SimulationSpeed } from '../types/simulation'
import { WorldPlayback, type CatchUpProgress, type ReturnSummary } from './worldPlayback'

interface Session {
  playback: WorldPlayback
  engine: SimulationEngine
  restored: boolean
  id: number
  awaitingSavedChoice: boolean
}

interface SaveState {
  pendingAbsence: WorldPlayback['pendingAbsence']
  catchUp: CatchUpProgress | null
  returnSummary: ReturnSummary | null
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
  pendingAbsence: null,
  catchUp: null,
  returnSummary: null,
  screen: 'home',
  played: false,
  hasUnreadableSave: false,
  session: null,
  status: 'loading',
  lastSavedAt: null,
  error: null,
  confirmRestore: false,
}

export function consciousnessPreview() {
  const params = new URLSearchParams(window.location.search)
  return params.get('conscience') === '1' && worldOptions().seed !== undefined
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
  if (error instanceof UnreadableSaveError)
    return 'La sauvegarde est illisible ou vient d’une autre version. Vous pouvez la remplacer avec Nouvelle partie.'
  if (error instanceof InvalidSaveError && operation === 'save')
    return 'L’état actuel de l’île n’a pas pu être enregistré. Votre progression reste en mémoire. Vous pouvez réessayer.'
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
  const frameListeners = useRef(new Set<() => void>())
  const onFrame = useCallback((listener: () => void) => {
    frameListeners.current.add(listener)
    return () => {
      frameListeners.current.delete(listener)
    }
  }, [])
  const actions = useRef<{
    speed(next: SimulationSpeed): void
    power(command: GodCommand): GodResult
    save(): void
    retry(): void
    reset(choice: NewWorldChoice): void
    resume(): Promise<'confirm' | undefined>
    confirmContinue(): void
    resolveAbsence(replay: boolean): void
    playNowPaused(): void
    home(): void
  } | null>(null)

  useEffect(() => {
    const { seed, layout } = worldOptions()
    // A reproducible map link has its own slot and cannot replace the player's main game.
    const preview = consciousnessPreview()
    const slot = seed !== undefined || layout
      ? `human-to-god-${seed ?? 'random'}-${layout ?? 'auto'}${preview ? '-conscience' : ''}` : undefined
    const storage = new WorldStorage(slot)
    let current = initial
    let disposed = false
    let sequence = 0
    let busy = false
    let latestWrite = 0
    let pageHidden = false
    let suspended = false
    let storageUnavailable = false
    let timer: number | undefined

    function update(patch: Partial<SaveState>) {
      if (disposed) return
      const before = current.screen === 'game' ? current.session : null
      current = { ...current, ...patch }
      const after = current.screen === 'game' ? current.session : null
      if (before !== after) current = { ...current, catchUp: null, returnSummary: null,
        pendingAbsence: after?.playback.pendingAbsence ?? null }
      setState(current)
      if (before !== after) {
        before?.playback.stop()
        window.clearInterval(timer)
        if (after) {
          timer = window.setInterval(() => {
            if (!document.hidden && !pageHidden) autosave()
          }, 30_000)
          if (!document.hidden && !pageHidden) after.playback.start()
        }
      }
    }

    function newEngine(choice: NewWorldChoice) {
      const orientation =
        layout ?? (window.matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape')
      const engine = new SimulationEngine(
        generateWorld(seed ?? choice.seed, orientation, choice.day),
      )
      if (preview) engine.setSpeed(0)
      return engine
    }

    function session(engine: SimulationEngine, restored: boolean, through: number,
      remainingReplayMs = 0, awaitingSavedChoice = false): Session {
      if (restored || document.hidden || pageHidden) engine.setSpeed(0)
      const playback = new WorldPlayback(engine, through, {
        frame() {
          for (const listener of frameListeners.current) listener()
        },
        progress(catchUp) {
          update({ catchUp, returnSummary: null })
        },
        caughtUp(summary) {
          update({ catchUp: null, returnSummary: summary.seconds >= 60 ? summary : null })
          void save()
        },
      }, remainingReplayMs)
      return { engine, playback, restored, id: ++sequence, awaitingSavedChoice }
    }

    function fail(error: unknown, operation: 'read' | 'save' | 'reset') {
      update({
        status: 'error',
        error: storageMessage(error, operation),
        confirmRestore:
          current.confirmRestore ||
          operation === 'read' ||
          error instanceof SaveConflictError ||
          error instanceof UnreadableSaveError,
      })
    }

    async function save() {
      if (disposed || !current.session || current.confirmRestore || current.session.awaitingSavedChoice) return
      if (busy && current.status !== 'saving') return
      // Take the snapshot now, even when an earlier autosave is still committing.
      // A pause followed immediately by pagehide must enqueue the newer state.
      const write = ++latestWrite
      const { engine, playback } = current.session
      busy = true
      update({ status: 'saving', error: null })
      try {
        const savedAt = await storage.save({
          world: engine.world,
          clock: engine.clock,
          simulatedThrough: playback.checkpointThrough,
          remainingReplayMs: playback.remainingReplayMs,
          awaitingReplayChoice: playback.pendingAbsence !== null,
        })
        if (write === latestWrite) update({ status: 'idle', lastSavedAt: savedAt })
        else update({ lastSavedAt: savedAt })
      } catch (error) {
        if (write === latestWrite) fail(error, 'save')
      } finally {
        if (write === latestWrite) busy = false
      }
    }

    async function read(reason: 'open' | 'continue' | 'confirmedContinue' | 'retry'): Promise<'confirm' | undefined> {
      if (busy || disposed) return
      busy = true
      update({ status: 'loading', error: null })
      let saveRecoveredSession = false
      try {
        if (reason === 'continue' && current.session) {
          const stillCurrent = await storage.isCurrent()
          if (disposed) return
          if (stillCurrent) update({ screen: 'game', played: true, status: 'idle' })
          else {
            fail(new SaveConflictError(), 'read')
            return 'confirm'
          }
          return
        }
        const stored = await storage.load()
        if (disposed) return
        storageUnavailable = false
        // A retry from a memory-only game may discover an empty slot. The player can
        // keep that game. Opening the title screen itself never creates or writes one.
        const keepLocal = !stored && reason === 'retry' && current.played
        const nextSession = stored
          ? session(
              new SimulationEngine(stored.world, undefined, stored.clock),
              true,
              stored.simulatedThrough,
              stored.remainingReplayMs, stored.awaitingReplayChoice,
            )
          : keepLocal
            ? current.session
            : null
        const screen =
          nextSession && (reason === 'confirmedContinue' || current.screen === 'game') ? 'game' : 'home'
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
        storageUnavailable = !(error instanceof UnreadableSaveError || error instanceof SaveConflictError)
        if (error instanceof UnreadableSaveError) update({ hasUnreadableSave: true })
        fail(error, 'read')
      } finally {
        busy = false
      }
      if (saveRecoveredSession) void save()
    }

    async function reset(choice: NewWorldChoice) {
      if (disposed || busy) return
      const replacing = Boolean(current.session) || current.hasUnreadableSave
      const engine = newEngine(choice)
      const through = Date.now()
      if (storageUnavailable) {
        update({
          session: session(engine, false, through),
          screen: 'game',
          played: true,
          lastSavedAt: null,
        })
        return
      }
      busy = true
      update({ status: 'resetting', error: null })
      try {
        const snapshot = { world: engine.world, clock: engine.clock, simulatedThrough: through }
        const savedAt = replacing ? await storage.reset(snapshot) : await storage.save(snapshot)
        update({
          session: session(engine, false, through),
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
        if (!replacing && !(error instanceof SaveConflictError || error instanceof UnreadableSaveError)) {
          update({ session: session(engine, false, through), screen: 'game', played: true })
          fail(error, 'save')
        } else {
          fail(error, 'reset')
        }
      } finally {
        busy = false
      }
    }

    async function resume() {
      if (busy || !current.session || current.screen !== 'home') return
      if (current.status === 'error' && (!current.confirmRestore || storageUnavailable || current.hasUnreadableSave)) {
        // Keep locally played progress available after a failed write or read.
        update({ screen: 'game', played: true })
      } else {
        // Another tab may have saved a later version while this title screen was idle.
        return read('continue')
      }
    }

    function home() {
      if ((busy && current.status !== 'saving') || current.screen !== 'game') return
      update({ screen: 'home' })
      if (!current.confirmRestore) void save()
    }

    function autosave() {
      if (current.screen === 'game') void save()
    }

    function settleInput(): Session | null {
      if (current.screen !== 'game' || !current.session || (busy && current.status !== 'saving'))
        return null
      return current.session.playback.settleForInput() ? current.session : null
    }

    actions.current = {
      speed(next) {
        const active = settleInput()
        if (!active || active.engine.speed === next) return
        active.engine.setSpeed(next)
        active.playback.start()
        if (current.confirmRestore) update({})
        void save()
      },
      power(command) {
        const active = settleInput()
        return active ? active.engine.usePower(command) : { ok: false, message: 'L’île se met à jour.' }
      },
      save,
      reset,
      resume,
      confirmContinue: () => { if (current.confirmRestore && current.screen === 'home') void read('confirmedContinue') },
      resolveAbsence(replay) {
        const active = current.session
        if (current.screen !== 'game' || !active || !active.playback.resolveAbsence(replay)) return
        active.awaitingSavedChoice = false
        update({ pendingAbsence: null, returnSummary: null })
        void save()
      },
      playNowPaused() {
        if (current.screen !== 'game' || !current.session?.playback.playNowPaused()) return
        update({ catchUp: null, returnSummary: null })
        void save()
      },
      home,
      retry: () => (current.confirmRestore || !current.session ? void read('retry') : void save()),
    }
    void read('open')
    const suspend = () => {
      if (suspended) return
      suspended = true
      if (current.screen !== 'game') return
      current.session?.playback.stop()
      update({ catchUp: null, returnSummary: null, pendingAbsence: current.session?.playback.pendingAbsence ?? null })
      autosave()
    }
    const wake = () => {
      if (pageHidden || document.hidden) return
      suspended = false
      if (current.screen === 'game') {
        current.session?.playback.start()
        for (const listener of frameListeners.current) listener()
      }
      else if (current.screen === 'home' && !current.session && current.status === 'idle')
        void read('open')
    }
    const onVisibility = () => (document.hidden ? suspend() : wake())
    const onPageHide = () => {
      pageHidden = true
      suspend()
    }
    const onPageShow = () => {
      pageHidden = false
      wake()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('focus', wake)
    return () => {
      disposed = true
      actions.current = null
      current.session?.playback.stop()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('focus', wake)
      storage.close()
    }
  }, [])

  return {
    ...state,
    onFrame,
    onSpeedChange: (speed: SimulationSpeed) => actions.current?.speed(speed),
    onPower: (command: GodCommand): GodResult =>
      actions.current?.power(command) ?? { ok: false, message: 'L’île se met à jour.' },
    onSave: () => actions.current?.save(),
    onRetry: () => actions.current?.retry(),
    fixedSeed: typeof window === 'undefined' ? undefined : worldOptions().seed,
    onReset: (choice: NewWorldChoice) => actions.current?.reset(choice),
    onContinue: () => actions.current?.resume(),
    onConfirmContinue: () => actions.current?.confirmContinue(),
    onResolveAbsence: (replay: boolean) => actions.current?.resolveAbsence(replay),
    onPlayNowPaused: () => actions.current?.playNowPaused(),
    onHome: () => actions.current?.home(),
  }
}
