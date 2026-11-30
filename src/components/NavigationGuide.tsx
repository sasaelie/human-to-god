import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import type { MapPower } from '../engine/godPowers'
import { guideSections, type GuideSectionId, type GuideItem } from './guideContent'
import './guide.css'

interface GuideProps {
  initialSection?: GuideSectionId
  onClose(): void
  onSelectPower?(power: MapPower): void
}

function GuideRow({ item, onSelectPower }: { item: GuideItem; onSelectPower?: GuideProps['onSelectPower'] }) {
  const { icon: Icon, label, text, color, symbol, power } = item
  const style: CSSProperties & { '--guide-color'?: string } = { '--guide-color': color }
  return (
    <li className="guide-row">
      <span className="guide-icon" aria-hidden="true" style={style} data-symbol={symbol}>
        {symbol ? <span className="guide-symbol" /> : <Icon size={20} strokeWidth={1.7} />}
      </span>
      <div className="guide-copy">
        <strong>{label}</strong>
        <p>{text}</p>
        {power && onSelectPower && (
          <button type="button" className="guide-choose" aria-label={`Choisir le pouvoir ${label}`}
            onClick={() => onSelectPower(power)}>
            Choisir
          </button>
        )}
      </div>
    </li>
  )
}

export function NavigationGuide({ initialSection = 'pouvoirs', onClose, onSelectPower }: GuideProps) {
  const [active, setActive] = useState(initialSection)
  const ref = useRef<HTMLDialogElement>(null)
  const tabs = useRef(new Map<GuideSectionId, HTMLButtonElement>())
  const id = useId()

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const opener = document.activeElement
    dialog.showModal()
    tabs.current.get(initialSection)?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [initialSection])

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = guideSections.length
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = (index + count - 1) % count; break
      case 'ArrowRight': next = (index + 1) % count; break
      case 'Home': next = 0; break
      case 'End': next = count - 1; break
      default: return
    }
    event.preventDefault()
    const { id: nextSection } = guideSections[next]
    setActive(nextSection)
    tabs.current.get(nextSection)?.focus()
  }

  return (
    <dialog ref={ref} className="game-guide glass" aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) onClose()
      }}>
      <div className="guide-shell">
        <header className="guide-header">
          <div><h2 id={`${id}-title`}>Guide de jeu</h2></div>
          <button type="button" className="guide-close" aria-label="Fermer le guide" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="guide-tabs" role="tablist" aria-label="Rubriques du guide">
          {guideSections.map(({ id: key, label, icon: Icon }, index) => (
            <button type="button" role="tab" className="guide-tab" key={key} id={`${id}-tab-${key}`}
              ref={(node) => { if (node) tabs.current.set(key, node); else tabs.current.delete(key) }}
              aria-selected={active === key} aria-controls={`${id}-panel-${key}`} tabIndex={active === key ? 0 : -1}
              onClick={() => setActive(key)} onKeyDown={(event) => navigateTabs(event, index)}>
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        {guideSections.map(({ id: key, intro, groups }) => (
          <section role="tabpanel" className="guide-panel" key={key} id={`${id}-panel-${key}`}
            aria-labelledby={`${id}-tab-${key}`} tabIndex={0} hidden={active !== key}>
            {active === key && <>
              <p className="guide-intro">{intro}</p>
              {groups.map(({ title, items }) => (
                <div className="guide-group" key={title}>
                  <h3>{title}</h3>
                  <ul className="guide-items">
                    {items.map((item) => <GuideRow key={item.label} item={item} onSelectPower={onSelectPower} />)}
                  </ul>
                </div>
              ))}
            </>}
          </section>
        ))}
      </div>
    </dialog>
  )
}
