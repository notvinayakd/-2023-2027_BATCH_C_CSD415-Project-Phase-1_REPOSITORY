import { useState } from 'react'
import { ethers } from 'ethers'
import { useApp } from '../lib/app'
import { DOC_NAMES, escrowAt, STAKE } from '../lib/escrow'
import { STAKE_POL, TESTING } from '../lib/config'
import { deliveredTime, isDelivered, proveRecord, trackingPage } from '../lib/courier'
import { joinDifferences } from '../lib/turn'
import { dayTime, fullDay, pol, quantity, shortHash } from '../lib/format'
import { FileLink } from '../components/FileLink'
import { Icon } from '../components/icons'
import { Button, Field, Mono, Note, Table } from '../components/ui'
import { Turn } from './Turn'

export function Stake(props) {
  const { d } = props
  const { send } = useApp()
  const stake = () =>
    send({ contract: escrowAt(d.address), method: 'stake', value: STAKE, done: { title: `Done. ${STAKE_POL} POL is staked`, text: 'You get it back when the escrow ends, if you vote honestly and in time.' } })
  return (
    <Turn
      {...props}
      title={`Stake ${STAKE_POL} POL to join this escrow`}
      text="Your stake is your promise to vote honestly on the documents and on delivery. The buyer can lock the money only after all three attestors have staked."
      actions={<Button kind="white" onClick={stake}>Stake {STAKE_POL} POL</Button>}
    >
      <Table label="Stake rules" head={['What happens', 'To your stake']} widths={[50, 50]} rows={[
        ['You vote with the final result', 'You share the 2% fee and get your stake back'],
        ['You do not judge the documents in time', 'You lose 20% of your stake'],
        ['The arbitrator rules your vote false', 'You lose the whole stake'],
        ['The escrow lapses before the money is locked', 'You get your stake back'],
      ]} />
    </Turn>
  )
}

const checksFor = ({ terms: t }) => [
  ['Goods', t.goods, [0, 1]],
  ['Quantity', quantity(t), [1, 2]],
  ['Amount', `${pol(t.amount)} POL`, [0]],
  ['Route', `${t.origin} to ${t.destination}`, [2]],
  ['Shipped', `By ${fullDay(t.shipBy)}`, [2]],
].map(([what, says, where]) => ({ what, says, where: where.filter((i) => t.required[i]) })).filter((c) => c.where.length)

const SHORT_NAMES = ['invoice', 'packing list', 'transport document']

export function Examine(props) {
  const { d } = props
  const { send } = useApp()
  const [marks, setMarks] = useState({}) // what -> 'same' | 'differs'
  const [found, setFound] = useState({}) // what -> what the document says
  const [error, setError] = useState('')
  const checks = checksFor(d)
  const mark = (what, value) => {
    setMarks({ ...marks, [what]: value })
    setError('')
  }

  const vote = (matches) => {
    const open = checks.filter((c) => !marks[c.what])
    const wrong = checks.filter((c) => marks[c.what] === 'differs')
    if (matches && open.length) return setError(`Compare every line first. Still open: ${open.map((c) => c.what.toLowerCase()).join(', ')}.`)
    if (matches && wrong.length) return setError('You marked a line as different, so you cannot pass the documents.')
    if (!matches && !wrong.length) return setError('Mark the line that differs first.')
    const silent = wrong.find((c) => !found[c.what]?.trim())
    if (!matches && silent) return setError(`Write what the document says for ${silent.what.toLowerCase()}.`)
    setError('')
    const reason = matches ? '' : joinDifferences(wrong.map((c) => ({ what: c.what, says: found[c.what].trim().replace(/\s+/g, ' ') })))
    return send({
      contract: escrowAt(d.address),
      method: 'voteDocuments',
      args: [d.round, matches, reason],
      done: { title: 'Done. Your vote is recorded', text: 'Two matching votes decide.' },
    })
  }

  return (
    <Turn {...props} title="Do the documents match the terms?" text="Open each file and compare it with what the buyer asked for. Judge the documents only, not the quality of the goods.">
      <div className="doc-buttons">
        {DOC_NAMES.map((name, i) => d.terms.required[i] && (
          <span key={name} className="doc-button"><Icon name="doc" size={19} /><span>{name}<span className="hint block"><FileLink hash={d.docHashes[i]} deal={d} /></span></span></span>
        ))}
      </div>
      <Table
        label="Comparison"
        head={['Check', 'The terms say', 'Look in', 'Your check']}
        widths={[14, 30, 25, 31]}
        rows={checks.map(({ what, says, where }) => {
          const list = where.map((i) => SHORT_NAMES[i]).join(', ')
          return [
            what,
            says,
            list[0].toUpperCase() + list.slice(1),
            <div className="stack-tight">
              <div className="choice" role="group" aria-label={what}>
                <button type="button" aria-pressed={marks[what] === 'same'} onClick={() => mark(what, 'same')}>Matches</button>
                <button type="button" aria-pressed={marks[what] === 'differs'} className="choice-bad" onClick={() => mark(what, 'differs')}>Differs</button>
              </div>
              {marks[what] === 'differs' && <Field label="The document says" maxLength={120} value={found[what] ?? ''} onChange={(e) => setFound({ ...found, [what]: e.target.value })} />}
            </div>,
          ]
        })}
      />
      <Note tone="ok" icon="check">The app opens a file only if it matches its fingerprint on the blockchain, and the contract took them in time.</Note>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div className="row">
        <Button onClick={() => vote(true)}>Vote: the documents match</Button>
        <Button kind="danger" onClick={() => vote(false)}>Vote: they do not match</Button>
      </div>
      <p className="hint">If you vote that they do not match, the seller sees what differs and can fix it. Your vote is final and public.</p>
    </Turn>
  )
}

