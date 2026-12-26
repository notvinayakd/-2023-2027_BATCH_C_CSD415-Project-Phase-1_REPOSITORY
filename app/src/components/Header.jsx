import { useState } from 'react'
import { demoRole, NETWORK } from '../lib/config'
import { linkTo, useApp } from '../lib/app'
import { same, short } from '../lib/format'
import { Icon } from './icons'
import { Button, Logo, Popover } from './ui'

export default function Header() {
  const { account, accounts, alerts, connect, disconnect, moreAccounts, pick } = useApp()
  const [copied, setCopied] = useState(false)
  const copy = () =>
    navigator.clipboard.writeText(account).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })

  return (
    <header className="header">
      <div className="header-in">
        <a href="#/" className="logo-link"><Logo /></a>
        <nav aria-label="Main">
          <a href="#/" aria-current={window.location.hash.length < 3 ? 'page' : undefined}>My escrows</a>
        </nav>
        <span className="network">{NETWORK.name}</span>
        {!account ? (
          <Button onClick={connect}>Connect wallet</Button>
        ) : (
          <div className="header-buttons">
            <Popover
              label={`Alerts, ${alerts.length}`}
              button={<><Icon name="bell" />{alerts.length > 0 && <span className="count">{alerts.length}</span>}</>}
            >
              {(close) => (
                <>
                  <strong className="popover-title">Alerts</strong>
                  {alerts.length === 0 && <span className="muted">Nothing needs you right now.</span>}
                  {alerts.map((a) => (
                    <a key={a.address} className="alert" href={linkTo(a.address)} onClick={close}>
                      <strong>{a.title}</strong>
                      <span className="muted block">{a.text}</span>
                    </a>
                  ))}
                </>
              )}
            </Popover>
            <Popover label={`Wallet ${account}`} button={<><span className="mono">{short(account)}</span><Icon name="down" size={16} /></>}>
              {(close) => (
                <>
                  <span className="muted">Connected wallet{demoRole(account) && `, ${demoRole(account).toLowerCase()}`}</span>
                  <span className="mono full-address">{account}</span>
                  <Button kind="plain" full onClick={copy}>{copied ? 'Copied' : 'Copy address'}</Button>
                  {accounts.length > 1 && (
                    <div className="account-list">
                      <span className="muted">Switch to</span>
                      {accounts.filter((a) => !same(a, account)).map((a) => (
                        <button key={a} type="button" className="account mono" onClick={() => { pick(a); close() }}>
                          {short(a)}<span className="test-role">{demoRole(a)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <Button kind="plain" full onClick={() => { moreAccounts(); close() }}>Connect more accounts</Button>
                  <Button kind="plain" full onClick={() => { disconnect(); close() }}>Disconnect</Button>
                </>
              )}
            </Popover>
          </div>
        )}
      </div>
    </header>
  )
}
