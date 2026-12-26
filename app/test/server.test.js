// Runs the real file server against an empty database and a stand-in blockchain that
// knows one escrow.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { ethers } from 'ethers'
import escrowAbi from '../src/contracts/TradeEscrow.json' with { type: 'json' }
import registryAbi from '../src/contracts/TradeRegistry.json' with { type: 'json' }
import { signInText } from '../src/lib/signInText.js'
import { PART_BYTES } from '../src/lib/fileRules.js'

const wallets = Object.fromEntries(['buyer', 'seller', 'arbitrator', 'a1', 'a2', 'a3', 'stranger'].map((n) => [n, ethers.Wallet.createRandom()]))
const ESCROW = ethers.Wallet.createRandom().address.toLowerCase()
const CLOSED = ethers.Wallet.createRandom().address.toLowerCase()
const FAKE = ethers.Wallet.createRandom().address.toLowerCase()

// ---------- the stand-in blockchain ----------
const registry = new ethers.Interface(registryAbi)
const escrow = new ethers.Interface(escrowAbi)
const zero = (type) =>
  type.baseType === 'array' ? Array.from({ length: Math.max(type.arrayLength, 0) }, () => zero(type.arrayChildren))
    : type.baseType === 'tuple' ? Object.fromEntries(type.components.map((c) => [c.name, zero(c)]))
      : type.type === 'address' ? ethers.ZeroAddress : type.type === 'string' ? '' : type.type === 'bool' ? false
        : type.type.startsWith('bytes') ? ethers.ZeroHash : 0
function call({ to, data }) {
  if (data.startsWith(registry.getFunction('isEscrow').selector)) {
    const [asked] = registry.decodeFunctionData('isEscrow', data)
    return registry.encodeFunctionResult('isEscrow', [[ESCROW, CLOSED].includes(asked.toLowerCase())])
  }
  const info = zero(escrow.getFunction('getInfo').outputs[0])
  Object.assign(info, {
    buyer: wallets.buyer.address, seller: wallets.seller.address, arbitrator: wallets.arbitrator.address,
    attestors: [wallets.a1.address, wallets.a2.address, wallets.a3.address], phase: to.toLowerCase() === CLOSED ? 5 : 3,
  })
  return escrow.encodeFunctionResult('getInfo', [info])
}
const chain = createServer(async (req, res) => {
  let body = ''
  for await (const piece of req) body += piece
  const asked = JSON.parse(body)
  const answer = (q) => ({ jsonrpc: '2.0', id: q.id, result: q.method === 'eth_call' ? call(q.params[0]) : '0x7a69' })
  res.end(JSON.stringify(Array.isArray(asked) ? asked.map(answer) : answer(asked)))
})

let base, server, db
before(async () => {
  await new Promise((done) => chain.listen(0, '127.0.0.1', done))
  Object.assign(process.env, { RPC_URL: `http://127.0.0.1:${chain.address().port}`, DATA_DIR: 'memory://', ESCROW_MEGABYTES: '10', VITE_CHAIN_ID: '31337', DATABASE_URL: '' })
  delete process.env.VERCEL
  const { config } = await import('../server/config.js')
  config.registry ||= FAKE
  const { default: app } = await import('../server/app.js')
  db = await import('../server/db.js')
  server = app.listen(0, '127.0.0.1')
  await new Promise((done) => server.once('listening', done))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  server.close()
  chain.close()
  await db.close()
})