// The courier writes "Singapore, Singapore" as "Singapore".
const place = (text) => [...new Set(text.toLowerCase().split(',').map((x) => x.trim()))].join(', ')
const samePlace = (a, b) => place(a) === place(b)

// The local chain's clock can be moved for testing, and then it no longer agrees
// with the courier's.
const clockMoved = (d) => TESTING && Math.abs(d.now - Date.now() / 1000) > 600
const SLACK = TESTING ? 600 : 0 // that clock also runs a little ahead by itself

export function ConfirmDelivery(props) {
  const { d } = props
  const { send } = useApp()
  const [proof, setProof] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const check = async () => {
    setBusy(true)
    setError(null)
    setProof(null)
    try {
      setProof(await proveRecord(d.trackingNumber))
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const head = {
    title: 'The courier says it is delivered. Prove it, then vote',
    text: 'Your zkTLS checker opens the courier’s website itself and proves what it said, so you do not have to take anybody’s word for it.',
  }
  if (!proof)
    return (
      <Turn {...props} {...head}>
        <div className="row">
          <Button onClick={check} disabled={busy}>{busy ? 'Proving…' : 'Check with zkTLS'}</Button>
          <Button kind="plain" href={trackingPage(d.trackingNumber)} target="_blank">Open the courier’s page</Button>
        </div>
        {error && (
          <Note tone="bad">
            <strong>{error.message}</strong>{' '}
            {error.notRunning
              ? <>Start it, then try again. The steps are in <Mono>zktls/README.md</Mono>.</>
              : 'Nothing was voted. You can try again.'}
          </Note>
        )}
        <p className="hint">This usually takes a few seconds.</p>
      </Turn>
    )

  const r = proof.record
  const at = deliveredTime(r)
  const checks = [
    ['It says Delivered', `Status: ${r.status}`, isDelivered(r)],
    clockMoved(d)
      ? ['Delivered after the money was locked', 'Not compared, because the test chain’s clock was moved', true]
      : ['Delivered after the money was locked', `Locked on ${dayTime(d.lockedAt)}`, at >= d.lockedAt - SLACK],
    ['Quantity matches', quantity(d.terms), r.packages === d.terms.packages && Math.round(r.weightKg * 1000) === d.terms.weightGrams],
    ['Destination matches', d.terms.destination, samePlace(r.destination, d.terms.destination)],
  ]
  const good = checks.every(([, , ok]) => ok)
  const vote = () =>
    send({
      contract: escrowAt(d.address),
      method: 'voteDelivered',
      args: [ethers.getBytes(`0x${r.recordHash}`)],
      done: { title: 'Done. You confirmed delivery', text: 'When two attestors agree, the buyer has 72 hours to object.' },
    })
  return (
    <Turn {...props} {...head}>
      <Note tone="ok" icon="check"><strong>Proven.</strong> <Mono>{proof.site}</Mono> really sent this page. Checked with TLSNotary in {(proof.tookMs / 1000).toFixed(1)} seconds.</Note>
      <div className="two">
        <div>
          <h3>What the courier’s record says</h3>
          <Table label="Courier record" widths={[38, 62]} rows={[
            ['Tracking', <Mono>{r.trackingNo}</Mono>],
            ['Status', <strong>{r.status}</strong>],
            ['When', dayTime(at)],
            ['Quantity', quantity({ packages: r.packages, weightGrams: r.weightKg * 1000 })],
            ['To', r.destination],
            ['Fingerprint', <span title={r.recordHash}><Mono>{shortHash(r.recordHash)}</Mono></span>],
          ]} />
        </div>
        <div>
          <h3>What the app checked</h3>
          <ul className="checks">
            {checks.map(([title, hint, ok]) => (
              <li key={title} className={ok ? '' : 'check-bad'}><Icon name={ok ? 'check' : 'x'} size={21} /><span><strong>{title}</strong><span className="hint block">{hint}</span></span></li>
            ))}
          </ul>
        </div>
      </div>
      {!good && <Note tone="bad">The record does not fit this escrow. Do not confirm it.</Note>}
      <div className="row">
        <Button onClick={vote} disabled={!good}>Vote: delivered</Button>
        <Button kind="plain" onClick={check} disabled={busy}>Check again</Button>
      </div>
      <p className="hint">The proof shows what the courier said. It cannot show what was in the package.</p>
    </Turn>
  )
}
