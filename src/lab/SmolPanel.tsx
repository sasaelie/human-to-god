import { useSyncExternalStore } from 'react'
import { BrainCircuit, Compass, Eye, Moon, Square, Trash2 } from 'lucide-react'
import type { Human } from '../types/simulation'
import { projectMemoryLimits } from '../engine/brain/projectMemory'
import type { ProjectMemoryHint } from '../engine/illumination/projectObservation'
import type { SmolPilot } from './pilot'
import { projectLabel } from './choice'
import { downloadSize, type Part } from './assets'
import { maxQuestionBytes, type LabError } from './messages'

const parts: Record<Part, string> = {
  wasm: 'Moteur de calcul', vocab: 'Vocabulaire', config: 'Configuration', weights: 'Modèle SmolLM2',
}
const errors: Record<LabError, string> = {
  question: 'La demande dépasse les limites de données. Le pilotage a été arrêté avant la transmission au modèle.',
  quota: 'Stockage insuffisant pour le modèle. La sauvegarde reste séparée.',
  download: 'Téléchargement interrompu. Relancez le chargement pour récupérer les fichiers manquants.',
  access: 'Accès refusé. Rouvrez le dernier lien de partage du jeu puis réessayez.',
  integrity: 'Fichier incomplet ou endommagé. Relancez le chargement pour le récupérer.',
  storage: 'Le navigateur ne peut pas enregistrer les fichiers du modèle. Vérifiez le stockage du site.',
  runtime: 'Le modèle ne peut pas fonctionner sur cet appareil.',
  timeout: 'Calcul trop lent ou téléchargement interrompu. Le laboratoire est arrêté.',
  unavailable: 'Cet appareil ne permet pas de lancer le modèle hors ligne.',
  cache: 'La suppression du modèle a échoué.',
}

const outcome: Record<ProjectMemoryHint['last'], string> = {
  progress: 'Progrès', setback: 'Revers', completed: 'Projet abouti', interrupted: 'Interruption', unconfirmed: 'Effet non confirmé',
}
const rating = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const seconds = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

function Lessons({ hints }: { hints: readonly ProjectMemoryHint[] }) {
  return <ul className="lab-lessons">{hints.map(hint =>
    <li key={hint.pursuit}>
      <strong>{projectLabel[hint.pursuit]}</strong>
      <span className="obs-number">{rating.format(hint.value)}</span>
      <span>{hint.attempts} essai{hint.attempts > 1 ? 's' : ''} · {outcome[hint.last]}
        {hint.reviewed && <> · Revu en dormant</>}
      </span>
    </li>)}
  </ul>
}

type Answer = NonNullable<ReturnType<SmolPilot['snapshot']>['latest']>
const statuses: Record<Answer['status'], string> = {
  pending: 'Comparaison en cours',
  applied: 'Choix de SmolLM2 appliqué',
  observed: 'Observation seule',
  declined: 'Contexte modifié · décision locale',
  expired: 'Avis périmé · décision locale',
  abstain: 'Avis incertain · décision locale',
}

function LastAnswer({ answer }: { answer: Answer }) {
  const { status, proposed, local, feedback, memories } = answer
  return <div className="lab-result">
    <strong>{status === 'pending' && proposed ? 'Avis reçu · à vérifier au prochain geste' : statuses[status]}</strong>
    <dl>
      <div><dt>Choix local</dt><dd>{projectLabel[local]}</dd></div>
      <div><dt>Avis de SmolLM2</dt><dd>{proposed ? projectLabel[proposed] : status === 'pending' ? 'En attente' : 'Aucun'}</dd></div>
    </dl>
    {feedback && <p>{feedback}</p>}
    {memories.length
      ? <details><summary>Souvenirs utilisés ({memories.length})</summary><Lessons hints={memories} /></details>
      : <p>Aucun souvenir de ces projets lors de la comparaison.</p>}
  </div>
}

