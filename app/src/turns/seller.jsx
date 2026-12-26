import { useEffect, useState } from 'react'
import { TESTING, COURIER_URL, NETWORK } from '../lib/config'
import { useApp } from '../lib/app'
import { cardHash, DOC_NAMES, escrowAt } from '../lib/escrow'
import { cardText, newSecret, spaced } from '../lib/card'
import { about, DOC_ACCEPT, fingerprint, putAll, readFile, sizeText } from '../lib/files'
import { sampleDocuments } from '../lib/sampleDocs'
import { fullDay, pol } from '../lib/format'
import { Differences } from '../components/deal'
import { FileRow } from '../components/FileRow'
import { Card as SecretCard, Qr } from '../components/SecretCard'
import { Button, Check, Field, Note, TestTag } from '../components/ui'
import { AskArbitrator } from './shared'
import { Turn } from './Turn'

export function AcceptTerms(props) {
  const { d } = props
  const { send } = useApp()
  const accept = () =>
    send({ contract: escrowAt(d.address), method: 'accept', done: { title: 'Done. You accepted the terms', text: 'The three attestors can now stake.' } })
  return (
    <Turn
      {...props}
      title="Read the terms, then accept them"
      text="Accepting proves this wallet is yours and that you agree to every term on this page. It costs only the network fee. The attestors then stake, and the buyer locks the money."
      actions={<><Button kind="white" onClick={accept}>Accept these terms</Button><Button kind="outline" href="#/">Not now</Button></>}
    />
  )
}

// The secret lives only in this page's memory: it survives moving around the
// app, but not closing or reloading the page. It is never saved or sent.
const secrets = new Map()
const secretFor = (d) => {
  const key = `${d.address}:${d.lockedAt}`
  if (!secrets.has(key)) secrets.set(key, newSecret())
  return secrets.get(key)
}

const Step = ({ n, title, children }) => (
  <div className="numbered">
    <span className="number">{n}</span>
    <div className="numbered-body"><h3>{title}</h3>{children}</div>
  </div>
)

