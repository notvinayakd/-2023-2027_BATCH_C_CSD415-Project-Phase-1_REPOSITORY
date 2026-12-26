// Puts five sample escrows on the local chain, each at a different step, so
// "My escrows" is not empty. Uses Hardhat's unlocked test accounts.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { ethers } from 'ethers'
import { sampleDocuments } from '../src/lib/sampleDocs.js'

const DAY = 86400
const abi = async (name) => JSON.parse(await readFile(new URL(`../src/contracts/${name}.json`, import.meta.url), 'utf8'))

export async function seed(rpc, registryAddress, courier) {
  const provider = new ethers.JsonRpcProvider(rpc, 31337, { staticNetwork: true, cacheTimeout: -1 })
  provider.pollingInterval = 100
  const who = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => provider.getSigner(i)))
  const escrowAbi = await abi('TradeEscrow')
  const registry = new ethers.Contract(registryAddress, await abi('TradeRegistry'), who[0])
  const stake = ethers.parseEther('1')

  async function propose({ buyer, seller, attestors, arbitrator, amount, ...terms }) {
    const now = (await provider.getBlock('latest')).timestamp
    const tx = await registry.connect(who[buyer]).propose(
      who[seller].address,
      who[arbitrator].address,
      attestors.map((i) => who[i].address),
      {
        origin: 'Kochi, India',
        requiredDocs: 7,
        amount: ethers.parseEther(amount),
        setupDeadline: now + 5 * DAY,
        shipBy: now + 10 * DAY,
        expiry: now + 36 * DAY,
        arbitrationWindow: 5 * DAY,
        ...terms,
      }
    )
    const receipt = await tx.wait()
    const address = receipt.logs.map((log) => registry.interface.parseLog(log)).find((log) => log?.name === 'Proposed').args.escrow
    return async (i, method, ...args) => {
      const contract = new ethers.Contract(address, escrowAbi, who[i])
      if (method === 'secretHash') return contract.cardHash(...args)
      if (method === 'info') return contract.getInfo()
      return (await contract[method](...args)).wait()
    }
  }

  // Books the package at DemoShip Courier, as the seller would.
  async function book(d) {
    const call = (path, body, cookie = '') =>
      fetch(`${courier}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
    const session = await call('session', { accountId: 'sender-01', password: process.env.SENDER_01_PASSWORD || '1234' })
    if (!session.ok) throw new Error('The sample escrows need the courier account sender-01, and it refused the password.')
    const [city, country] = d.destination.split(', ')
    const booked = await call('shipments', {
      transportDocNo: `AWB-${d.ref}`, recipientName: 'Sample buyer', street: '1 Harbour Road', city, country,
      packages: d.packages, weightKg: d.weightGrams / 1000, contents: d.goods,
    }, session.headers.get('set-cookie').split(';')[0])
    if (!booked.ok) throw new Error('DemoShip Courier refused a sample booking.')
    return (await booked.json()).trackingNo
  }

  // Takes a deal as far as documents presented.
  async function shipped(d, secret) {
    const deal = await propose(d)
    await deal(d.seller, 'accept')
    for (const i of d.attestors) await deal(i, 'stake', { value: stake })
    const amount = ethers.parseEther(d.amount)
    await deal(d.buyer, 'lock', { value: amount + (amount * 200n) / 10000n })
    await deal(d.seller, 'ship', await book(d), await deal(d.seller, 'secretHash', secret))
    const info = await deal(d.seller, 'info')
    const t = info.terms
    const documents = sampleDocuments({
      terms: { ref: t.ref, goods: t.goods, origin: t.origin, destination: t.destination, packages: Number(t.packages), weightGrams: Number(t.weightGrams), amount: t.amount },
      buyer: info.buyer,
      seller: info.seller,
      trackingNumber: info.trackingNumber,
      shippedAt: Number(info.shippedAt),
    })
    await deal(d.seller, 'present', documents.map((doc) => `0x${createHash('sha256').update(doc.bytes).digest('hex')}`))
    return deal
  }
  const secret = () => ethers.hexlify(ethers.randomBytes(8)).slice(2).toUpperCase()

  // Finished: the buyer accepted with the card.
  const code = secret()
  const paid = await shipped({ buyer: 0, seller: 1, attestors: [2, 3, 4], arbitrator: 5, amount: '0.2', ref: 'KOC-DXB-0009', goods: 'Cinnamon quills', destination: 'Dubai, UAE', packages: 1, weightGrams: 12000 }, code)
  await paid(2, 'voteDocuments', 1, true, '')
  await paid(4, 'voteDocuments', 1, true, '')
  await paid(0, 'acceptGoods', code)

  // A claim is open: the seller can answer, the arbitrator can rule.
  const record = ethers.id('sample delivery record')
  const claimed = await shipped({ buyer: 4, seller: 1, attestors: [2, 3, 0], arbitrator: 5, amount: '0.6', ref: 'KOC-SIN-0012', goods: 'Turmeric powder', destination: 'Singapore, Singapore', packages: 4, weightGrams: 60000 }, secret())
  for (const i of [2, 3]) await claimed(i, 'voteDocuments', 1, true, '')
  for (const i of [2, 3]) await claimed(i, 'voteDelivered', record)
  await claimed(4, 'claim', 1, 'The seal was whole, but the bags hold coloured flour, not turmeric.', ethers.ZeroHash, { value: ethers.parseEther('0.03') })

  // Attestors are checking the documents.
  await shipped({ buyer: 1, seller: 5, attestors: [2, 0, 3], arbitrator: 4, amount: '1.2', ref: 'KOC-RTM-0017', goods: 'Nutmeg and mace', destination: 'Rotterdam, Netherlands', packages: 8, weightGrams: 96000 }, secret())

  // Two attestors still have to stake.
  const accepted = await propose({ buyer: 0, seller: 1, attestors: [2, 3, 4], arbitrator: 5, amount: '0.5', ref: 'KOC-FXT-0022', goods: 'Ground cardamom', destination: 'Felixstowe, United Kingdom', packages: 3, weightGrams: 45000 })
  await accepted(1, 'accept')
  await accepted(2, 'stake', { value: stake })

  // Waiting for the seller to accept.
  await propose({ buyer: 1, seller: 0, attestors: [2, 3, 4], arbitrator: 5, amount: '0.9', ref: 'KOC-ANR-0021', goods: 'Dried ginger', destination: 'Antwerp, Belgium', packages: 6, weightGrams: 72500 })
}
