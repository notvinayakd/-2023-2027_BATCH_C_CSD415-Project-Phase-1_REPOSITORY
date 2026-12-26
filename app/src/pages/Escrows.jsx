import { linkTo, useApp } from '../lib/app'
import { describe, roleIn, turnFor } from '../lib/turn'
import { goodsTitle, left, pol } from '../lib/format'
import { Icon } from '../components/icons'
import { Button, Card, Mono, Table, Tag } from '../components/ui'
import { OpenByCode } from './Connect'

const ICONS = { ok: 'check', bad: 'warn', warn: 'clock' }

export default function Escrows() {
  const { account, deals } = useApp()
  const all = (deals ?? []).map((d) => ({ d, role: roleIn(d, account), turn: turnFor(d, account) }))
  const mine = all.filter((x) => x.turn).sort((a, b) => (a.turn.until ?? 0) - (b.turn.until ?? 0))
  const rest = all.filter((x) => !x.turn)

  return (
    <main className="page">
      <div className="row between">
        <h1>My escrows</h1>
        <Button icon="plus" href="#/new">New escrow</Button>
      </div>

      {!deals && <Card><p className="muted">Reading the blockchain…</p></Card>}
      {deals?.length === 0 && (
        <Card>
          <h2>No escrows yet</h2>
          <p>Start one as the buyer with New escrow. When somebody names this wallet as seller, attestor or arbitrator, the escrow appears here by itself.</p>
        </Card>
      )}

      {mine.length > 0 && (
        <section className="turns">
          <h2>Your turn on {mine.length} {mine.length === 1 ? 'escrow' : 'escrows'}</h2>
          <ul>
            {mine.map(({ d, role, turn }) => (
              <li key={d.address}>
                <div className="turns-name">
                  <strong>{goodsTitle(d.terms)}</strong>
                  <span>You are {role.key === 'attestor' ? role.name : `the ${role.name}`}, <Mono>{d.terms.ref}</Mono></span>
                </div>
                <div className="turns-what">
                  {turn.title}
                  {turn.until && <span><Icon name="clock" size={16} />{left(turn.until, d.now)}</span>}
                </div>
                <div className="turns-act"><Button kind="white" href={linkTo(d.address)}>{turn.action}</Button></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {rest.length > 0 && (
        <Card>
          <h2>Waiting for others, or finished</h2>
          <Table
            label="Other escrows"
            head={['Escrow', 'Your part', 'Amount', 'State', 'Waiting for']}
            widths={[27, 13, 12, 20, 28]}
            rows={rest.map(({ d, role }) => {
              const now = describe(d)
              return [
                <><a href={linkTo(d.address)}><strong>{goodsTitle(d.terms)}</strong></a><span className="muted block"><Mono>{d.terms.ref}</Mono></span></>,
                role.name[0].toUpperCase() + role.name.slice(1),
                <span className="nowrap">{pol(d.terms.amount)} POL</span>,
                <Tag tone={now.tone} icon={ICONS[now.tone]}>{now.state}</Tag>,
                now.waiting,
              ]
            })}
          />
        </Card>
      )}

      <section className="open-other">
        <div className="grow">
          <h2>Open another escrow</h2>
          <p className="muted">Escrows that name your wallet appear here by themselves. Paste a code to read any other one.</p>
        </div>
        <OpenByCode />
      </section>
    </main>
  )
}
