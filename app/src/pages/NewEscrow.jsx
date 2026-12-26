import { useEffect, useState } from 'react'
import { ethers } from 'ethers'
import { DEMO_WALLETS, TESTING } from '../lib/config'
import { go, useApp } from '../lib/app'
import { chainNow, DOC_NAMES, feeOf, MAX_AMOUNT, registry } from '../lib/escrow'
import { pol, same } from '../lib/format'
import { Button, Card, Check, Field, Table, TestTag } from '../components/ui'

const DAY = 86400
const DOC_HINTS = ['Amount, goods and both parties', 'Packages and weight', 'Shipment date, origin and destination']
const PEOPLE = [['seller', 'Seller’s wallet'], ['a1', 'Attestor 1'], ['a2', 'Attestor 2'], ['a3', 'Attestor 3'], ['arbitrator', 'Arbitrator']]

// Dates mean the end of that day, in the person's own time zone.
const toInput = (t) => {
  const d = new Date(t * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const endOfDay = (text) => Math.floor(new Date(`${text}T23:59:59`).getTime() / 1000)

const EMPTY = { ref: '', amount: '', goods: '', packages: '', kg: '', origin: '', destination: '', setup: '', ship: '', expiry: '', ruling: '5', seller: '', a1: '', a2: '', a3: '', arbitrator: '' }
const EXAMPLE = { ref: 'KOC-RTM-0014', amount: '1.5', goods: 'Black pepper, whole', packages: '12', kg: '184.5', origin: 'Kochi, India', destination: 'Rotterdam, Netherlands' }

const toWei = (text) => {
  try {
    return ethers.parseEther(text.trim())
  } catch {
    return null
  }
}
const whole = (text) => (/^\d+$/.test(text.trim()) ? Number(text) : 0)

// One sentence for every field that is not right yet.
function check(f, docs, account, now) {
  const e = {}
  for (const k of ['ref', 'goods', 'origin', 'destination']) if (!f[k].trim()) e[k] = 'Fill this in.'
  const wei = toWei(f.amount)
  if (!wei || wei <= 0n) e.amount = 'Enter an amount, such as 1.5.'
  else if (wei > MAX_AMOUNT) e.amount = `At most ${pol(MAX_AMOUNT)} POL, twice one attestor’s stake.`
  if (whole(f.packages) < 1 || whole(f.packages) > 1e6) e.packages = 'Enter a whole number.'
  const kg = Number(f.kg)
  if (!(kg >= 0.001 && kg < 1e9)) e.kg = 'Enter a weight in kg.'
  if (!docs.some(Boolean)) e.docs = 'Choose at least one document.'
  if (!f.setup || endOfDay(f.setup) <= now) e.setup = 'Choose today or later.'
  if (!f.ship || (f.setup && f.ship <= f.setup)) e.ship = 'Must be after the date the money is locked.'
  if (!f.expiry || (f.ship && f.expiry <= f.ship)) e.expiry = 'Must be after the shipping date.'
  if (whole(f.ruling) < 1 || whole(f.ruling) > 60) e.ruling = 'From 1 to 60 days.'
  PEOPLE.forEach(([k], i) => {
    const a = f[k].trim()
    if (!ethers.isAddress(a)) e[k] = 'This is not a wallet address.'
    else if (same(a, account)) e[k] = 'This is your own wallet.'
    else if (PEOPLE.slice(0, i).some(([other]) => same(f[other].trim(), a))) e[k] = 'This wallet is already named above.'
  })
  return e
}

export default function NewEscrow() {
  const { account, connect, send } = useApp()
  const [f, setF] = useState(EMPTY)
  const [docs, setDocs] = useState([true, true, true])
  const [now, setNow] = useState(0)
  const [shown, setShown] = useState({}) // fields left at least once, or all after a press
  const [sending, setSending] = useState(false)

  // Dates start from the chain's clock, which the testing tools can move.
  useEffect(() => {
    chainNow().then((t) => {
      setNow(t)
      setF((old) => (old.setup ? old : { ...old, setup: toInput(t + 5 * DAY), ship: toInput(t + 10 * DAY), expiry: toInput(t + 36 * DAY) }))
    }, () => {})
  }, [])

  const errors = check(f, docs, account, now)
  const bind = (k) => ({
    value: f[k],
    onChange: (e) => setF({ ...f, [k]: e.target.value }),
    onBlur: () => setShown((s) => ({ ...s, [k]: f[k] !== '' })),
    error: shown.all || shown[k] ? errors[k] : '',
  })
  const wei = errors.amount ? 0n : toWei(f.amount)

  const demoWallets = () => {
    // Skips the connected wallet, so any demo account can play the buyer.
    const all = [DEMO_WALLETS.seller, ...DEMO_WALLETS.attestors, DEMO_WALLETS.arbitrator, DEMO_WALLETS.buyer].filter((a) => !same(a, account))
    setF({ ...f, seller: all[0], a1: all[1], a2: all[2], a3: all[3], arbitrator: all[4] })
  }

  const propose = async () => {
    setShown({ all: true })
    if (Object.keys(errors).length) {
      setTimeout(() => document.querySelector('[aria-invalid="true"]')?.focus())
      return
    }
    setSending(true)
    const contract = registry()
    const receipt = await send({
      contract,
      method: 'propose',
      args: [
        f.seller.trim(),
        f.arbitrator.trim(),
        [f.a1.trim(), f.a2.trim(), f.a3.trim()],
        {
          ref: f.ref.trim(),
          goods: f.goods.trim(),
          origin: f.origin.trim(),
          destination: f.destination.trim(),
          packages: whole(f.packages),
          weightGrams: Math.round(Number(f.kg) * 1000),
          requiredDocs: docs.reduce((sum, on, i) => sum + (on ? 1 << i : 0), 0),
          amount: wei,
          setupDeadline: endOfDay(f.setup),
          shipBy: endOfDay(f.ship),
          expiry: endOfDay(f.expiry),
          arbitrationWindow: whole(f.ruling) * DAY,
        },
      ],
      done: { title: 'Done. The escrow is proposed', text: 'The seller can now read the terms and accept.' },
    })
    setSending(false)
    if (!receipt) return
    const made = receipt.logs.map((log) => contract.interface.parseLog(log)).find((log) => log?.name === 'Proposed')
    go(`/e/${made.args.escrow}`)
  }

  if (!account)
    return (
      <main className="page">
        <h1>New escrow</h1>
        <Card><p>Connect your wallet to start an escrow. You will be its buyer.</p><div><Button onClick={connect}>Connect wallet</Button></div></Card>
      </main>
    )

  const button = (full) => <Button full={full} onClick={propose} disabled={sending}>Propose escrow</Button>
  const problems = shown.all ? Object.keys(errors).length : 0
  return (
    <main className="page">
      <div>
        <h1>New escrow</h1>
        <p className="intro">You are the buyer. These terms cannot be changed after you propose them. No money moves until the seller accepts and all three attestors have staked.</p>
      </div>
      <div className="columns">
        <div className="main-column">
          <Card>
            <div><h2>Goods and price</h2><p className="hint">The attestors compare the seller’s documents with exactly what you write here.</p></div>
            <div className="fields">
              <Field label="Reference" mono hint="Your own order number." maxLength={40} {...bind('ref')} />
              <Field label="Amount" suffix="POL" inputMode="decimal" hint={`At most ${pol(MAX_AMOUNT)} POL, twice one attestor’s stake.`} {...bind('amount')} />
            </div>
            <Field label="Goods" maxLength={80} {...bind('goods')} />
            <div className="fields">
              <Field label="Packages" inputMode="numeric" {...bind('packages')} />
              <Field label="Total weight" suffix="kg" inputMode="decimal" {...bind('kg')} />
            </div>
            <div className="fields">
              <Field label="Shipped from" maxLength={60} {...bind('origin')} />
              <Field label="Delivered to" maxLength={60} {...bind('destination')} />
            </div>
            {TESTING && <div className="test-row"><Button kind="plain" onClick={() => setF({ ...f, ...EXAMPLE })}>Fill in an example</Button><TestTag /></div>}
          </Card>

          <Card>
            <div><h2>Documents the seller must present</h2><p className="hint">Due within 21 days of shipment, and before the escrow expires.</p></div>
            <div>
              {DOC_NAMES.map((name, i) => (
                <Check key={name} title={name} checked={docs[i]} onChange={() => setDocs(docs.map((on, j) => (i === j ? !on : on)))}>{DOC_HINTS[i]}</Check>
              ))}
              {errors.docs && <span className="field-error">{errors.docs}</span>}
            </div>
          </Card>

          <Card>
            <div><h2>Dates</h2><p className="hint">Each date protects one side if the other goes quiet.</p></div>
            <div className="fields">
              <Field label="Accept and lock the money by" type="date" hint="After this, the proposal lapses." {...bind('setup')} />
              <Field label="Ship by" type="date" hint="If not shipped, you get your money back." {...bind('ship')} />
            </div>
            <div className="fields">
              <Field label="Escrow expires" type="date" hint="Last day to present documents." {...bind('expiry')} />
              <Field label="Time for the arbitrator to rule" suffix="days" inputMode="numeric" hint="Starts when the arbitrator is asked." {...bind('ruling')} />
            </div>
          </Card>

          <Card>
            <div><h2>Seller, attestors and arbitrator</h2><p className="hint">Five different wallets. You and the seller cannot be attestors or the arbitrator.</p></div>
            {PEOPLE.map(([k, label]) => (
              <Field key={k} label={label} mono spellCheck={false} hint={k === 'seller' ? 'Get this from the seller directly and check it character by character.' : ''} {...bind(k)} />
            ))}
            {TESTING && <div className="test-row"><Button kind="plain" onClick={demoWallets}>Fill in the demo wallets</Button><TestTag /></div>}
          </Card>

          <div className="row">
            {button(false)}
            {problems > 0
              ? <span className="field-error" role="alert">{problems === 1 ? 'One field needs' : `${problems} fields need`} your attention.</span>
              : <span className="muted">You lock the money later, once everyone is ready.</span>}
          </div>
        </div>

        <aside className="side-column">
          <Card>
            <h2>What you will pay</h2>
            <Table label="Cost" widths={[55, 45]} rows={[
              ['Held for the seller', `${pol(wei)} POL`],
              ['Fee, 2%', `${pol(feeOf(wei))} POL`],
              [<strong className="ink">You lock</strong>, <strong className="big">{pol(wei + feeOf(wei))} POL</strong>],
            ]} />
            <p className="hint">The fee is shared by the attestors whose votes match the final result.</p>
            {button(true)}
            <p className="hint">Your wallet will ask you to confirm. The seller, attestors and arbitrator then see the escrow in their own list.</p>
          </Card>
        </aside>
      </div>
    </main>
  )
}
