import { ethers } from 'ethers'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NETWORK, REGISTRY, TESTING } from './lib/config'
import { AppContext, go, useRoute } from './lib/app'
import { loadMine } from './lib/escrow'
import { turnFor } from './lib/turn'
import { goodsTitle, pol, same } from './lib/format'
import * as wallet from './lib/wallet'
import { signOut } from './lib/session'
import Header from './components/Header'
import Toasts from './components/Toasts'
import TestTools from './components/TestTools'
import { Button, Note } from './components/ui'
import Connect from './pages/Connect'
import Escrows from './pages/Escrows'
import NewEscrow from './pages/NewEscrow'
import Escrow from './pages/Escrow'

const POLL_MS = TESTING ? 3000 : 12_000
const PICKED = 'trustlc.account'
const LEFT = 'trustlc.disconnected'

// The contract answers in short English sentences; these say what to do.
const CONTRACT_WORDS = {
  'Too late': 'The deadline for this has passed.',
  'Too early': 'It is too early for this.',
  'Not possible at this step': 'Somebody has already moved this escrow on. The page is up to date now.',
  'Not your part': 'This wallet has no part in that step.',
  'Tracking number already used': 'Another escrow has already used this tracking number.',
  'Wallets must be different': 'Every wallet must be different.',
}

function explain(error) {
  const code = error?.code ?? error?.info?.error?.code
  if (code === 'ACTION_REJECTED' || code === 4001) {
    return { icon: 'x', title: 'You cancelled it in your wallet', text: 'Nothing was sent and nothing changed.' }
  }
  const reason = error?.reason ?? error?.revert?.args?.[0]
  if (reason) return { tone: 'bad', icon: 'warn', title: 'That did not go through', text: CONTRACT_WORDS[reason] ?? `${reason}.` }
  if (code === 'NETWORK_ERROR' || code === 'ECONNREFUSED' || /failed to (fetch|detect)/i.test(error?.message ?? '')) {
    return { tone: 'bad', icon: 'warn', title: 'The blockchain does not answer', text: 'Check that it is running, then try again.' }
  }
  if (/nonce/i.test(error?.message ?? '')) {
    return { tone: 'bad', icon: 'warn', title: 'MetaMask remembers an older chain', text: 'In MetaMask open Settings, Developer tools, then Delete activity and nonce data, and try again.' }
  }
  return { tone: 'bad', icon: 'warn', title: 'That did not go through', text: error?.shortMessage ?? error?.message ?? 'Unknown problem.' }
}

