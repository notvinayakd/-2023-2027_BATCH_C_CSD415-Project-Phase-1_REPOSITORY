import { PHASE } from '../lib/escrow'
import { isSet, nameOf } from '../lib/turn'
import { dayTime, pol } from '../lib/format'
import { Icon } from './icons'
import { Address, Card, Rosette, Table } from './ui'

export function Finished({ d, role, ended }) {
  const end = d.events.find((e) => e.name === 'Finished')
  const paid = d.phase === PHASE.Paid
  const head = {
    [PHASE.Paid]: `${role.key === 'seller' ? 'You have' : 'The seller has'} been paid ${pol(end.args.amount)} POL`,
    [PHASE.Refunded]: `${role.key === 'buyer' ? 'You got' : 'The buyer got'} ${pol(end.args.amount)} POL back`,
    [PHASE.Lapsed]: 'This escrow lapsed',
  }[d.phase]
  const attestors = d.attestors.map((a, i) => {
    const votes = [d.docVotes[i] && 'judged the documents', isSet(d.deliveryVotes[i]) && 'confirmed delivery'].filter(Boolean).join(', ')
    const stake = d.stakes[i] > 0n ? `${pol(d.stakes[i])} POL stake back` : d.slashed[i] ? 'Stake lost' : 'Never staked'
    return [nameOf(d, a), votes ? votes[0].toUpperCase() + votes.slice(1) : 'Did not vote', d.rewards[i] > 0n ? `${pol(d.rewards[i])} POL + stake` : stake]
  })
  return (
    <>
      <section className={`finished ${paid ? '' : 'finished-plain'}`}>
        {paid && <Rosette />}
        <span className="finished-when"><Icon name={paid ? 'check' : 'back'} size={22} />Finished on {dayTime(d.closedAt)}</span>
        <h2>{head}</h2>
        <p>{ended} This escrow is closed and nothing more can change.</p>
      </section>
      {d.lockedAt > 0 && (
        <Card>
          <h2>Where the money went</h2>
          <Table label="Payments" head={['To', 'For', 'Amount']} widths={[24, 46, 30]} rows={[
            [paid ? 'Seller' : 'Buyer', <Address value={end.args.to} />, `${pol(end.args.amount)} POL`],
            ...attestors,
          ]} />
          <p className="hint">The 2% fee is shared by votes that match the result. If nobody earned it, it went back to the buyer.</p>
        </Card>
      )}
    </>
  )
}
