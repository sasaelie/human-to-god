import { useId } from 'react'
import { Feather, Ghost } from 'lucide-react'
import type { DivineApparition } from '../types/simulation'
import { CloseObservation, ObservationDialog } from './InspectorSheet'

const coord = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })

export function ApparitionInspector({ sign, at, onClose }: { sign: DivineApparition; at: number; onClose(): void }) {
  const title = useId()
  const angel = sign.kind === 'angel'
  const Icon = angel ? Feather : Ghost
  return <ObservationDialog variant="inspector" titleId={title} onClose={onClose}>
    <header className="obs-head">
      <span className="obs-seal"><Icon aria-hidden="true" /></span>
      <div className="obs-head-copy"><h2 id={title}>{angel ? 'Ange' : 'Apparition inquiétante'}</h2><p className="obs-subtitle">Présence divine</p></div>
      <CloseObservation onClose={onClose}/>
    </header>
    <div className="obs-scroll obs-tabpanel natural-profile natural-details">
      <dl>
        <div><dt>Lieu d’apparition</dt><dd>x {coord(sign.x)} · y {coord(sign.y)}</dd></div>
        {sign.destination && <div><dt>Lieu indiqué</dt><dd>x {coord(sign.destination.x)} · y {coord(sign.destination.y)}</dd></div>}
        <div><dt>Temps restant</dt><dd>{Math.ceil(Math.max(0, sign.expiresAt - at))} s simulées</dd></div>
      </dl>
      <p>{angel ? 'L’ange reste ici et indique un lieu. Chaque humain qui perçoit le signe peut choisir de le suivre et d’y faire sa propre expérience.' :
        'Un humain éveillé qui aperçoit cette silhouette à proximité peut ressentir de la frayeur. Sa fiche Mémoire en conserve la trace.'}</p>
    </div>
  </ObservationDialog>
}
