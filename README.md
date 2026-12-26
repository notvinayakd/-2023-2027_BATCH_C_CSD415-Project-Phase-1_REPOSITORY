# TrustLC

**Trust-minimized blockchain escrow for Letter of Credit trade finance.**

Final-year B.Tech capstone (CSD415), College of Engineering Chengannur, APJ Abdul Kalam
Technological University, 2026.

---

## The problem

International trade runs on the Letter of Credit: an importer's bank promises to pay an
exporter once documents prove the goods shipped and cleared customs. It works, but it is
slow, paper-heavy, and every party has to trust a chain of correspondent banks.

The obvious fix — hold the money in a smart contract — hits a wall immediately. **A
blockchain cannot browse the web.** It cannot look at a customs portal and see whether a
shipment cleared. Someone has to tell it, and that someone has every incentive to lie.

## The approach

TrustLC removes the trusted intermediary rather than replacing it with a different one.

1. An escrow contract on **Polygon** holds the importer's funds.
2. Three independent **attestors** watch a customs portal.
3. Each attestor uses **zkTLS** ([TLSNotary](https://tlsnotary.org)) to obtain a
   cryptographic proof of what the portal actually served — a guarantee ordinary HTTPS
   cannot give, because HTTPS proves a response to *you* but not to a third party.
4. When **2 of 3** attestors agree the shipment cleared, the contract releases the funds.
5. Attestors post a stake. Lying costs them money. An arbitrator can act **only** when the
   quorum fails, and has no powers while consensus holds.

No notary, no oracle operator, and no party who can both lie and profit from it.

---

## Repository layout

| Path | What it is |
|---|---|
| `contracts/` | Solidity escrow contract and its test suite (Hardhat 3, Solidity, Mocha + ethers). Note the `contracts/contracts/` nesting — that is Hardhat's own convention for `.sol` sources. |
| `courier/` | DemoShip Courier, a mock courier website and staff phone app. Node.js + Express + Postgres. It replaces the mock customs portal, which is kept in git under the tag `customs-portal`. |
| `app/` | The new escrow app (React 19 + Vite + ethers 6) for `TradeEscrow.sol`: secret card in the package, documents checked by attestors, disputes. Includes the file server for documents and photos. See `app/README.md`. |
| `zktls/` | The checker each attestor runs (Rust, TLSNotary). It proves what the courier's page said before a delivery vote. See `zktls/README.md`. |
| `frontend/` | The first dApp, for `Escrow.sol` (React 19 + Vite + ethers 6). The wallet is the identity; roles are derived per escrow, and the contract enforces every permission. |
| `docs/` | Project knowledge base, team roadmap, interactive prototype, and portal screenshots. |

## Stack

| Layer | Choice |
|---|---|
| Chain | Polygon Amoy testnet |
| Contracts | Solidity, Hardhat 3 |
| zkTLS | TLSNotary |
| Courier | Node.js 22 or later, Express 5, Postgres (Neon) |
| Frontend | React 19, Vite, ethers 6 |

---

## Running it

### Mock courier

```
cd courier
npm install
npm start
```

Opens on `http://localhost:4000`. `npm test` runs the tests. Accounts, hosting and the
phone app are covered in `courier/README.md`, and the public record in
`courier/COURIER_SPEC.md`.

### Contracts

```
cd contracts
npm install
npx hardhat test
```

Requires Node.js 22.13 or later, and `git` on PATH.

### The whole system

Run `npm install` once in `contracts`, `courier` and `app`. Then:

```
cd app
npm start
```

Starts the local chain, the courier website, the zkTLS checker, the file server and the app,
adds sample escrows and opens `http://localhost:5173`. MetaMask setup, a full run and the steps
to put it online are in `app/README.md`.

### First frontend (older contract)

Use separate terminals.

```
cd contracts
npx hardhat node          # terminal 1: local chain (id 31337, port 8545)

cd contracts
npx hardhat run scripts/deploy-local.ts --network localhost   # terminal 2: optional demo escrow

cd frontend
npm install
npm run dev               # terminal 3: http://localhost:5173
```

Import the Hardhat test accounts into MetaMask to play each role (importer, exporter,
attestors, arbitrator). The app can also create escrows itself through "Propose escrow",
so the deploy script is optional. Each attestor stakes 1 POL, and an escrow can be at
most 2 POL.

To demo a deadline without waiting, fast-forward the local chain (development only):

```
cd contracts
node scripts/skip-time.mjs 2d     # also accepts minutes (90) or hours (3h)
```

---

## Project status

| Phase | Scope | State |
|---|---|---|
| 0 | Proposal, literature review | Complete |
| 1 | Escrow contract (staking, slashing, disputes, backstops) | Built and tested; testnet deploy pending |
| 2 | Mock courier (replaces the customs portal) | Built and tested, not yet deployed. The contract and frontend still use the customs status codes and are updated next |
| 2b | New escrow contract with the secret card, and its app | Built and tested locally, connected to the courier website. Testnet deploy pending |
| 3 | zkTLS attestation layer | Built with TLSNotary and tested locally against the courier website |
| 4 | Frontend | Working local build (propose, list, notifications, disconnect); full manual test pass pending |

## Team

Vinayak D · Aleena M · Karthik M · Roshan Joseph
Guide: Smt. Alka Vijay

---

## Scope, stated openly

A production deployment would read two independent systems — the carrier's for dispatch and
the destination customs authority's for clearance. This project collapses both into a single
mock portal. That is a deliberate scoping decision for a student proof of concept, and it
does not weaken the trust argument: zkTLS proves *what a named server said*, whether that
server serves one event type or two.

TLSNotary is pre-1.0 and unaudited at the time of writing. It is pinned to an exact release.
