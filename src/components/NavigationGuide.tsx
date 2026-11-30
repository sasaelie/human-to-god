import { useEffect, useRef } from 'react'
import { BookOpen, Compass, Eye, Hand, Mouse, X } from 'lucide-react'

export function NavigationGuide({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="help-dialog glass"
      aria-labelledby="help-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) ref.current?.close()
      }}
    >
      <div className="help-content">
        <div className="help-heading">
          <BookOpen size={19} />
          <button
            className="icon-button"
            onClick={() => ref.current?.close()}
            aria-label="Fermer le guide"
          >
            <X size={18} />
          </button>
        </div>
        <h2 id="help-title">Guide de navigation</h2>
        <ul>
          <li>
            <Eye />
            <div>
              <strong>Observer et enseigner</strong>
              <span>
                Avec Inspecter, touchez un humain pour voir ses savoirs et son journal. Dans sa fiche,
                Enseigner permet de lui révéler une connaissance.
              </span>
            </div>
          </li>
          <li>
            <Hand />
            <div>
              <strong>Sur écran tactile</strong>
              <span>
                Choisissez un pouvoir puis touchez sa cible. Glissez avec un doigt pour déplacer la
                carte ou pincez avec deux doigts pour zoomer.
              </span>
            </div>
          </li>
          <li>
            <Mouse />
            <div>
              <strong>À la souris et au clavier</strong>
              <span>
                Cliquez pour agir, glissez pour explorer et utilisez la molette pour zoomer. Sur la
                carte, les flèches déplacent la vue. Maintenez Maj pour affiner la visée, utilisez + ou
                − pour zoomer et Entrée pour agir au centre.
              </span>
            </div>
          </li>
          <li>
            <Compass />
            <div>
              <strong>Retrouver l’archipel</strong>
              <span>
                Utilisez le viseur de recentrage ou la touche Début pour retrouver les trois îles. La
                légende et les calques permettent de lire la carte.
              </span>
            </div>
          </li>
        </ul>
        <button className="back-map" onClick={() => ref.current?.close()}>
          Retour à la carte
        </button>
      </div>
    </dialog>
  )
}
