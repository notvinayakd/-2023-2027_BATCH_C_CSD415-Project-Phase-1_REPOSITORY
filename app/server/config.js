// Settings of the file server, read once from the environment. See .env.example.
import { fileURLToPath } from 'node:url'
import deployments from '../src/contracts/deployments.json' with { type: 'json' }

const env = process.env
const hosted = Boolean(env.VERCEL) || env.NODE_ENV === 'production'
const chainId = Number(env.VITE_CHAIN_ID || 31337)

export const config = {
  hosted,
  port: Number(env.PORT || 4100),
  chainId,
  registry: deployments[chainId]?.registry ?? '',
  // A private address with a key may be used here: it stays on the server.
  rpcUrl: env.RPC_URL || env.VITE_RPC_URL || (chainId === 31337 ? 'http://127.0.0.1:8545' : 'https://polygon-amoy.drpc.org'),
  databaseUrl: env.DATABASE_URL || '',
  dataDir: env.DATA_DIR || fileURLToPath(new URL('../data', import.meta.url)),
  sessionHours: 12,
  // A database on a free plan is small, so each escrow gets a share of it.
  escrowBytes: Number(env.ESCROW_MEGABYTES || 60) * 1024 * 1024,
}

/** Reasons this server cannot work yet. Names settings, never their values. */
export function problems() {
  const found = []
  if (!config.registry) found.push(`The contract is not deployed on chain ${config.chainId}. Run deploy-trade.ts first.`)
  if (hosted && !config.databaseUrl) found.push('DATABASE_URL is not set. Connect a Postgres database.')
  if (hosted && config.chainId === 31337) found.push('VITE_CHAIN_ID is not set. A hosted site cannot use the local test chain.')
  return found
}