function SmolPanel({ pilot, human, onPlay }: { pilot: SmolPilot; human: Human; onPlay?: () => void }) {
  const { id, projectMemory } = human
  const { phase, mode, speed, latest, consistent, unstable, late, applied, declined, percent, owner, error, failedPart, peakQuestionBytes } =
    useSyncExternalStore(pilot.subscribe, pilot.snapshot)
  const active = phase === 'loading' || phase === 'ready' || phase === 'thinking'
  const own = owner === id
  const control = mode === 'control'
  const remove = () => {
    let store: CacheStorage | undefined
    try { store = window.caches } catch { /* The pilot reports unavailable storage. */ }
    void pilot.clear(store)
  }

  return <section className="lab-smol">
    <h3><BrainCircuit size={18} aria-hidden /> SmolLM2
      <span>{active ? control ? 'Pilotage' : 'Observation' : 'Expérimental'}</span>
    </h3>
    {!active && <>
      <p>À ×1, le modèle choisit entre deux projets ou donne un simple avis. Le cerveau local gère les urgences.</p>
      <p>Jusqu’à {Math.ceil(downloadSize / 1e6)} Mo à installer. Le modèle vient de Hugging Face.
        Calcul sur l’appareil, gourmand en mémoire. La partie reste privée.</p>
    </>}
    <div role="status">
      {active && !own && <p>SmolLM2 suit déjà un autre illuminé. Arrêtez la session pour en changer.</p>}
      {active && own && <>
        {phase === 'loading' && <>
          <p>{percent === 100 ? 'Préparation du modèle…' : 'Vérification des fichiers · ' + percent + ' %'}</p>
          <progress value={percent} max={100} aria-label="Chargement du modèle" />
        </>}
        {speed !== 1 ? <p className="lab-warning">{speed === 0 ? 'Jeu en pause. ' : 'SmolLM2 suspendu à ×' + speed + '. '}
          {phase === 'thinking' ? 'Évaluation des projets en cours…' :
            phase === 'ready' && (latest?.status === 'pending' && latest.proposed
              ? 'Projet proposé. Il sera vérifié à la reprise.' : 'Reprenez à ×1 pour poursuivre.')}</p>
          : latest?.status === 'pending' ? <p>Le cerveau local garde la main pendant le calcul et vérifie que le projet reste possible.</p>
            : phase === 'ready' && <p>{control ? 'Prêt à choisir entre deux projets possibles.' : 'Le cerveau local décide. SmolLM2 donne son avis.'}
              {' '}Vous pouvez fermer la fiche.</p>}
      </>}
      {phase === 'failed' && error && <p className="lab-warning">
        {failedPart && <strong>{parts[failedPart]} · </strong>}{errors[error]} Le cerveau local reste actif.
      </p>}
      {phase === 'cleared' && <p>Fichiers supprimés. La partie et les souvenirs sont conservés.</p>}
      {phase === 'clearing' && <p>Suppression des fichiers du modèle…</p>}
      {phase === 'stopped' && <p>Session terminée. Le cerveau local décide seul.</p>}
    </div>
    <div className="lab-actions">
      {onPlay && own && phase === 'ready' && speed !== 1 && <button type="button" onClick={onPlay}>
        <Compass size={16} aria-hidden />Jouer à ×1
      </button>}
      {active ? <button type="button" onClick={pilot.stop}><Square size={14} aria-hidden />
        {control ? 'Arrêter le pilotage' : 'Arrêter l’observation'}
      </button> : <>
        <button type="button" disabled={phase === 'clearing'} onClick={() => pilot.start(id, 'control')}>
          <Compass size={17} aria-hidden />Charger et confier les projets
        </button>
        <button type="button" disabled={phase === 'clearing'} onClick={() => pilot.start(id, 'observe')}>
          <Eye size={17} aria-hidden />Charger et observer
        </button>
      </>}
    </div>
    {own && latest && <LastAnswer answer={latest} />}
    {own && (control ? applied + declined + late : consistent + unstable + late) > 0 &&
      <p>{control ? <>Choix appliqués · {applied} · Écartés · {declined}</> : <>Avis rendus · {consistent} · Écartés · {unstable}</>} · Expirés · {late}</p>}
    <details className="lab-result lab-budget">
      <summary>Mémoire locale et limites</summary>
      <dl>
        <div><dt>Décisions récentes</dt><dd>{projectMemory?.episodes.length ?? 0} / {projectMemoryLimits.episodes}</dd></div>
        <div><dt>Leçons de projet</dt><dd>{projectMemory?.lessons.length ?? 0} / {projectMemoryLimits.lessons}</dd></div>
        {own && peakQuestionBytes > 0 && <div><dt>Plus grande demande</dt><dd>{peakQuestionBytes} / {maxQuestionBytes} octets</dd></div>}
      </dl>
      <p>Les décisions les plus anciennes laissent place aux nouvelles. Chaque type de projet garde une seule leçon que {human.name} peut réviser.</p>
      <p>SmolLM2 compare deux projets sur cet appareil. Chaque demande est limitée à {maxQuestionBytes} octets. Seule la taille maximale de la session est mesurée, sans journal des demandes.</p>
    </details>
    {!active && phase !== 'cleared' && <button className="lab-clear" type="button" disabled={phase === 'clearing'} onClick={remove}>
      <Trash2 size={15} aria-hidden />Effacer le modèle
    </button>}
  </section>
}

