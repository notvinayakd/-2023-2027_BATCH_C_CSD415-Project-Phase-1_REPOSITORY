import { DOC_NAMES, DOCS, OBJECT_HOURS, PHASE, HOW, newestEvent } from '../lib/escrow'
import { STAKE_POL } from '../lib/config'
import { trackingPage } from '../lib/courier'
import { deliveryVotes, docVotes, isSet, moneyLine, nameOf, splitDifferences, WHY_TEXT } from '../lib/turn'
import { day, dayTime, escrowCode, fullDay, goodsTitle, pol, quantity, same, shortCode, shortHash } from '../lib/format'
import { Icon } from './icons'
import { FileLink } from './FileLink'
import { Address, Card, Mono, Table, Tag, Votes } from './ui'


export const Title = ({ d }) => (
  <div className="deal-title">
    <div>
      <a className="back" href="#/"><Icon name="back" size={17} />My escrows</a>
      <h1>{goodsTitle(d.terms)}</h1>
      <span className="muted"><Mono>{d.terms.ref}</Mono></span>
    </div>
    <div className="deal-money">
      <span className="amount">{pol(d.terms.amount)} POL</span>
      <span className="muted block">{moneyLine(d)}</span>
    </div>
  </div>
)

// Six steps. Each is done, current, stopped, skipped or still to come.
export function Steps({ d }) {
  const paid = d.phase === PHASE.Paid
  const dates = [
    ['Terms', 'Agreed', newestEvent(d, 'Accepted')?.time],
    ['Money', 'Locked', d.lockedAt],
    ['Shipment', 'Sent', d.shippedAt],
    ['Documents', 'Passed', newestEvent(d, 'DocumentsPassed')?.time],
    ['Delivery', 'Confirmed', d.deliveredAt],
    ['Payment', 'Paid', paid && d.closedAt],
  ]
  const at = dates.findIndex(([, , when]) => !when)
  const stopped = {
    [PHASE.Refunded]: 'Refunded',
    [PHASE.Lapsed]: 'Lapsed',
    [PHASE.Arbitration]: 'With the arbitrator',
  }[d.phase] ?? (d.docs === DOCS.Refused && !paid ? 'Refused' : '')
  return (
    <ol className="steps" aria-label="Progress">
      {dates.map(([name, word, when], i) => {
        const kind = when ? 'done' : paid ? 'skipped' : i !== at ? 'later' : stopped ? 'stopped' : 'now'
        const text = { done: `${word} ${day(when || 0)}`, skipped: 'Not needed', later: '', stopped, now: 'Now' }[kind]
        return (
          <li key={name} className={`step step-${kind}`} aria-current={kind === 'now' ? 'step' : undefined}>
            <span className="step-bar" />
            <span className="step-name">{name}</span>
            <span className="step-note">{text}</span>
          </li>
        )
      })}
    </ol>
  )
}

const Condition = ({ name, votes, ok, children }) => (
  <div className={`condition ${ok ? 'condition-met' : ''}`}>
    <div className="row between"><strong>{name}</strong><Votes votes={votes} /></div>
    <span className="hint">{children}</span>
  </div>
)

export function Conditions({ d }) {
  const docsOk = d.docs === DOCS.Passed
  const cameOk = d.deliveredAt > 0
  const byCard = d.how === HOW.CardAccepted
  return (
    <Card>
      <h2>{d.phase === PHASE.Paid ? 'How the money was released' : 'How the money is released'}</h2>
      <div className="conditions">
        <Condition name="The documents pass" votes={docVotes(d)} ok={docsOk}>
          {docsOk ? '2 of 3 attestors agreed' : d.docs === DOCS.Refused ? 'Voted down' : 'Needs 2 of 3 attestors'}
        </Condition>
        <strong className="and">and</strong>
        <Condition name="Delivery is confirmed" votes={deliveryVotes(d)} ok={cameOk}>
          {cameOk ? `Then ${OBJECT_HOURS} hours for the buyer to object` : `Needs 2 of 3 attestors, then ${OBJECT_HOURS} hours`}
        </Condition>
      </div>
      <p className="hint ink">
        {byCard ? (
          <><strong>Released by the card:</strong> the buyer scanned the secret card and accepted on {day(d.closedAt)}.</>
        ) : (
          <><strong>Or sooner:</strong> the buyer scans the secret card from inside the package and accepts. That pays the seller at once, even if the attestors have not finished.</>
        )}
      </p>
    </Card>
  )
}

export function DocumentsCard({ d }) {
  const tag = {
    [DOCS.Checking]: <Tag icon="clock">Being checked</Tag>,
    [DOCS.Passed]: <Tag tone="ok" icon="check">Passed</Tag>,
    [DOCS.Refused]: <Tag tone="bad" icon="x">Refused</Tag>,
  }[d.docs]
  return (
    <Card>
      <div className="row between"><h2>Documents</h2>{tag}</div>
      <Table
        label="Documents"
        head={['Document', 'File', 'Fingerprint on chain']}
        widths={[40, 34, 26]}
        rows={DOC_NAMES.map((name, i) => [name, d.docHashes[i]]).filter(([, hash]) => isSet(hash)).map(([name, hash]) => [
          name, <FileLink hash={hash} deal={d} />, <span title={hash}><Mono>{shortHash(hash)}</Mono></span>,
        ])}
      />
      <p className="hint">The files stay off the blockchain. A matching fingerprint shows a file has not changed. It does not show the file is genuine.</p>
    </Card>
  )
}

