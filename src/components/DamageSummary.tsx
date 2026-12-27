import { injuryLabels, type HealthHistory, type InjuryKind } from '../types/damage'

const points = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
function amount(value: number) {
  return value > 0 && value < 0.005 ? '< 0,01' : points.format(value)
}

export function DamageSummary({ history, brief }: { history?: HealthHistory; brief?: boolean }) {
  if (!history) return null
  const rows = (Object.keys(injuryLabels) as InjuryKind[])
    .map(kind => ({ label: injuryLabels[kind], value: history.losses[kind] ?? 0 }))
    .filter(row => row.value > 0).sort((a, b) => b.value - a.value)
  const last = history.finalLoss
  if (brief) return rows.length ? <p>
    {last !== undefined && <>Dernière perte · {amount(last)} PV. </>}
    Principale perte cumulée · {rows[0].label.toLocaleLowerCase('fr-FR')} ({amount(rows[0].value)} PV).
  </p> : null
  return <section className="natural-details">
    <h3>Santé au fil de la vie</h3>
    {last !== undefined && <p>Dernière perte · <strong>{amount(last)} PV</strong>, incluse dans le bilan.</p>}
    <dl>
      {rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>−{amount(row.value)} PV</dd></div>)}
      {history.healed > 0 && <div><dt>Récupération</dt><dd>+{amount(history.healed)} PV</dd></div>}
    </dl>
    <p>Cumul depuis le début du suivi à {amount(history.initial)} PV. Plusieurs causes peuvent agir en même temps.</p>
  </section>
}
