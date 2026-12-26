import { useState } from 'react'
import { useApp } from '../lib/app'
import { escrowAt, feeOf } from '../lib/escrow'
import { docVotes, isSet, nameOf, WHY_TEXT } from '../lib/turn'
import { day, fullDay, pol, same, shortHash } from '../lib/format'
import { Differences } from '../components/deal'
import { ProofLinks } from '../components/Proof'
import { Button, Check, Mono, Radio, Table } from '../components/ui'
import { Turn } from './Turn'

// Everything one side has told the arbitrator, oldest first.
export function Said({ d, who }) {
  const isBuyer = same(who, d.buyer)
  const list = d.events.filter((e) =>
    e.name === 'Answered' ? same(e.args.by, who) : e.name === 'SentToArbitrator' && e.args.statement && isBuyer === (Number(e.args.why) <= 3)
  )
  return (
    <div className="said">
      <h3>The {isBuyer ? 'buyer' : 'seller'}</h3>
      {list.length === 0 && <span className="hint">Has not said anything yet</span>}
      {list.map((e) => (
        <div key={`${e.tx}${e.name}`}>
          <p>“{e.args.statement}”</p>
          <ProofLinks hash={e.args.evidenceHash} deal={d} />
          <span className="hint block">Added on {day(e.time)}</span>
        </div>
      ))}
      {isBuyer && d.bond > 0n && <span className="hint">Bond posted: {pol(d.bond)} POL</span>}
    </div>
  )
}

const Money = ({ rows }) =>
  rows.map(([a, b]) => <span key={a} className="ruling-line"><span>{a}</span><span className="nowrap">{b}</span></span>)

export function Rule(props) {
  const { d } = props
  const { send } = useApp()
  const [seller, setSeller] = useState(null)
  const [lies, setLies] = useState([false, false, false])
  const [error, setError] = useState('')
  const fee = feeOf(d.terms.amount)
  const main = `${pol(d.terms.amount - fee)} POL`
  const bond = `${pol(d.bond)} POL`

  const voted = d.attestors.map((_, i) => d.docVotes[i] > 0 || isSet(d.deliveryVotes[i]))
  const who = (test) => d.attestors.map((_, i) => i).filter(test).map((i) => i + 1).join(' and ') || 'nobody'
  const deliveredBy = (i) => isSet(d.deliveryVotes[i])
  const votes = [['The documents match', `Attestor ${who((i) => d.docVotes[i] === 1)}`, 'See Documents below']]
  if (docVotes(d).includes('n')) votes.push(['They do not match', `Attestor ${who((i) => d.docVotes[i] === 2)}`, 'See the differences'])
  if (d.attestors.some((_, i) => deliveredBy(i)))
    votes.push(['The package was delivered', `Attestor ${who(deliveredBy)}`, <>Record <Mono>{shortHash(d.deliveryVotes.find((h) => isSet(h)))}</Mono></>])

  const rule = () => {
    if (seller === null) return setError('Choose a ruling.')
    setError('')
    return send({
      contract: escrowAt(d.address),
      method: 'rule',
      args: [seller, lies],
      done: { title: 'Done. Your ruling is final', text: `The money went to the ${seller ? 'seller' : 'buyer'}.` },
    })
  }

  return (
    <Turn {...props} title={d.why <= 3 ? `The buyer claims: ${WHY_TEXT[d.why].toLowerCase()}` : WHY_TEXT[d.why]} text="Look at what each side put on record, then rule. Your ruling moves the money at once and cannot be undone.">
      <div className="two"><Said d={d} who={d.buyer} /><Said d={d} who={d.seller} /></div>
      {d.round > 0 && <Table label="Votes" head={['The attestors voted', 'Who', 'Check it']} widths={[36, 30, 34]} rows={votes} />}
      {docVotes(d).includes('n') && <Differences d={d} />}
      <fieldset>
        <legend className="legend-big">Your ruling</legend>
        <div className="two">
          <Radio name="ruling" title="Pay the seller" checked={seller === true} onChange={() => { setSeller(true); setError('') }}>
            <Money rows={[['Seller gets', main], ...(d.bond ? [['And the buyer’s bond', bond]] : []), ['Your fee, 2%', `${pol(fee)} POL`]]} />
          </Radio>
          <Radio name="ruling" title="Refund the buyer" checked={seller === false} onChange={() => { setSeller(false); setError('') }}>
            <Money rows={[['Buyer gets', main], ...(d.bond ? [['And the bond back', bond]] : []), ['Your fee, 2%', `${pol(fee)} POL`]]} />
          </Radio>
        </div>
      </fieldset>
      {voted.some(Boolean) && (
        <fieldset>
          <legend className="legend-big">Was any vote false?</legend>
          <span className="hint">Tick only a vote you are sure was a lie. That attestor loses the whole stake.</span>
          <div className="row">
            {d.attestors.map((a, i) => voted[i] && (
              <Check key={a} title={nameOf(d, a)} checked={lies[i]} onChange={() => setLies(lies.map((x, j) => (i === j ? !x : x)))} />
            ))}
          </div>
        </fieldset>
      )}
      {error && <span className="field-error" role="alert">{error}</span>}
      <div><Button onClick={rule}>Record my ruling</Button></div>
      <p className="hint">If you do not rule by {fullDay(d.ruleBy)}, {d.deliveredAt ? 'the seller can be paid, because delivery was confirmed' : 'the buyer can be refunded, because delivery was never confirmed'}.</p>
    </Turn>
  )
}
