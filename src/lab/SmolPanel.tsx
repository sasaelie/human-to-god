import { useSyncExternalStore } from 'react'
import { FlaskConical, Trash2 } from 'lucide-react'
import type { SmolPilot } from './pilot'
import { projectLabel } from './choice'
import { downloadSize } from './assets'
import type { LabError } from './messages'

const errors: Record<LabError, string> = {
  quota: 'Stockage insuffisant pour le modèle. La sauvegarde reste séparée.',
  download: 'Fichier indisponible ou incomplet. Vérifiez la connexion pour la première installation.',
  runtime: 'Le modèle ne peut pas fonctionner sur cet appareil.',
  timeout: 'Calcul trop lent ou téléchargement interrompu. Le laboratoire est arrêté.',
  unavailable: 'Cet appareil ne permet pas de lancer le modèle hors ligne.',
  cache: 'La suppression du modèle a échoué.',
}

export function SmolPanel({ pilot, id }: { pilot: SmolPilot; id: string }) {
  const state = useSyncExternalStore(pilot.subscribe, pilot.snapshot)
  const { phase, latest, consistent, unstable, late, owner, error } = state
  const active = phase === 'loading' || phase === 'ready' || phase === 'thinking'
  const own = owner === id
  const remove = () => {
    let store: CacheStorage | undefined
    try { store = window.caches } catch { /* The pilot reports unavailable storage. */ }
    void pilot.clear(store)
  }
  return <section className="lab-smol">
    <h3><FlaskConical size={18} aria-hidden /> Laboratoire · SmolLM2</h3>
    <p>Le modèle compare deux projets de cet illuminé dans les deux ordres. Son avis ne commande aucun geste.</p>
    {!active && <p>Jusqu’à {Math.ceil(downloadSize / 1e6)} Mo à télécharger, dont 137 Mo de poids depuis Hugging Face.
      Calcul sur cet appareil, gourmand en mémoire. Aucune donnée de partie envoyée.</p>}
    <div role="status">
      {active && !own && <p>Un autre illuminé est déjà observé. Arrêtez la comparaison pour changer de personne.</p>}
      {own && phase === 'loading' && <>
        <p>{state.percent === 100 ? 'Préparation du modèle…' : 'Chargement et vérification · ' + state.percent + ' %'}</p>
        <progress value={state.percent} max={100} aria-label="Chargement du modèle" />
      </>}
      {own && phase === 'ready' && <p>À ×1, en attente d’un nouveau choix entre deux projets. Vous pouvez fermer cette fiche.</p>}
      {own && phase === 'thinking' && <p>Comparaison en cours. La simulation continue.</p>}
      {phase === 'failed' && error && <p>{errors[error]} Le cerveau local reste actif.</p>}
      {phase === 'cleared' && <p>Cache du modèle supprimé. Votre partie reste enregistrée.</p>}
      {phase === 'clearing' && <p>Suppression du modèle…</p>}
      {phase === 'stopped' && <p>Observation arrêtée.</p>}
    </div>
    {own && latest && <p className="obs-memory-example">
      <strong>Choix local · {projectLabel[latest.local]}</strong>
      {latest.feedback && <>{latest.feedback} </>}
      {latest.proposed ? 'Avis stable du modèle · ' + projectLabel[latest.proposed] : 'Avis écarté car incohérent ou indécidable.'}
    </p>}
    {own && (consistent + unstable + late > 0) && <p>Avis stables · {consistent} · Incohérents · {unstable} · Expirés · {late}</p>}
    <div className="lab-actions">
      {active ? <button type="button" onClick={pilot.stop}>Arrêter l’observation</button> :
        <button type="button" disabled={phase === 'clearing'} onClick={() => pilot.start(id)}>Charger et observer</button>}
      <button type="button" disabled={phase === 'clearing'} onClick={remove}>
        <Trash2 size={15} aria-hidden /> Effacer le modèle
      </button>
    </div>
  </section>
}
