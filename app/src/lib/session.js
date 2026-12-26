import { NETWORK } from './config'
import { signInText } from './signInText'
import { signerFor } from './wallet'

// Signing in to the file server. Each wallet signs a sentence once; the server
// then remembers it for 12 hours. The blockchain itself needs no sign-in.

const KEY = 'trustlc.sessions'
const read = () => JSON.parse(localStorage.getItem(KEY) ?? '{}')
const write = (all) => localStorage.setItem(KEY, JSON.stringify(all))

export const isSignedIn = (account) => !!read()[account]

export class ServerError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function ask(path, { json, body, token, method = 'GET' } = {}) {
  let response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(json ? { 'Content-Type': 'application/json' } : body ? { 'Content-Type': 'application/octet-stream' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: json ? JSON.stringify(json) : body,
    })
  } catch {
    throw new ServerError('The file server does not answer. Try again in a moment.', 0)
  }
  if (response.ok) return response
  const answer = await response.json().catch(() => ({}))
  throw new ServerError(answer.message ?? 'The file server does not answer. Try again in a moment.', response.status)
}

const signing = new Map() // so two files opened together ask the wallet once
export function signIn(account) {
  if (!signing.has(account)) signing.set(account, sign(account).finally(() => signing.delete(account)))
  return signing.get(account)
}
async function sign(account) {
  const { nonce } = await (await ask('/session/nonce', { method: 'POST' })).json()
  const issuedAt = new Date().toISOString()
  const text = signInText({ host: window.location.host, wallet: account, chainId: NETWORK.chainId, nonce, issuedAt })
  const signature = await (await signerFor(account)).signMessage(text)
  const { token } = await (await ask('/session', { method: 'POST', json: { wallet: account, nonce, issuedAt, signature } })).json()
  write({ ...read(), [account]: token })
}

// Asks the server as this wallet, and signs in first when that is needed.
export async function askAs(account, path, options) {
  for (let again = false; ; again = true) {
    if (!isSignedIn(account)) await signIn(account)
    try {
      return await ask(path, { ...options, token: read()[account] })
    } catch (error) {
      if (error.status !== 401 || again) throw error
      const all = read()
      delete all[account]
      write(all)
    }
  }
}

export function signOut() {
  for (const token of Object.values(read())) ask('/session', { method: 'DELETE', token }).catch(() => {})
  localStorage.removeItem(KEY)
}