export function Ship(props) {
  const { d } = props
  const { send } = useApp()
  const [tracking, setTracking] = useState('')
  const [sealed, setSealed] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const secret = secretFor(d)
  const number = tracking.trim().toUpperCase()

  const record = () => {
    if (!/^[0-9A-Z-]{5,40}$/.test(number)) return setError('Enter the number the courier gave you, such as TRK-48210937.')
    if (!sealed) return setError('First tick that the card is sealed inside.')
    setError('')
    return send({
      contract: escrowAt(d.address),
      method: 'ship',
      args: [number, cardHash(d.address, NETWORK.chainId, secret)],
      done: { title: 'Done. The shipment is recorded', text: 'Next, present your documents.' },
    })
  }

  return (
    <Turn {...props} title="Put the card in the package, then hand it over" text="Do all three steps before the courier picks the package up.">
      <Step n={1} title="Enter the tracking number">
        <Field label="Tracking number from DemoShip Courier" mono placeholder="TRK-48210937" hint="Each number works for one escrow only." value={tracking} onChange={(e) => { setTracking(e.target.value); setError('') }} />
        <p className="hint">Book the package at <a href={COURIER_URL} target="_blank" rel="noreferrer">DemoShip Courier</a>. The packages, weight and destination must be the same as in the terms.</p>
      </Step>
      <Step n={2} title="Print the secret card and seal it inside">
        <div className="card-step">
          <div className="mini-card"><Qr text={cardText(d.address, secret)} size={76} label="Secret QR code" /><span>Secret card<br /><span className="nowrap">{d.terms.ref}</span></span></div>
          <div className="stack">
            <p>The buyer scans it to pay you as soon as the goods arrive. Do not photograph it or send it.</p>
            <div className="row"><Button kind="plain" icon="print" onClick={() => window.print()}>Print the card</Button></div>
          </div>
        </div>
        <Note>The secret was made in this browser. TrustLC never receives or keeps it. If you close or reload this page before step 3, print a new card.</Note>
        {TESTING && (
          <div className="test-row">
            <Button kind="small" onClick={() => navigator.clipboard.writeText(spaced(secret)).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy the code'}</Button>
            <span className="hint">So one person can play the buyer too.</span>
            <TestTag />
          </div>
        )}
      </Step>
      <Step n={3} title="Record the shipment">
        <p>This saves the tracking number and a fingerprint of the secret. The secret itself is never sent.</p>
        <Check title="The card is sealed inside the package" checked={sealed} onChange={(e) => { setSealed(e.target.checked); setError('') }} />
        {error && <span className="field-error" role="alert">{error}</span>}
        <div><Button onClick={record}>Record shipment</Button></div>
      </Step>
      <SecretCard address={d.address} reference={d.terms.ref} secret={secret} />
    </Turn>
  )
}

export function Present(props) {
  const { d, turn } = props
  const { account, send, setToast, explainTo, noteSignIn } = useApp()
  const [busy, setBusy] = useState(false)
  const again = turn.key === 'fix'
  const [files, setFiles] = useState([null, null, null])
  const [error, setError] = useState('')
  const needed = d.terms.required

  const set = (i, file) => setFiles((old) => old.map((f, j) => (i === j ? file : f)))
  const choose = (i) => async (list) => {
    try {
      setError('')
      set(i, await readFile(list[0]))
    } catch (e) {
      setError(`${DOC_NAMES[i]}: ${e.message}`)
    }
  }
  const samples = async (wrong) => {
    const docs = await Promise.all(sampleDocuments(d, wrong).map(async (doc) => ({ ...doc, size: doc.bytes.length, hash: await fingerprint(doc.bytes) })))
    setFiles(docs.map((doc, i) => (needed[i] ? doc : null)))
    setError('')
  }

  const present = async () => {
    const missing = DOC_NAMES.filter((_, i) => needed[i] && !files[i] && !again)
    if (missing.length) return setError(`Still missing: ${missing.join(', ').toLowerCase()}.`)
    if (again && !files.some(Boolean)) return setError('Replace the document that was wrong first.')
    // Files not replaced this time keep their old fingerprint.
    const hashes = files.map((f, i) => f?.hash ?? d.docHashes[i])
    // First the files, then the fingerprints: the attestors can then always open them.
    setBusy(true)
    setToast({ icon: 'up', title: 'Sending your files', text: 'Your wallet may ask you to sign in first. That costs nothing.', stay: true })
    try {
      await putAll(files.filter(Boolean), d, account)
      noteSignIn()
    } catch (error) {
      return explainTo(error, 'The files were not sent')
    } finally {
      setBusy(false)
    }
    return send({
      contract: escrowAt(d.address),
      method: 'present',
      args: [hashes],
      done: { title: 'Done. Your documents are presented', text: 'The attestors have 5 days to check them.' },
    })
  }

  return (
    <Turn
      {...props}
      title={again ? 'Fix the documents and present again' : 'Present your documents'}
      text={again
        ? `The attestors found a difference between your documents and the terms. The money stays locked while you fix it, until ${fullDay(d.presentBy)}.`
        : 'The attestors compare them with the terms on this page. If something is wrong, you can fix it and present again until the deadline.'}
    >
      {again && <Differences d={d} />}
      <div className="stack-tight">
        {DOC_NAMES.map((name, i) =>
          needed[i] && (
            <FileRow
              key={name}
              title={name}
              accept={DOC_ACCEPT}
              detail={files[i] ? `${files[i].name}, ${sizeText(files[i].size)}` : again ? <OldFile d={d} hash={d.docHashes[i]} /> : 'PDF or photo, up to 10 MB'}
              filled={!!files[i]}
              action={files[i] || again ? 'Replace' : 'Choose file'}
              onFiles={choose(i)}
            />
          )
        )}
      </div>
      {TESTING && (
        <div className="test-row">
          <Button kind="small" onClick={() => samples(false)}>Use sample documents</Button>
          <Button kind="small" onClick={() => samples(true)}>Use samples with a mistake</Button>
          <TestTag />
        </div>
      )}
      <Note tone="ok" icon="lock">The three attestors and the arbitrator need to read these files. Nobody else can open them, and only their fingerprints go on the blockchain.</Note>
      {error && <span className="field-error" role="alert">{error}</span>}
      <div className="row">
        <Button onClick={present} disabled={busy}>{again ? 'Present again' : 'Present documents'}</Button>
      </div>
      {again && <AskArbitrator d={d} />}
    </Turn>
  )
}

function OldFile({ d, hash }) {
  const { account } = useApp()
  const [name, setName] = useState('')
  useEffect(() => {
    about(hash, d, account).then((f) => setName(f?.name ?? ''), () => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, account])
  return <>Keeps {name || 'your earlier file'} unless you replace it</>
}

export function Release(props) {
  const { d } = props
  const { send } = useApp()
  const release = () =>
    send({ contract: escrowAt(d.address), method: 'release', done: { title: `Done. You were paid ${pol(d.terms.amount)} POL`, text: 'This escrow is finished.' } })
  return (
    <Turn
      {...props}
      title={`Take your ${pol(d.terms.amount)} POL`}
      text="Delivery was confirmed and the buyer raised no claim in 72 hours. A blockchain does nothing by itself, so somebody has to press this. The money can only go to you."
      actions={<Button kind="white" onClick={release}>Get paid {pol(d.terms.amount)} POL</Button>}
    />
  )
}
