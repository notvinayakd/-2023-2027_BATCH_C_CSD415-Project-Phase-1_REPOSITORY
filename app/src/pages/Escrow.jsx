import { useEffect, useState } from 'react'
import { parseEscrowCode } from '../lib/format'
import { useApp } from '../lib/app'
import { loadEscrow, PHASE } from '../lib/escrow'
import { ENDED, roleIn, turnFor } from '../lib/turn'
import { Button, Card } from '../components/ui'
import { Activity, Conditions, DocumentsCard, People, Steps, Terms, Title } from '../components/deal'
import { Finished } from '../components/Finished'
import { Waiting } from '../turns/Waiting'
import { TurnPanel } from '../turns'
import Scan from './Scan'

export default function Escrow({ address: text, part }) {
  const address = parseEscrowCode(text)
  const { account, tick } = useApp()
  const [d, setD] = useState(undefined) // undefined loading, null not found

  useEffect(() => {
    let current = true
    if (address) loadEscrow(address, account).then((x) => current && setD(x), () => current && setD((old) => old ?? null))
    return () => {
      current = false
    }
  }, [address, account, tick])

  if (!address || d === null)
    return (
      <main className="page">
        <h1>No escrow here</h1>
        <Card>
          <p>There is no escrow with this code on this blockchain. Check the code. If the test chain was restarted, every old escrow is gone.</p>
          <div><Button kind="plain" href="#/">Back to my escrows</Button></div>
        </Card>
      </main>
    )
  if (!d) return <main className="page"><Card><p className="muted">Reading the blockchain…</p></Card></main>

  const role = roleIn(d, account)
  const turn = turnFor(d, account)
  if (part === 'scan') return <Scan d={d} role={role} />

  const over = d.phase >= PHASE.Paid
  const panel = part === 'claim' && turn?.key === 'decide' ? 'claim' : turn?.key
  return (
    <main className="page">
      <Title d={d} />
      <Steps d={d} />
      {over && <Finished d={d} role={role} ended={ENDED[d.how]} />}
      <div className="columns">
        <div className="main-column">
          {panel ? <TurnPanel name={panel} d={d} role={role} turn={turn} /> : !over && <Waiting d={d} role={role} />}
          <Conditions d={d} />
          {d.round > 0 && <DocumentsCard d={d} />}
          <Activity d={d} />
        </div>
        <aside className="side-column">
          <Terms d={d} />
          <People d={d} account={account} />
        </aside>
      </div>
    </main>
  )
}
