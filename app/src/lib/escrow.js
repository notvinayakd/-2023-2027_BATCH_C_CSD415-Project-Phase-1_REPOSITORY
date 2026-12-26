import { ethers } from 'ethers'
import EscrowABI from '../contracts/TradeEscrow.json'
import RegistryABI from '../contracts/TradeRegistry.json'
import { REGISTRY, STAKE_POL, TESTING } from './config'
import { reader } from './wallet'
import { readCourier } from './courier'

// Same order as the enums in TradeEscrow.sol.
export const PHASE = { Proposed: 0, Accepted: 1, Locked: 2, Shipped: 3, Arbitration: 4, Paid: 5, Refunded: 6, Lapsed: 7 }
export const DOCS = { None: 0, Checking: 1, Passed: 2, Refused: 3 }
export const WHY = { Fraud: 1, NeverArrived: 2, FaultyDocuments: 3, SellerAsked: 4, NoDocumentVote: 5, NoDelivery: 6 }
export const HOW = { CardAccepted: 1, NoObjection: 2, Ruling: 3, ArbitratorSilent: 4, NotShipped: 5, NoDocuments: 6, SetupExpired: 7 }

export const STAKE = ethers.parseEther(STAKE_POL)
export const MAX_AMOUNT = 2n * STAKE
export const percent = (amount, bps) => (amount * BigInt(bps)) / 10000n
export const feeOf = (amount) => percent(amount, 200)
export const bondOf = (amount) => percent(amount, 500)
export const OBJECT_HOURS = 72

export const DOC_NAMES = ['Commercial invoice', 'Packing list', 'Bill of lading or airway bill']

export const escrowAt = (address, runner = reader) => new ethers.Contract(address, EscrowABI, runner)
export const registry = (runner = reader) => new ethers.Contract(REGISTRY, RegistryABI, runner)

export const chainNow = async () => (await reader.getBlock('latest')).timestamp

// Turns the contract's answer into a plain object: small numbers as numbers,
// money left as bigint.
function plain(info) {
  const t = info.terms
  const n = Number
  return {
    terms: {
      ref: t.ref,
      goods: t.goods,
      origin: t.origin,
      destination: t.destination,
      packages: n(t.packages),
      weightGrams: n(t.weightGrams),
      required: [0, 1, 2].map((i) => ((n(t.requiredDocs) >> i) & 1) === 1),
      amount: t.amount,
      setupDeadline: n(t.setupDeadline),
      shipBy: n(t.shipBy),
      expiry: n(t.expiry),
      arbitrationWindow: n(t.arbitrationWindow),
    },
    buyer: info.buyer,
    seller: info.seller,
    arbitrator: info.arbitrator,
    attestors: [...info.attestors],
    createdBlock: n(info.createdBlock),
    phase: n(info.phase),
    docs: n(info.docs),
    why: n(info.why),
    how: n(info.how),
    trackingNumber: info.trackingNumber,
    secretHash: info.secretHash,
    docHashes: [...info.docHashes],
    round: n(info.round),
    docVotes: info.docVotes.map(n),
    deliveryVotes: [...info.deliveryVotes],
    stakes: [...info.stakes],
    slashed: [...info.slashed],
    rewards: [...info.rewards],
    lockedAt: n(info.lockedAt),
    shippedAt: n(info.shippedAt),
    presentBy: n(info.presentBy),
    askBy: n(info.askBy),
    examineBy: n(info.examineBy),
    deliverBy: n(info.deliverBy),
    deliveredAt: n(info.deliveredAt),
    recordHash: info.recordHash,
    objectBy: n(info.objectBy),
    ruleBy: n(info.ruleBy),
    closedAt: n(info.closedAt),
    bond: info.bond,
  }
}

const blockTimes = new Map()
async function timeOf(log) {
  if (!blockTimes.has(log.blockHash)) {
    blockTimes.set(log.blockHash, (await reader.getBlock(log.blockNumber)).timestamp)
  }
  return blockTimes.get(log.blockHash)
}

const createdTimes = new Map()
async function timeOfBlock(number) {
  if (TESTING || !createdTimes.has(number)) createdTimes.set(number, (await reader.getBlock(number)).timestamp)
  return createdTimes.get(number)
}

// The history of an escrow. Public networks refuse to search many blocks at
// once, so the contract lists the few blocks in which something happened.
const settled = new Map() // blocks old enough never to change
async function eventsIn(address, block, latest) {
  const key = `${address}:${block}`
  if (settled.has(key)) return settled.get(key)
  const { interface: abi } = escrowAt(address)
  const logs = await reader.getLogs({ address, fromBlock: block, toBlock: block })
  const events = await Promise.all(
    logs.map(async (log) => {
      const { name, args } = abi.parseLog(log)
      return { name, args, time: await timeOf(log), tx: log.transactionHash }
    })
  )
  // Not on the local chain, which can be wiped and started again.
  if (!TESTING && events.length && latest - block > 200) settled.set(key, events)
  return events
}

// Everything the screens need about one escrow, seen by one wallet.
export async function loadEscrow(address, account) {
  if ((await reader.getCode(address)) === '0x') return null
  const contract = escrowAt(address)
  const [info, latest, owed, blocks] = await Promise.all([
    contract.getInfo(),
    reader.getBlock('latest'),
    account ? contract.owed(account) : 0n,
    contract.history(),
  ])
  const d = { address, now: latest.timestamp, owed, ...plain(info) }
  const [events, createdAt] = await Promise.all([
    Promise.all([...blocks].map((block) => eventsIn(address, Number(block), latest.number))),
    timeOfBlock(d.createdBlock),
  ])
  d.createdAt = createdAt
  d.events = events.flat()
  // The courier matters only while the attestors wait for the delivery.
  const waiting = d.phase === PHASE.Shipped && d.docs === DOCS.Passed && !d.deliveredAt
  d.courier = waiting ? await readCourier(d.trackingNumber) : null
  return d
}

const MOST = 50
export async function loadMine(account) {
  const list = await registry().listFor(account)
  // Newest first. Anyone can name any wallet in an escrow, so the list is cut:
  // a stranger must not be able to make the app slow.
  const newest = [...list].reverse().slice(0, MOST)
  return (await Promise.all(newest.map((a) => loadEscrow(a, account)))).filter(Boolean)
}

// The same rule as cardHash() in the contract, worked out here so the secret
// is not sent anywhere just to check it.
export const cardHash = (address, chainId, secret) =>
  ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ['uint256', 'address', 'string'],
      [chainId, address, secret]
    )
  )

export function newestEvent(d, name, test = () => true) {
  return d.events.filter((e) => e.name === name && test(e.args)).at(-1)
}
