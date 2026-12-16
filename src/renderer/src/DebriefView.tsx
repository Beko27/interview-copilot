import type { Debrief } from '../../shared/debrief'

export function DebriefView({ d }: { d: Debrief }) {
  return (
    <div className="debrief">
      {d.next && (
        <section className="card">
          <div className="label">Next step</div>
          <p className="next">{d.next}</p>
        </section>
      )}
      {d.worked.length > 0 && (
        <section>
          <div className="label">What worked</div>
          <Bullets items={d.worked} />
        </section>
      )}
      {d.stoodOut.length > 0 && (
        <section>
          <div className="label">What stood out</div>
          <Bullets items={d.stoodOut} />
        </section>
      )}
    </div>
  )
}

export function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="dbullets">
      {items.map((t, i) => (
        <li key={i}>
          <span className="sq sq-13" />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  )
}

export const fmtDate = (t: number) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