export function ConsciousnessPanel({ human, at, pilot, onPlay }: { human: Human; at: number; pilot?: SmolPilot; onPlay?: () => void }) {
  const thought = human.illuminationMind?.thought
  const { episodes, lessons } = human.projectMemory ?? {}
  const latest = episodes?.at(-1)
  return <div className="obs-conscience">
    <section className="obs-thought">
      <h3>Objectif actuel</h3>
      <p>{thought ?? 'En attente de la première décision après le don.'}</p>
      {latest && <p className="lab-focus">Dernier projet · {projectLabel[latest.pursuit]} · Choisi par {latest.source === 'smol' ? 'SmolLM2' : 'le cerveau local'}</p>}
    </section>
    {pilot && <SmolPanel pilot={pilot} human={human} onPlay={onPlay} />}
    <section className="lab-episodes">
      <h3>Du projet au résultat</h3>
      {episodes?.length ? <ol>{episodes.slice().reverse().map(episode =>
        <li key={episode.at}>
          <div className="lab-episode-head">
            <strong>{projectLabel[episode.pursuit]}</strong>
            <span>{episode.source === 'smol' ? 'SmolLM2' : 'Cerveau local'}</span>
            <small>Il y a {seconds.format(Math.max(0, at - episode.at))} s</small>
          </div>
          {episode.source === 'smol' && episode.local && episode.local !== episode.pursuit &&
            <p>Autre choix du cerveau local · {projectLabel[episode.local]}</p>}
          <dl>
            <div><dt>Premier geste</dt><dd>{episode.first ? outcome[episode.first] : 'En attente'}</dd></div>
            <div><dt>Bilan différé</dt><dd>{episode.result ? outcome[episode.result] : 'En cours'}</dd></div>
          </dl>
          {episode.feedback && <p>{episode.feedback}</p>}
          {episode.reviewedAt !== undefined && <p className="lab-reviewed"><Moon size={14} aria-hidden />Bilan revu en dormant</p>}
        </li>)}</ol>
        : <p>Quand cet illuminé hésitera entre deux projets, son choix et ses effets s’afficheront ici.</p>}
    </section>
    <section className="lab-learning">
      <h3>Leçons personnelles</h3>
      {lessons?.length ? <>
        <p>Valeur apprise de −1 à +1. Une valeur positive indique une expérience plutôt favorable.</p>
        <Lessons hints={lessons} />
      </> : <p>Aucun bilan disponible pour l’instant.</p>}
      <p>Le sommeil peut renforcer une leçon. Ces souvenirs appartiennent à {human.name}. Les paramètres de SmolLM2 restent fixes.</p>
    </section>
  </div>
}
