// Who may open an escrow's files is decided by the blockchain, not by this server.
import { ethers } from 'ethers'
import escrowAbi from '../src/contracts/TradeEscrow.json' with { type: 'json' }
import registryAbi from '../src/contracts/TradeRegistry.json' with { type: 'json' }
import { config } from './config.js'
import { ApiError } from './errors.js'

const provider = new ethers.JsonRpcProvider(config.rpcUrl, config.chainId, { staticNetwork: true })
const registry = new ethers.Contract(config.registry || ethers.ZeroAddress, registryAbi, provider)

// The people never change after an escrow is made, so they are read once.
const known = new Map()

/** { buyer, seller, arbitrator, attestors } of an escrow, all in lower case. */
export async function peopleOf(escrow) {
  if (known.has(escrow)) return known.get(escrow)
  let people
  try {
    if (!(await registry.isEscrow(escrow))) throw new ApiError(404, 'no_escrow', 'There is no escrow with this code.')
    const info = await new ethers.Contract(escrow, escrowAbi, provider).getInfo()
    people = {
      buyer: info.buyer.toLowerCase(),
      seller: info.seller.toLowerCase(),
      arbitrator: info.arbitrator.toLowerCase(),
      attestors: [...info.attestors].map((a) => a.toLowerCase()),
    }
  } catch (err) {
    if (err instanceof ApiError) throw err
    console.error('[chain]', err.shortMessage ?? err.message)
    throw new ApiError(502, 'chain_down', 'The blockchain does not answer. Try again in a moment.')
  }
  if (known.size > 5000) known.clear()
  known.set(escrow, people)
  return people
}

/** True once an escrow has ended: nothing can be added after that. */
export async function hasEnded(escrow) {
  const info = await new ethers.Contract(escrow, escrowAbi, provider).getInfo()
  return Number(info.phase) >= 5
}
