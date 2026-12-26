import { PHASE, DOCS, WHY, HOW, STAKE, feeOf } from './escrow'
import { STAKE_POL } from './config'
import { isDelivered } from './courier'
import { day, dayTime, pol, same } from './format'

// ---------- who am I in this deal? ----------

// Returns { key: 'buyer' | 'seller' | 'arbitrator' | 'attestor' | 'reader', index, name }
export function roleIn(d, account) {
  if (same(account, d.buyer)) return { key: 'buyer', name: 'buyer' }
  if (same(account, d.seller)) return { key: 'seller', name: 'seller' }
  if (same(account, d.arbitrator)) return { key: 'arbitrator', name: 'arbitrator' }
  const index = d.attestors.findIndex((a) => same(a, account))
  if (index >= 0) return { key: 'attestor', index, name: `attestor ${index + 1}` }
  return { key: 'reader', name: 'reader' }
}

export const nameOf = (d, address) => {
  const { key, name } = roleIn(d, address)
  return key === 'reader' ? 'Someone' : name[0].toUpperCase() + name.slice(1)
}

// A fingerprint that was never set is all zeros.
export const isSet = (hash) => !/^0x0+$/.test(hash)
export const docVotes = (d) => d.docVotes.map((v) => ['-', 'y', 'n'][v])
export const deliveryVotes = (d) => d.deliveryVotes.map((h) => (isSet(h) ? 'y' : '-'))

// ---------- where is the deal now? ----------

// One word for the exact situation. Every screen is chosen from this, so the
// rules about deadlines live here and nowhere else in the app.
export function situation(d) {
  const { phase, docs, now, terms } = d
  if (phase === PHASE.Paid) return 'paid'
  if (phase === PHASE.Refunded) return 'refunded'
  if (phase === PHASE.Lapsed) return 'lapsed'
  if (phase === PHASE.Arbitration) return now > d.ruleBy ? 'rulingLate' : 'arbitration'
  if (phase <= PHASE.Accepted && now > terms.setupDeadline) return 'setupLate'
  if (phase === PHASE.Proposed) return 'proposed'
  if (phase === PHASE.Accepted) return d.stakes.every((s) => s === STAKE) ? 'ready' : 'staking'
  if (phase === PHASE.Locked) return now > terms.shipBy ? 'shipLate' : 'locked'
  if (docs === DOCS.None) return now > d.presentBy ? 'presentLate' : 'shipped'
  if (docs === DOCS.Refused) return now <= d.presentBy ? 'refused' : now <= d.askBy ? 'askOnly' : 'presentLate'
  if (docs === DOCS.Checking) return now > d.examineBy ? 'examineLate' : 'checking'
  if (d.deliveredAt) return now > d.objectBy ? 'released' : 'delivered'
  if (now > d.deliverBy) return 'deliveryLate'
  return isDelivered(d.courier) ? 'arrived' : 'onItsWay'
}

export const isOver = (d) => d.phase >= PHASE.Paid

// Has this side already said something to the arbitrator?
export function hasSpoken(d, address) {
  const since = d.events.findIndex((e) => e.name === 'SentToArbitrator')
  if (since < 0) return false
  if (same(address, d.buyer) && d.why <= WHY.FaultyDocuments) return true
  if (same(address, d.seller) && d.why === WHY.SellerAsked) return true
  return d.events.slice(since).some((e) => e.name === 'Answered' && same(e.args.by, address))
}

// ---------- is it my turn? ----------

