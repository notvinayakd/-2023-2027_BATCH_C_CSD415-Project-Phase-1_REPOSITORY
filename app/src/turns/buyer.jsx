import { useEffect, useState } from 'react'
import { go, linkTo, useApp } from '../lib/app'
import { bondOf, escrowAt, feeOf, OBJECT_HOURS, WHY } from '../lib/escrow'
import { reader } from '../lib/wallet'
import { dayTime, fullDay, pol } from '../lib/format'
import { putBundle } from '../lib/files'
import { Proof } from '../components/Proof'
import { Button, Field, Note, Radio, Table } from '../components/ui'
import { Turn } from './Turn'

export function Lock(props) {
  const { d } = props
  const { account, send } = useApp()
  const [balance, setBalance] = useState(null)
  const { amount } = d.terms
  const fee = feeOf(amount)
  const total = amount + fee
  useEffect(() => {
    reader.getBalance(account).then(setBalance, () => {})
  }, [account])

  const lock = () =>
    send({ contract: escrowAt(d.address), method: 'lock', value: total, done: { title: `Done. ${pol(total)} POL is locked`, text: 'The seller can now ship.' } })
  return (
    <Turn
      {...props}
      title={`Lock ${pol(total)} POL in the contract`}
      text={`The seller has accepted and all three attestors have staked. After this, neither you nor the seller can move the money alone. If the seller has not shipped by ${fullDay(d.terms.shipBy)}, you can take it back.`}
      actions={<Button kind="white" icon="lock" onClick={lock}>Lock {pol(total)} POL</Button>}
    >
      <Table label="Cost" widths={[60, 40]} rows={[
        ['Held for the seller', `${pol(amount)} POL`],
        ['Fee for the attestors, 2%', `${pol(fee)} POL`],
        ['Your balance after this', balance === null ? '…' : balance > total ? `${pol(balance - total)} POL` : 'Not enough POL'],
      ]} />
    </Turn>
  )
}

export function Decide(props) {
  const { d } = props
  const hours = Math.min(OBJECT_HOURS, Math.floor((d.now - d.deliveredAt) / 3600))
  return (
    <Turn
      {...props}
      title="Your goods are delivered. Accept them, or report a problem"
      text={`Scan the card from inside the package. If you do nothing, the seller can take the money after ${dayTime(d.objectBy)}.`}
      actions={
        <>
          <Button kind="white" icon="scan" href={linkTo(d.address, 'scan')}>Scan the card</Button>
          <Button kind="outline" href={linkTo(d.address, 'claim')}>Report a problem</Button>
        </>
      }
    >
      <div className="stack-tight">
        <div className="row between small"><span>Delivery confirmed, {dayTime(d.deliveredAt)}</span><span>Seller can be paid, {dayTime(d.objectBy)}</span></div>
        <div className="meter" role="img" aria-label={`${hours} of ${OBJECT_HOURS} hours have passed`}><span style={{ width: `${(100 * hours) / OBJECT_HOURS}%` }} /></div>
        <span className="hint">{hours} of {OBJECT_HOURS} hours have passed</span>
      </div>
      <Note>No card in the package, or the code does not work? Report a problem. Staying silent still pays the seller.</Note>
    </Turn>
  )
}

const REASONS = [
  [WHY.Fraud, 'Fraud', 'The package is empty, or the goods are plainly different'],
  [WHY.NeverArrived, 'Never arrived', 'The courier says delivered, but nothing came'],
  [WHY.FaultyDocuments, 'Faulty documents', 'The attestors passed documents that do not match'],
]

export function ClaimForm(props) {
  const { d } = props
  const { account, send, explainTo, noteSignIn } = useApp()
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState(0)
  const [text, setText] = useState('')
  const [files, setFiles] = useState([])
  const [error, setError] = useState('')
  const bond = bondOf(d.terms.amount)

  const claim = async () => {
    if (!why) return setError('Choose a reason.')
    if (!text.trim()) return setError('Write what happened.')
    setError('')
    let hash
    setBusy(true)
    try {
      hash = await putBundle(files, d, account)
      noteSignIn()
    } catch (error) {
      return explainTo(error, 'The files were not sent')
    } finally {
      setBusy(false)
    }
    const sent = await send({
      contract: escrowAt(d.address),
      method: 'claim',
      args: [why, text.trim(), hash],
      value: bond,
      done: { title: 'Done. The money is frozen', text: 'The arbitrator now decides. The seller can give their side.' },
    })
    if (sent) go(`/e/${d.address}`)
    return undefined
  }

  return (
    <Turn {...props} title="What is wrong?" text="Your claim freezes the money until the arbitrator decides.">
      <fieldset>
        <legend>Reason</legend>
        {REASONS.map(([value, title, hint]) => (
          <Radio key={value} name="why" title={title} checked={why === value} onChange={() => { setWhy(value); setError('') }}>{hint}</Radio>
        ))}
      </fieldset>
      <p className="hint">Poor quality or part damage is not a reason to stop payment, as in a real Letter of Credit. Take that up with the seller or your insurer.</p>
      <Field label="What happened" multiline rows={4} maxLength={600} hint="This text is saved on the blockchain, where anyone can read it." value={text} onChange={(e) => { setText(e.target.value); setError('') }} />
      <Proof files={files} onChange={setFiles} hint="An unboxing video, or photos of the package, seal and contents" />
      <Note><strong>You post a {pol(bond)} POL bond, 5% of the amount.</strong> You get it back if the arbitrator agrees with you. If not, it goes to the seller.</Note>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div className="row">
        <Button onClick={claim} disabled={busy}>Send claim and post {pol(bond)} POL</Button>
        <Button kind="plain" href={linkTo(d.address)}>Go back</Button>
      </div>
    </Turn>
  )
}

export function Refund(props) {
  const { d } = props
  const { send } = useApp()
  const total = d.terms.amount + feeOf(d.terms.amount)
  const refund = () =>
    send({ contract: escrowAt(d.address), method: 'refund', done: { title: 'Done. Your money is back', text: 'This escrow is finished.' } })
  return (
    <Turn
      {...props}
      title="Take your money back"
      text={d.shippedAt
        ? `The seller did not present matching documents by ${fullDay(d.presentBy)}. You get back ${pol(d.terms.amount)} POL, and the part of the fee that no attestor earned.`
        : `The seller did not ship by ${fullDay(d.terms.shipBy)}. You get back all ${pol(total)} POL.`}
      actions={<Button kind="white" onClick={refund}>Get my refund</Button>}
    />
  )
}
