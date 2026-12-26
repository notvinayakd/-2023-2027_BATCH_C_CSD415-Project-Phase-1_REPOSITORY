// npm start: runs all of TrustLC on this computer, in one window.
//   1. the local Hardhat chain    2. DemoShip Courier
//   3. the contract and samples   4. the zkTLS checker
//   5. the file server            6. the app
// Ctrl+C stops it all.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { seed } from './seed.mjs'

const RPC = 'http://127.0.0.1:8545'
const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const app = at('')
const contracts = at('../contracts')
const courier = at('../courier')
const zktls = at('../zktls')
const hardhat = at('../contracts/node_modules/hardhat/dist/src/cli.js')
const vite = at('node_modules/vite/bin/vite.js')

const children = []
const end = (code = 0) => {
  for (const child of children) child.kill()
  process.exit(code)
}
const stop = (message) => {
  console.error(`\n${message}\n`)
  end(1)
}
process.on('SIGINT', () => end())
process.on('SIGTERM', () => end())

if (existsSync(at('.env'))) console.log('Note: npm start always uses this computer. The settings in .env are for the hosted app.')
if (!existsSync(hardhat)) stop('First run "npm install" in the contracts folder.')
if (!existsSync(vite)) stop('First run "npm install" in the app folder.')
if (!existsSync(at('../courier/node_modules'))) stop('First run "npm install" in the courier folder.')

// Every program gets the local settings, whatever .env says.
const env = { ...process.env, VITE_CHAIN_ID: '31337', VITE_RPC_URL: RPC, VITE_COURIER_URL: 'http://localhost:4000', VITE_WITNESS_URL: 'http://127.0.0.1:7047', DATABASE_URL: '' }
const start = (program, args, options) => {
  const child = spawn(program, args, { stdio: 'inherit', env, ...options })
  children.push(child)
  return child
}
const node = (args, options) => start(process.execPath, args, options)
const needed = (child, name) => child.on('exit', () => stop(`${name} stopped, so everything stops. The reason is above.`))

async function rpc(method, params = []) {
  const response = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return (await response.json()).result
}
const answers = (url) => fetch(url).then(() => true, () => false)
const chainId = () => rpc('eth_chainId').catch(() => null)
const registry = async () => {
  const file = new URL('../src/contracts/deployments.json', import.meta.url)
  return JSON.parse(await readFile(file, 'utf8').catch(() => '{}'))['31337']?.registry
}
async function until(ready, what) {
  for (let i = 0; !(await ready()); i++) {
    if (i > 240) stop(`${what} did not start.`)
    await new Promise((done) => setTimeout(done, 250))
  }
}

for (const [url, what] of [['http://localhost:5173', 'the old app or another copy of this one'], ['http://localhost:4100/api/health', 'another copy of this app']])
  if (await answers(url)) stop(`${url} is already in use, probably by ${what}. Close it and try again.`)

// ---------- 1. the chain ----------
const running = await chainId()
if (running && running !== '0x7a69') stop(`Another blockchain is already using ${RPC}. Close it and try again.`)
if (running) {
  console.log('Using the Hardhat chain that is already running.')
} else {
  console.log('Starting the local chain...')
  // Its log is long and shows the test keys, so it is not printed.
  needed(node([hardhat, 'node'], { cwd: contracts, stdio: ['ignore', 'ignore', 'inherit'] }), 'The local chain')
  await until(chainId, 'The local chain')
}

// ---------- 2. the courier ----------
if (await answers('http://localhost:4000/healthz')) {
  console.log('DemoShip Courier is already running.')
} else {
  // It notes every visit, which would drown everything else here.
  needed(node(['start.js'], { cwd: courier, stdio: ['ignore', 'ignore', 'inherit'] }), 'DemoShip Courier')
  await until(() => answers('http://localhost:4000/healthz'), 'DemoShip Courier')
}

// ---------- 3. the contract ----------
const known = await registry()
if (known && (await rpc('eth_getCode', [known, 'latest'])) !== '0x') {
  console.log('The contract is already there.')
} else {
  console.log('Compiling and deploying the contract. The first time takes a minute...')
  const code = await new Promise((done) => node([hardhat, 'run', 'scripts/deploy-trade.ts', '--network', 'localhost'], { cwd: contracts }).on('exit', done))
  if (code !== 0) stop('The contract could not be deployed. The reason is above.')
  console.log('Adding sample escrows...')
  await seed(RPC, await registry(), 'http://localhost:4000').catch((e) => console.log(`The samples are not complete: ${e.message}`))
}

// ---------- 4. the zkTLS checker ----------
const name = process.platform === 'win32' ? 'trustlc-witness.exe' : 'trustlc-witness'
const witness = [`${zktls}/target/release/${name}`, `${zktls}/bin/${name}`].find(existsSync)
if (witness) needed(start(witness, ['local', '--data', `${zktls}/data`], { cwd: zktls }), 'The zkTLS checker')
else console.log(`\nThe zkTLS checker is missing, so attestors cannot confirm deliveries.\nSee zktls/README.md for how to get ${name}.\n`)

// ---------- 5 and 6. the file server and the app ----------
needed(node(['server/start.js'], { cwd: app }), 'The file server')
await until(() => answers('http://localhost:4100/api/health'), 'The file server')
needed(node([vite, '--open'], { cwd: app }), 'The app')
await until(() => answers('http://localhost:5173'), 'The app')
console.log(`
Everything is running:
  TrustLC            http://localhost:5173
  DemoShip Courier   http://localhost:4000
Press Ctrl+C to stop. Stopping also wipes the local chain.
`)