export default function App() {
  const route = useRoute()
  const [account, setAccount] = useState('')
  const [accounts, setAccounts] = useState([])
  const [chain, setChain] = useState(NETWORK.chainId)
  const [deals, setDeals] = useState(null) // null while loading
  const [offline, setOffline] = useState(false)
  const [tick, setTick] = useState(0) // goes up whenever screens should read again
  const [signedIn, setSignedIn] = useState(0) // goes up after a sign-in, so file names appear
  const [toast, setToast] = useState(null)
  const busy = useRef(false)

  const refresh = useCallback(() => setTick((n) => n + 1), [])

  // Which account is used: the one picked in the app, if still shared.
  const applyAccounts = useCallback((list, prefer) => {
    const wanted = prefer ?? localStorage.getItem(PICKED)
    const next = list.find((a) => same(a, wanted)) ?? list[0] ?? ''
    setAccounts(list)
    setAccount((old) => {
      if (!same(old, next)) setDeals(null)
      return next
    })
    if (next) localStorage.setItem(PICKED, next)
  }, [])

  const pick = useCallback((a) => applyAccounts(accounts, a), [accounts, applyAccounts])

  const connect = useCallback(async () => {
    if (!wallet.getWallet()) {
      setToast({ tone: 'warn', icon: 'warn', title: 'No wallet found', text: 'Install MetaMask in this browser, then reload the page.' })
      return
    }
    try {
      await wallet.getWallet().request({ method: 'eth_requestAccounts' })
      await wallet.switchNetwork()
      localStorage.removeItem(LEFT)
      setToast(null)
      setChain(await wallet.walletChain())
      applyAccounts(await wallet.sharedAccounts())
    } catch (error) {
      setToast(explain(error))
    }
  }, [applyAccounts])

  const moreAccounts = useCallback(async () => {
    try {
      await wallet.chooseAccounts()
      applyAccounts(await wallet.sharedAccounts())
    } catch (error) {
      if (error.code !== 4001) setToast(explain(error))
    }
  }, [applyAccounts])

  const disconnect = useCallback(async () => {
    localStorage.setItem(LEFT, '1')
    localStorage.removeItem(PICKED)
    signOut()
    setSignedIn((n) => n + 1)
    await wallet.revoke()
    setAccount('')
    setAccounts([])
    setDeals(null)
    go('/')
  }, [])

  // Come back connected after a reload, and follow what happens in the wallet.
  useEffect(() => {
    const w = wallet.getWallet()
    if (!w) return undefined
    const sync = async () => {
      if (localStorage.getItem(LEFT)) return
      setChain(await wallet.walletChain())
      applyAccounts(await wallet.sharedAccounts())
    }
    // MetaMask puts the account selected in it first: follow that choice.
    const onAccounts = (list) => {
      if (!localStorage.getItem(LEFT)) applyAccounts(list.map((a) => ethers.getAddress(a)), list[0])
    }
    sync().catch(() => {})
    w.on?.('accountsChanged', onAccounts)
    w.on?.('chainChanged', sync)
    return () => {
      w.removeListener?.('accountsChanged', onAccounts)
      w.removeListener?.('chainChanged', sync)
    }
  }, [applyAccounts])

  // The other people act from their own computers, so keep reading.
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === 'visible' && refresh(), POLL_MS)
    return () => clearInterval(id)
  }, [refresh])

  useEffect(() => {
    let current = true
    const read = account
      ? loadMine(account)
      : wallet.reader.getCode(REGISTRY).then((code) => (code === '0x' ? Promise.reject(new Error('no registry')) : null))
    read.then(
      (list) => {
        if (!current) return
        setDeals(list)
        setOffline(false)
      },
      () => current && setOffline(true)
    )
    return () => {
      current = false
    }
  }, [account, tick])

  // Every button that changes the blockchain goes through here.
  //   contract  what to call, connected to the reader
  //   method, args, value
  //   done      { title, text } to show when it is on the chain
  const send = useCallback(
    async ({ contract, method, args = [], value = 0n, done }) => {
      if (busy.current) return null
      if (!account) {
        await connect()
        return null
      }
      busy.current = true
      try {
        if ((await wallet.walletChain()) !== NETWORK.chainId) await wallet.switchNetwork()
        const balance = await wallet.reader.getBalance(account)
        if (balance <= value) {
          setToast({ tone: 'bad', icon: 'warn', title: 'Not enough POL', text: `You need ${pol(value)} POL and a little for the network fee. This wallet has ${pol(balance)}.` })
          return null
        }
        // A free rehearsal first, so a refusal is explained before MetaMask opens.
        await contract[method].staticCall(...args, { from: account, value })
        setToast({ icon: 'lock', title: 'Confirm in your wallet', text: value ? `Your wallet is asking you to approve ${pol(value)} POL.` : 'This step moves no money. It costs only the network fee.', stay: true })
        const signer = await wallet.signerFor(account)
        const tx = await contract.connect(signer)[method](...args, { value })
        setToast({ icon: 'clock', title: 'Sending', text: 'This usually takes a few seconds.', stay: true })
        // Read from our own connection: it does not depend on the wallet.
        const receipt = await wallet.reader.waitForTransaction(tx.hash, 1, 120_000)
        if (!receipt || receipt.status !== 1) throw new Error('The transaction failed on the blockchain.')
        setToast({ tone: 'ok', icon: 'check', ...done, tx: tx.hash })
        return receipt
      } catch (error) {
        const message = explain(error)
        if (message.tone === 'bad') console.error(error)
        setToast(message)
        return null
      } finally {
        busy.current = false
        refresh()
      }
    },
    [account, connect, refresh]
  )

  const noteSignIn = useCallback(() => setSignedIn((n) => n + 1), [])
  // For things that are not transactions, such as opening a file.
  const explainTo = useCallback((error, title) => {
    const code = error?.code ?? error?.info?.error?.code
    setToast(code === 'ACTION_REJECTED' || code === 4001 ? explain(error) : { tone: 'bad', icon: 'warn', title, text: error.message })
  }, [])

  const alerts = useMemo(
    () =>
      (deals ?? [])
        .map((d) => ({ d, turn: turnFor(d, account) }))
        .filter((x) => x.turn)
        .map(({ d, turn }) => ({ address: d.address, title: goodsTitle(d.terms), text: turn.title })),
    [deals, account]
  )

  const app = useMemo(
    () => ({ account, accounts, deals, tick, alerts, connect, disconnect, moreAccounts, pick, send, refresh, setToast, signedIn, noteSignIn, explainTo }),
    [account, accounts, deals, tick, alerts, connect, disconnect, moreAccounts, pick, send, refresh, signedIn, noteSignIn, explainTo]
  )

  const connectScreen = route.page === '' && !account
  const scan = route.page === 'e' && route.part === 'scan'
  const wrongChain = account && chain !== NETWORK.chainId

  return (
    <AppContext.Provider value={app}>
      {!connectScreen && !scan && <Header />}
      {(offline || wrongChain) && (
        <div className="banner">
          {offline ? (
            <Note tone="bad"><strong>The blockchain does not answer.</strong> {TESTING ? 'Start it with npm start, then wait a few seconds.' : 'Check your internet. The app keeps trying.'}</Note>
          ) : (
            <Note><strong>Wrong network.</strong> TrustLC runs on “{NETWORK.name}”. <Button kind="plain" onClick={() => wallet.switchNetwork().catch((e) => setToast(explain(e)))}>Switch network</Button></Note>
          )}
        </div>
      )}
      {connectScreen && <Connect />}
      {route.page === '' && account && <Escrows />}
      {route.page === 'new' && <NewEscrow />}
      {route.page === 'e' && <Escrow key={`${route.address}:${account}`} address={route.address} part={route.part} />}
      {TESTING && !connectScreen && !scan && <TestTools />}
      <Toasts toast={toast} onClose={() => setToast(null)} />
    </AppContext.Provider>
  )
}