// Returns null, or { key, title, text, action, until }:
//   key    which panel the escrow page shows
//   title  short, for the list and the alerts
//   until  the deadline, when there is one
export function turnFor(d, account) {
  const role = roleIn(d, account)
  const at = situation(d)
  const { key, index } = role
  const turn = (name, title, action, until) => ({ key: name, title, action, until })
  const total = pol(d.terms.amount + feeOf(d.terms.amount))
  const amount = pol(d.terms.amount)

  if (d.owed > 0n) return turn('collect', `Collect your ${pol(d.owed)} POL.`, 'Collect')

  if (key === 'seller') {
    if (at === 'proposed') return turn('accept', 'The buyer has proposed an escrow. Read the terms, then accept or leave it.', 'Read the terms', d.terms.setupDeadline)
    if (at === 'locked') return turn('ship', 'The money is locked. Put the card in the package and ship it.', 'Ship', d.terms.shipBy)
    if (at === 'shipped') return turn('present', 'Present your documents to the attestors.', 'Present documents', d.presentBy)
    if (at === 'refused') return turn('fix', 'The attestors found a difference in your documents.', 'Fix documents', d.presentBy)
    if (at === 'askOnly') return turn('ask', 'Your documents were refused and it is too late to replace them. You can still ask the arbitrator.', 'Ask the arbitrator', d.askBy)
    if (at === 'released') return turn('release', `The 72 hours are over. Take your ${amount} POL.`, 'Get paid')
  }
  if (key === 'buyer') {
    if (at === 'ready') return turn('lock', `Everyone is ready. Lock ${total} POL.`, 'Lock the money', d.terms.setupDeadline)
    if (at === 'delivered') return turn('decide', 'Delivery is confirmed. Scan the card in the package, or report a problem.', 'Open', d.objectBy)
    if (at === 'shipLate') return turn('refund', 'The seller did not ship in time. Take your money back.', 'Get refund')
    if (at === 'presentLate') return turn('refund', 'No good documents came in time. Take your money back.', 'Get refund')
  }
  if (key === 'attestor') {
    if (at === 'staking' && d.stakes[index] === 0n) return turn('stake', `Stake ${STAKE_POL} POL to join this escrow.`, 'Stake', d.terms.setupDeadline)
    if (at === 'setupLate' && d.stakes[index] > 0n) return turn('lapse', 'The escrow lapsed. Free your stake.', 'Free my stake')
    if (at === 'checking' && !d.docVotes[index]) return turn('examine', 'The seller has presented the documents. Check them against the terms.', 'Check documents', d.examineBy)
    if (at === 'arrived' && !isSet(d.deliveryVotes[index])) return turn('deliver', 'The courier says it is delivered. Confirm it.', 'Confirm delivery', d.deliverBy)
  }
  if (key === 'arbitrator' && at === 'arbitration') return turn('rule', 'You have been asked to decide.', 'Decide', d.ruleBy)
  if (key === 'buyer' || key === 'seller') {
    if (at === 'examineLate' || at === 'deliveryLate') return turn('escalate', 'The attestors ran out of time. Send it to the arbitrator.', 'Send it on')
    if (at === 'rulingLate') return turn('force', 'The arbitrator did not decide in time. Close the escrow.', 'Close it')
    if (at === 'arbitration' && !hasSpoken(d, account)) return turn('answer', 'The arbitrator is deciding. Give your side.', 'Give your side', d.ruleBy)
  }
  return null
}

// ---------- words for everyone else ----------

