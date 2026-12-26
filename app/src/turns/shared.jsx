import { useState } from 'react'
import { useApp } from '../lib/app'
import { escrowAt } from '../lib/escrow'
import { WHY_TEXT } from '../lib/turn'
import { fullDay, pol } from '../lib/format'
import { putBundle } from '../lib/files'
import { Differences } from '../components/deal'
import { Proof } from '../components/Proof'
import { Button, Field } from '../components/ui'
import { Said } from './arbitrator'
import { Turn } from './Turn'

// A statement with proof files, sent to the arbitrator.
function Statement({ d, label, button, onSend }) {
  const { account, explainTo, noteSignIn } = useApp()
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [files, setFiles] = useState([])
  const [error, setError] = useState('')
  const submit = async () => {
    if (!text.trim()) return setError('Write something first.')
    setError('')
    setBusy(true)
    try {
      const hash = await putBundle(files, d, account)
      noteSignIn()
      await onSend(text.trim(), hash)
    } catch (error) {
      explainTo(error, 'The files were not sent')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Field label={label} multiline rows={4} maxLength={600} hint="This text is saved on the blockchain, where anyone can read it." value={text} error={error} onChange={(e) => { setText(e.target.value); setError('') }} />
      <Proof files={files} onChange={setFiles} hint="PDF, photo or video" />
      <div><Button onClick={submit} disabled={busy}>{button}</Button></div>
    </>
  )
}

export function Answer(props) {
  const { d } = props
  const { send } = useApp()
  const answer = (text, hash) =>
    send({ contract: escrowAt(d.address), method: 'answer', args: [text, hash], done: { title: 'Done. The arbitrator can read it', text: 'You can wait for the ruling now.' } })
  return (
    <Turn {...props} title="Give your side to the arbitrator" text={`Reason: ${WHY_TEXT[d.why].toLowerCase()}. The money is frozen until the arbitrator rules, by ${fullDay(d.ruleBy)}.`}>
      <div className="two"><Said d={d} who={d.buyer} /><Said d={d} who={d.seller} /></div>
      <Statement d={d} label="Your side" button="Send my side" onSend={answer} />
    </Turn>
  )
}

export function AskArbitrator({ d }) {
  const { send } = useApp()
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <div className="row"><Button kind="plain" onClick={() => setOpen(true)}>Ask the arbitrator instead</Button><span className="hint">If you think the attestors are wrong</span></div>
    )
  return (
    <div className="stack boxed">
      <h3>Ask the arbitrator</h3>
      <Statement
        d={d}
        label="Why are the documents right?"
        button="Send it to the arbitrator"
        onSend={(text, hash) => send({ contract: escrowAt(d.address), method: 'askArbitrator', args: [text, hash], done: { title: 'Done. The arbitrator will decide', text: 'The money stays frozen until then.' } })}
      />
    </div>
  )
}

export function AskTurn(props) {
  return (
    <Turn {...props} title="Ask the arbitrator, or let the refusal stand" text={`Your documents were refused after the last day to replace them. If you think they were right, ask the arbitrator by ${fullDay(props.d.askBy)}. Otherwise the buyer gets the money back.`}>
      <Differences d={props.d} />
      <AskArbitrator d={props.d} />
    </Turn>
  )
}

// Turns that are one sentence and one button.
function OneButton({ title, text, button, method, done, ...props }) {
  const { d } = props
  const { send } = useApp()
  const press = () =>
    send({ contract: escrowAt(d.address), method, done: { title: done, text: 'It is on the blockchain now.' } })
  return <Turn {...props} title={title} text={text} actions={<Button kind="white" onClick={press}>{button}</Button>} />
}

export function Collect(props) {
  const amount = `${pol(props.d.owed)} POL`
  return (
    <OneButton
      {...props}
      method="collect"
      title={`Collect ${amount}`}
      text="The escrow has ended. This is your stake with your share of the fee, or a payment your wallet did not take the first time."
      button={`Collect ${amount}`}
      done={`Done. You collected ${amount}`}
    />
  )
}

export const Lapse = (props) => (
  <OneButton
    {...props}
    method="lapse"
    title="Free your stake"
    text="The money was not locked in time, so this escrow is over. Closing it frees every stake. After that, collect yours."
    button="Close the escrow"
    done="Done. The stakes are free"
  />
)

export const Escalate = (props) => (
  <OneButton
    {...props}
    method="escalate"
    title="Send it to the arbitrator"
    text={props.d.deliverBy
      ? 'The attestors did not confirm delivery in time. The arbitrator looks at both sides and decides.'
      : 'Fewer than two attestors agreed on the documents in time. Those who did not vote lose 20% of their stake, and the arbitrator decides.'}
    button="Send it to the arbitrator"
    done="Done. The arbitrator will decide"
  />
)

export const Force = (props) => (
  <OneButton
    {...props}
    method="forceRuling"
    title="The arbitrator did not rule in time"
    text={props.d.deliveredAt
      ? 'Delivery was confirmed, so the seller is paid and any bond goes back to the buyer.'
      : 'Delivery was never confirmed, so the buyer is refunded.'}
    button="Close the escrow"
    done="Done. The escrow is closed"
  />
)