export function Terms({ d }) {
  const t = d.terms
  const names = DOC_NAMES.filter((_, i) => t.required[i]).join(', ').toLowerCase()
  const rows = [
    ['Goods', t.goods],
    ['Quantity', quantity(t)],
    ['From', t.origin],
    ['To', t.destination],
    ['Accept and lock by', fullDay(t.setupDeadline)],
    ['Ship by', fullDay(t.shipBy)],
    ['Documents', `${names[0].toUpperCase()}${names.slice(1)}, within 21 days of shipment`],
    ['Expires', fullDay(t.expiry)],
  ]
  if (d.trackingNumber)
    rows.push(['Tracking', <a className="mono" href={trackingPage(d.trackingNumber)} target="_blank" rel="noreferrer">{d.trackingNumber}</a>])
  rows.push(['Escrow code', <CopyCode address={d.address} />])
  return <Card><h2>Terms</h2><Table label="Terms" widths={[36, 64]} rows={rows} /></Card>
}

const CopyCode = ({ address }) => (
  <button
    type="button"
    className="link mono"
    title="Copy the whole code"
    onClick={(e) => {
      const button = e.currentTarget
      navigator.clipboard.writeText(escrowCode(address)).then(() => {
        button.dataset.copied = 'yes'
        setTimeout(() => delete button.dataset.copied, 1500)
      })
    }}
  >
    {shortCode(address)}
  </button>
)

export function People({ d, account }) {
  const attestorNote = (i) => {
    if (d.stakes[i] === 0n && !d.slashed[i]) return 'Not staked yet'
    const lines = []
    if (d.slashed[i]) lines.push(d.stakes[i] === 0n ? 'Lost the whole stake' : 'Lost 20% of the stake')
    else if (d.phase < PHASE.Paid) lines.push(`${pol(d.stakes[i])} POL staked`)
    if (d.docVotes[i]) lines.push(d.docVotes[i] === 1 ? 'Documents: match' : 'Documents: no match')
    if (isSet(d.deliveryVotes[i])) lines.push('Delivery: confirmed')
    return lines
  }
  const people = [
    ['Buyer', d.buyer], ['Seller', d.seller],
    ...d.attestors.map((a, i) => [`Attestor ${i + 1}`, a, attestorNote(i)]),
    ['Arbitrator', d.arbitrator],
  ]
  return (
    <Card>
      <h2>People</h2>
      <ul className="people">
        {people.map(([name, address, note]) => (
          <li key={address}>
            <span>
              {same(address, account) ? <strong>{name} (you)</strong> : name}
              <span className="muted block"><Address value={address} /></span>
            </span>
            <span className="people-note">{[note].flat().map((line) => line && <span key={line} className="block">{line}</span>)}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function Differences({ d }) {
  const seen = new Map()
  for (const e of d.events)
    if (e.name === 'DocumentVote' && !e.args.matches && Number(e.args.round) === d.round)
      for (const { what, says } of splitDifferences(e.args.reason)) {
        const key = `${what}|${says}`
        const others = seen.get(key)?.[2]
        seen.set(key, [what, says, others ? `${others}, ${nameOf(d, e.args.attestor).toLowerCase()}` : nameOf(d, e.args.attestor)])
      }
  return <Table label="Differences" head={['Difference', 'The attestor found', 'Who']} widths={[25, 50, 25]} rows={[...seen.values()]} />
}

export function Activity({ d }) {
  const line = (e) => {
    const a = e.args
    switch (e.name) {
      case 'Accepted': return 'Seller accepted the terms'
      case 'Staked': return `${nameOf(d, a.attestor)} staked ${STAKE_POL} POL`
      case 'Locked': return `Buyer locked ${pol(a.total)} POL`
      case 'Shipped': return <>Seller recorded tracking number <Mono>{a.trackingNumber}</Mono></>
      case 'Presented': return Number(a.round) > 1 ? 'Seller presented corrected documents' : 'Seller presented the documents'
      case 'DocumentVote': return `${nameOf(d, a.attestor)} voted: ${a.matches ? 'the documents match' : 'they do not match'}`
      case 'DocumentsPassed': return 'The documents passed'
      case 'DocumentsRefused': return 'The documents were refused'
      case 'DeliveryVote': return `${nameOf(d, a.attestor)} confirmed delivery`
      case 'DeliveryConfirmed': return `Delivery confirmed. The buyer can object until ${dayTime(Number(a.objectBy))}`
      case 'SentToArbitrator': return `Sent to the arbitrator: ${WHY_TEXT[Number(a.why)].toLowerCase()}`
      case 'Answered': return `${nameOf(d, a.by)} added their side`
      case 'Ruled': return `Arbitrator ruled: ${a.sellerPaid ? 'pay the seller' : 'refund the buyer'}`
      case 'Slashed': return `${nameOf(d, a.attestor)} lost ${pol(a.amount)} POL of the stake`
      case 'Finished': return Number(a.phase) === PHASE.Lapsed ? 'The escrow lapsed' : `${pol(a.amount)} POL paid to the ${Number(a.phase) === PHASE.Paid ? 'seller' : 'buyer'}`
      case 'Collected': return `${nameOf(d, a.who)} collected ${pol(a.amount)} POL`
      default: return e.name
    }
  }
  const rows = [...d.events].reverse().map((e) => [<span className="nowrap">{dayTime(e.time)}</span>, line(e)])
  rows.push([<span className="nowrap">{dayTime(d.createdAt)}</span>, 'Buyer proposed the escrow'])
  return <Card><h2>Activity</h2><Table label="Activity" widths={[26, 74]} rows={rows} /></Card>
}
