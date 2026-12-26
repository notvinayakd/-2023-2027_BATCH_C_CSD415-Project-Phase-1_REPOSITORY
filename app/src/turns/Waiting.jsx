import { linkTo } from '../lib/app'
import { PHASE } from '../lib/escrow'
import { describe, WHY_TEXT } from '../lib/turn'
import { Button, Card, Tag } from '../components/ui'
import { Said } from './arbitrator'

// Shown when it is somebody else's turn, and to people who are only reading.
export function Waiting({ d, role }) {
  const now = describe(d)
  const canScan = role.key === 'buyer' && d.phase === PHASE.Shipped
  return (
    <Card>
      <div className="row between"><h2>Waiting for</h2><Tag tone={now.tone}>{now.state}</Tag></div>
      <p className="waiting-for">{now.waiting}</p>
      {role.key === 'reader' && <p className="hint">This wallet has no part in this escrow. You can read it, but not change it.</p>}
      {canScan && (
        <div className="boxed stack">
          <p><strong>Is the package here already?</strong> Scan the card inside it to accept the goods and pay the seller now.</p>
          <div><Button kind="plain" icon="scan" href={linkTo(d.address, 'scan')}>Scan the card</Button></div>
        </div>
      )}
      {d.phase === PHASE.Arbitration && (
        <>
          <p className="hint">Reason: {WHY_TEXT[d.why].toLowerCase()}.</p>
          <div className="two"><Said d={d} who={d.buyer} /><Said d={d} who={d.seller} /></div>
        </>
      )}
    </Card>
  )
}
