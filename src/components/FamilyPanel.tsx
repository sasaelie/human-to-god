import { ChevronRight } from 'lucide-react'
import type { FamilyDetails, Relative } from '../engine/family'

function Relations({ title, people, empty, onInspect }: {
  title: string; people: Relative[]; empty: string; onInspect(id: string): void
}) {
  return <section className="family-relations">
    <h3>{title}</h3>
    {people.length === 0 ? <p>{empty}</p> : <ul>
      {people.map(person => <li key={person.id}>
        {person.status === 'unknown' ? <span>{person.label} · identité seule dans cette sauvegarde</span> :
          <button type="button" aria-label={`Voir la fiche de ${person.label}`} aria-description={person.id} onClick={() => onInspect(person.id)}>
            <strong>{person.label}</strong><small>{/^human-\d+$/.test(person.id) && `n°${person.id.slice(6)} · `}{person.status === 'living' ? 'En vie' : 'Décédé'}</small>
            <ChevronRight size={15} aria-hidden="true" />
          </button>}
      </li>)}
    </ul>}
  </section>
}

export function FamilyPanel({ family, onInspect }: { family: FamilyDetails; onInspect(id: string): void }) {
  return <>
    <Relations title="Parents" people={family.parents} empty={family.hasRecord ? 'Aucun parent enregistré.' : 'Filiation non conservée dans cette ancienne partie.'} onInspect={onInspect} />
    <Relations title="Enfants" people={family.children} empty="Aucun enfant connu." onInspect={onInspect} />
  </>
}
