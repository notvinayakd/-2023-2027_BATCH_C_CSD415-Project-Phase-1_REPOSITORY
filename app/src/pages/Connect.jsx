import { useState } from 'react'
import { NETWORK } from '../lib/config'
import { go, useApp } from '../lib/app'
import { parseEscrowCode } from '../lib/format'
import { Button, Field, Logo, Rosette, Votes } from '../components/ui'

export function OpenByCode({ kind = 'plain' }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const open = (e) => {
    e.preventDefault()
    const address = parseEscrowCode(code)
    if (address) go(`/e/${address}`)
    else setError('An escrow code is TLC and 40 letters or numbers.')
  }
  return (
    <form className="open-code" onSubmit={open}>
      <Field label="Escrow code" mono placeholder="TLC-5FBD-B231-…" value={code} error={error} onChange={(e) => { setCode(e.target.value); setError('') }} />
      <Button kind={kind} type="submit">Open</Button>
    </form>
  )
}

export default function Connect() {
  const { connect } = useApp()
  return (
    <div className="connect">
      <header className="connect-top"><Logo size={34} /><span>{NETWORK.name}</span></header>
      <main className="connect-main">
        <div className="connect-words">
          <h1>The money waits until the goods arrive</h1>
          <p className="lead">TrustLC is a trade escrow modelled on a Letter of Credit. The buyer locks the money in a contract. The seller is paid when the documents pass and delivery is confirmed.</p>
          <div className="row">
            <Button kind="white" onClick={connect}>Connect wallet</Button>
            <Button kind="outline" href="https://metamask.io/download/" target="_blank" rel="noreferrer">Install MetaMask</Button>
          </div>
          <p className="soft">There is no sign-up. Your wallet is your identity, and each escrow already knows your part in it.</p>
        </div>
        <div className="connect-art">
          <Rosette />
          <div className="sample">
            <span className="muted">Locked for the seller</span>
            <span className="sample-amount">1.5 POL</span>
            <div className="sample-row">Documents pass <Votes votes={['y', 'y', '-']} /></div>
            <div className="sample-row">Delivery confirmed <Votes votes={['-', '-', '-']} /></div>
          </div>
        </div>
      </main>
      <section className="connect-foot">
        <div>
          <div className="grow">
            <h2>Just looking?</h2>
            <p>Anyone can open an escrow by its code and read it. No wallet needed.</p>
          </div>
          <OpenByCode kind="outline" />
        </div>
      </section>
    </div>
  )
}