const missing = (d, has) => {
  const names = [1, 2, 3].filter((n) => !has(n - 1))
  if (names.length === 1) return `attestor ${names[0]}`
  return `attestors ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
const cap = (s) => s[0].toUpperCase() + s.slice(1)

// { state: word for the list, tone, waiting: what happens next, head, money }
export function describe(d) {
  const at = situation(d)
  const t = d.terms
  const make = (state, waiting, tone = 'plain') => ({ state, waiting, tone })
  switch (at) {
    case 'proposed': return make('Proposed', `The seller, by ${day(t.setupDeadline)}`)
    case 'staking': return make('Accepted', `${cap(missing(d, (i) => d.stakes[i] > 0n))}, to stake`)
    case 'ready': return make('Ready', `The buyer, to lock the money by ${day(t.setupDeadline)}`)
    case 'setupLate': return make('Lapsed', 'Nobody. The money was never locked')
    case 'locked': return make('Money locked', `The seller, to ship by ${day(t.shipBy)}`)
    case 'shipLate': return make('Not shipped', 'The buyer, to take the money back', 'warn')
    case 'shipped': return make('Shipped', `The seller, to present documents by ${day(d.presentBy)}`)
    case 'presentLate': return make('Documents late', 'The buyer, to take the money back', 'warn')
    case 'checking': return make('Checking documents', `${cap(missing(d, (i) => d.docVotes[i] > 0))}, by ${day(d.examineBy)}`)
    case 'examineLate': return make('Vote missed', 'The buyer or seller, to send it to the arbitrator', 'warn')
    case 'refused': return make('Documents refused', `The seller, to fix them by ${day(d.presentBy)}`, 'bad')
    case 'askOnly': return make('Documents refused', `The seller, to ask the arbitrator by ${day(d.askBy)}`, 'bad')
    case 'onItsWay': return make('On its way', 'The courier, then the attestors')
    case 'arrived': return make('Delivered', `${cap(missing(d, (i) => isSet(d.deliveryVotes[i])))}, to confirm delivery`)
    case 'deliveryLate': return make('Not delivered', 'The buyer or seller, to send it to the arbitrator', 'warn')
    case 'delivered': return make('Delivered', `The buyer, until ${dayTime(d.objectBy)}`)
    case 'released': return make('Ready to pay', 'The seller, to take the payment')
    case 'arbitration': return make(d.why <= WHY.FaultyDocuments ? 'Claim open' : 'With the arbitrator', `The arbitrator, by ${day(d.ruleBy)}`, 'bad')
    case 'rulingLate': return make('Ruling missed', 'The buyer or seller, to close the escrow', 'warn')
    case 'paid': return make('Paid', `Finished on ${day(d.closedAt)}`, 'ok')
    case 'refunded': return make('Refunded', `Finished on ${day(d.closedAt)}`)
    default: return make('Lapsed', `Ended on ${day(d.closedAt)}`)
  }
}

export function moneyLine(d) {
  const at = situation(d)
  if (at === 'paid') return 'Paid to the seller'
  if (at === 'refunded') return 'Returned to the buyer'
  if (d.phase < PHASE.Locked || at === 'lapsed') return 'Nothing locked'
  if (d.phase === PHASE.Arbitration) return 'Frozen until the arbitrator decides'
  return 'Locked in the contract'
}

export const WHY_TEXT = {
  [WHY.Fraud]: 'Fraud',
  [WHY.NeverArrived]: 'Never arrived',
  [WHY.FaultyDocuments]: 'Faulty documents',
  [WHY.SellerAsked]: 'The seller disagrees with the refusal of the documents',
  [WHY.NoDocumentVote]: 'The attestors did not judge the documents in time',
  [WHY.NoDelivery]: 'Delivery was not confirmed in time',
}

// How a finished escrow ended, in one sentence.
export const ENDED = {
  [HOW.CardAccepted]: 'The buyer scanned the secret card and accepted the goods.',
  [HOW.NoObjection]: 'Delivery was confirmed and 72 hours passed without a claim.',
  [HOW.Ruling]: 'The arbitrator decided.',
  [HOW.ArbitratorSilent]: 'The arbitrator did not decide in time, so the contract applied its rule.',
  [HOW.NotShipped]: 'The seller did not ship in time.',
  [HOW.NoDocuments]: 'The seller did not present matching documents in time.',
  [HOW.SetupExpired]: 'Not everyone was ready in time, so no money was ever locked.',
}

// An attestor's refusal is stored as lines of "Quantity: 11 packages".
export const joinDifferences = (list) => list.map(({ what, says }) => `${what}: ${says}`).join('\n')
export const splitDifferences = (reason) =>
  reason.split('\n').map((line) => {
    const at = line.indexOf(':')
    return at < 0 ? { what: 'Note', says: line } : { what: line.slice(0, at), says: line.slice(at + 1).trim() }
  })
