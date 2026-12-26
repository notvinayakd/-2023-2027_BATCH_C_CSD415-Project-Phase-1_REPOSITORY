import deployments from '../contracts/deployments.json'

// Everything that differs between your computer and the hosted app. The values
// come from .env (see .env.example). Without one, everything is local.
const env = import.meta.env

const NETWORKS = {
  31337: {
    name: 'Local test chain',
    rpcUrl: 'http://127.0.0.1:8545',
    explorer: '',
  },
  80002: {
    name: 'Polygon Amoy testnet',
    rpcUrl: 'https://polygon-amoy.drpc.org',
    explorer: 'https://amoy.polygonscan.com',
  },
}
const chainId = Number(env.VITE_CHAIN_ID || 31337)
if (!NETWORKS[chainId]) throw new Error(`VITE_CHAIN_ID ${chainId} is not a network TrustLC knows`)

export const NETWORK = {
  chainId,
  ...NETWORKS[chainId],
  ...(env.VITE_RPC_URL ? { rpcUrl: env.VITE_RPC_URL } : {}),
  currency: { name: 'POL', symbol: 'POL', decimals: 18 },
}

// Where deploy-trade.ts put the contract, and what each attestor stakes there.
export const REGISTRY = deployments[chainId]?.registry ?? ''
export const STAKE_POL = deployments[chainId]?.stake ?? '1'

const site = (url) => url.replace(/\/+$/, '')

// DemoShip Courier's website.
export const COURIER_URL = site(env.VITE_COURIER_URL || 'http://localhost:4000')

// The attestor's own zkTLS checker, which runs on the attestor's computer.
export const WITNESS_URL = site(env.VITE_WITNESS_URL || 'http://127.0.0.1:7047')

// Shows the testing tools: skipping time, test money, demo wallets, sample
// documents. They only work on the local chain and disappear everywhere else.
export const TESTING = chainId === 31337

// Hardhat's public test accounts, for the "Fill in the demo wallets" button.
export const DEMO_WALLETS = {
  buyer: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  seller: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  attestors: [
    '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65',
  ],
  arbitrator: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
}

// "buyer", "attestor 2" and so on, so the demo accounts are easy to tell apart.
export function demoRole(address) {
  if (!TESTING) return ''
  const is = (a) => a.toLowerCase() === address.toLowerCase()
  const n = DEMO_WALLETS.attestors.findIndex(is)
  if (n >= 0) return `Demo attestor ${n + 1}`
  const role = ['buyer', 'seller', 'arbitrator'].find((r) => is(DEMO_WALLETS[r]))
  return role ? `Demo ${role}` : ''
}
