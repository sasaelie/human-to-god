import { useEffect, useState } from 'react'
import type { SimulationEngine } from '../engine/SimulationEngine'
import { SmolPilot, type OpenPort } from './pilot'
import type { ResponseMessage } from './messages'

const open: OpenPort = (receive, fail) => {
  if (!globalThis.isSecureContext || !globalThis.caches || !globalThis.crypto?.subtle) {
    throw new Error('Modèle local indisponible')
  }
  const worker = new Worker(new URL('./smol.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<ResponseMessage>) => receive(data)
  worker.onerror = worker.onmessageerror = fail
  return { send: value => worker.postMessage(value), terminate: () => worker.terminate() }
}

export function useSmolPilot(game: SimulationEngine) {
  // Game is remounted for every loaded or newly created world. Opting in is never stored in a save.
  const [pilot] = useState(() => new URLSearchParams(location.search).get('laboratoire') === 'smol'
    ? new SmolPilot(game, open) : undefined)
  useEffect(() => {
    if (!pilot) return
    const hide = () => { if (document.hidden) pilot.stop() }
    document.addEventListener('visibilitychange', hide)
    return () => { document.removeEventListener('visibilitychange', hide); pilot.stop() }
  }, [pilot])
  return pilot
}