// ---------- helpers ----------
const post = (path, json, token) =>
  fetch(`${base}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: json && JSON.stringify(json) })
const read = (path, token) => fetch(`${base}/api${path}`, { headers: { authorization: `Bearer ${token}` } })

async function signature(wallet, change = {}) {
  const { nonce } = await (await post('/session/nonce')).json()
  const issuedAt = new Date().toISOString()
  const text = signInText({ host: new URL(base).host, wallet: wallet.address, chainId: 31337, nonce, issuedAt, ...change })
  return { wallet: wallet.address, nonce, issuedAt, signature: await wallet.signMessage(text) }
}
const tokens = {}
async function as(name) {
  tokens[name] ??= (await (await post('/session', await signature(wallets[name]))).json()).token
  return tokens[name]
}
const hashOf = (bytes) => `0x${createHash('sha256').update(bytes).digest('hex')}`
async function upload(name, bytes, { escrow: at = ESCROW, hash = hashOf(bytes), type = 'application/pdf' } = {}) {
  const token = await as(name)
  const path = `/files/${at}/${hash}`
  const first = await post(path, { name: 'invoice.pdf', type, size: bytes.length }, token)
  if (first.status !== 201) return first
  for (let part = 0; part * PART_BYTES < bytes.length; part++) {
    const sent = await fetch(`${base}/api${path}/${part}`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: bytes.subarray(part * PART_BYTES, (part + 1) * PART_BYTES) })
    assert.equal(sent.status, 204)
  }
  return post(`${path}/done`, undefined, token)
}

// ---------- signing in ----------
test('a signature works once, for its own wallet and this site only', async () => {
  const good = await signature(wallets.buyer)
  assert.equal((await post('/session', good)).status, 201)
  assert.equal((await post('/session', good)).status, 401, 'used twice')
  assert.equal((await post('/session', { ...(await signature(wallets.stranger)), wallet: wallets.buyer.address })).status, 401, 'another wallet')
  assert.equal((await post('/session', await signature(wallets.buyer, { host: 'evil.example' }))).status, 401, 'another site')
  assert.equal((await post('/session', { ...(await signature(wallets.buyer)), nonce: 'made-up' })).status, 401)
  assert.equal((await post('/session', { wallet: 5 })).status, 401)
})

test('signing out ends the session', async () => {
  const { token } = await (await post('/session', await signature(wallets.buyer))).json()
  assert.equal((await read(`/files/${ESCROW}/${ethers.ZeroHash}`, token)).status, 404)
  await fetch(`${base}/api/session`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
  assert.equal((await read(`/files/${ESCROW}/${ethers.ZeroHash}`, token)).status, 401)
})

// ---------- files ----------
test('all six people can read a file in parts, and nobody else can', async () => {
  const bytes = randomBytes(PART_BYTES + 1000)
  assert.equal((await upload('seller', bytes)).status, 200)
  const path = `/files/${ESCROW}/${hashOf(bytes)}`
  for (const name of ['buyer', 'seller', 'arbitrator', 'a1', 'a2', 'a3']) {
    const about = await (await read(path, await as(name))).json()
    assert.equal(about.parts, 2)
    const parts = await Promise.all([0, 1].map(async (i) => Buffer.from(await (await read(`${path}/${i}`, await as(name))).arrayBuffer())))
    assert.ok(Buffer.concat(parts).equals(bytes))
  }
  assert.equal((await read(path, await as('stranger'))).status, 403)
  assert.equal((await read(`${path}/0`, await as('stranger'))).status, 403)
  assert.equal((await read(path, 'nonsense')).status, 401)
  assert.equal((await read(`${path}/2`, await as('buyer'))).status, 400)
})

test('only the buyer and the seller add files', async () => {
  for (const name of ['a1', 'arbitrator', 'stranger']) assert.equal((await upload(name, randomBytes(50))).status, 403)
  assert.equal((await upload('buyer', randomBytes(50))).status, 200)
})

test('refuses files that do not match their fingerprint, and leaves nothing behind', async () => {
  const hash = hashOf('something else')
  assert.equal((await upload('seller', randomBytes(50), { hash })).status, 400)
  assert.equal((await read(`/files/${ESCROW}/${hash}`, await as('seller'))).status, 404)
})

test('an unfinished upload is not shown and cannot be finished by leaving a part out', async () => {
  const path = `/files/${ESCROW}/${hashOf('half')}`
  assert.equal((await post(path, { name: 'x.pdf', type: 'application/pdf', size: 4 }, await as('seller'))).status, 201)
  assert.equal((await read(path, await as('buyer'))).status, 404)
  assert.equal((await post(`${path}/done`, undefined, await as('seller'))).status, 409)
})

test('refuses web pages, huge files, full escrows, closed escrows and unknown ones', async () => {
  assert.equal((await upload('seller', randomBytes(10), { type: 'text/html' })).status, 400)
  const big = await post(`/files/${ESCROW}/${hashOf('big')}`, { name: 'v.mp4', type: 'video/mp4', size: 26 * 1024 * 1024 }, await as('seller'))
  assert.equal(big.status, 413)
  const full = await post(`/files/${ESCROW}/${hashOf('full')}`, { name: 'v.mp4', type: 'video/mp4', size: 10 * 1024 * 1024 }, await as('seller'))
  assert.equal(full.status, 413)
  assert.equal((await upload('seller', randomBytes(10), { escrow: CLOSED })).status, 409)
  assert.equal((await upload('seller', randomBytes(10), { escrow: FAKE })).status, 404)
})
