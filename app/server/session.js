// Signing in with a wallet. The wallet signs a sentence (the EIP-4361 format, which
// MetaMask recognises); that costs nothing and gives no power over money.
import { createHash, randomBytes } from 'node:crypto'
import express from 'express'
import { ethers } from 'ethers'
import { signInText } from '../src/lib/signInText.js'
import { config } from './config.js'
import { query } from './db.js'
import { ApiError } from './errors.js'

const hashOf = (token) => createHash('sha256').update(token).digest('hex')
const router = express.Router()

router.post('/nonce', async (req, res) => {
  const nonce = randomBytes(16).toString('hex')
  await query("DELETE FROM nonces WHERE expires_at < now()")
  await query("INSERT INTO nonces VALUES ($1, now() + interval '10 minutes')", [nonce])
  res.json({ nonce })
})

router.post('/', async (req, res) => {
  const { wallet, nonce, issuedAt, signature } = req.body ?? {}
  const refuse = () => new ApiError(401, 'bad_signature', 'That signature did not work. Try again.')
  if (![wallet, nonce, issuedAt, signature].every((x) => typeof x === 'string' && x.length < 400)) throw refuse()
  if (!ethers.isAddress(wallet)) throw refuse()

  // The sentence is built here again, with this site's own name in it. A signature
  // that another website asked for therefore never matches.
  const text = signInText({ host: req.get('host'), wallet: ethers.getAddress(wallet), chainId: config.chainId, nonce, issuedAt })
  let signer
  try {
    signer = ethers.verifyMessage(text, signature)
  } catch {
    throw refuse()
  }
  if (signer !== ethers.getAddress(wallet)) throw refuse()
  // Each nonce works once, so a signature that leaked cannot be used again.
  const used = await query('DELETE FROM nonces WHERE nonce = $1 AND expires_at > now() RETURNING nonce', [nonce])
  if (!used.length) throw refuse()

  const token = randomBytes(32).toString('hex')
  await query('DELETE FROM sessions WHERE expires_at < now()')
  await query("INSERT INTO sessions VALUES ($1, $2, now() + make_interval(hours => $3))", [hashOf(token), signer.toLowerCase(), config.sessionHours])
  res.status(201).json({ token })
})

router.delete('/', async (req, res) => {
  await query('DELETE FROM sessions WHERE token_hash = $1', [hashOf(tokenOf(req))])
  res.status(204).end()
})

const tokenOf = (req) => (req.get('authorization') ?? '').replace(/^Bearer /, '')

/** Puts the signed-in wallet in req.wallet, or refuses. */
export async function requireWallet(req, res, next) {
  const [session] = await query('SELECT wallet FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hashOf(tokenOf(req))])
  if (!session) throw new ApiError(401, 'sign_in', 'Sign in with your wallet to open the files.')
  req.wallet = session.wallet
  next()
}

export default router
