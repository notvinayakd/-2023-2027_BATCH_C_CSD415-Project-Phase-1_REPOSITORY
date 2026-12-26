import { useEffect, useState } from 'react'
import { useApp } from '../lib/app'
import { COURIER_URL } from '../lib/config'
import { chainNow } from '../lib/escrow'
import { fullDay, time } from '../lib/format'
import { reader } from '../lib/wallet'
import { Button, TestTag } from './ui'

const HOUR = 3600
const SKIPS = [['1 hour', HOUR], ['1 day', 24 * HOUR], ['73 hours', 73 * HOUR], ['6 days', 144 * HOUR]]

// Only shown on the local Hardhat chain, which allows these commands.
export default function TestTools() {
  const { account, tick, refresh, setToast } = useApp()
  const [now, setNow] = useState(0)

  useEffect(() => {
    let current = true
    chainNow().then((t) => current && setNow(t), () => {})
    return () => {
      current = false
    }
  }, [tick])

  const skip = async (seconds, label) => {
    await reader.send('evm_increaseTime', [seconds])
    await reader.send('evm_mine', [])
    setToast({ tone: 'ok', icon: 'clock', title: `Skipped ${label}`, text: 'The chain’s clock moved for everyone.' })
    refresh()
  }
  const giveMoney = async () => {
    await reader.send('hardhat_setBalance', [account, `0x${(100n * 10n ** 18n).toString(16)}`])
    setToast({ tone: 'ok', icon: 'check', title: 'This wallet now has 100 test POL', text: 'It is worth nothing outside this test chain.' })
    refresh()
  }

  return (
    <section className="test-tools" aria-label="Testing tools">
      <div className="test-tools-in">
        <div className="row between">
          <strong>Testing tools</strong>
          <TestTag />
        </div>
        <div className="row">
          <span>Chain time: {now ? `${fullDay(now)}, ${time(now)}` : 'not connected'}. Skip</span>
          {SKIPS.map(([label, s]) => <Button key={label} kind="small" onClick={() => skip(s, label)}>{label}</Button>)}
          {account && <Button kind="small" onClick={giveMoney}>Give this wallet 100 POL</Button>}
          <a href={COURIER_URL} target="_blank" rel="noreferrer">Open DemoShip Courier</a>
        </div>
      </div>
    </section>
  )
}
