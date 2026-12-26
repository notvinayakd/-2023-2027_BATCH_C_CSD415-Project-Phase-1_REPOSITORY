# TrustLC app

The escrow app: React 19, Vite and ethers 6, with a small file server. The wallet is the
login, and each wallet's role comes from the escrow it opens.

| Part | What it does | Where |
|---|---|---|
| Contract | Holds the money and every rule | `../contracts` (`TradeEscrow.sol`, `TradeRegistry.sol`) |
| App | The screens. Every step is signed in MetaMask | `src/` |
| File server | Keeps documents and photos for the six people in an escrow | `server/` |
| DemoShip Courier | Stands in for DHL or DTDC | `../courier` |
| zkTLS checker | Proves to an attestor what the courier's website said | `../zktls` |

The older `Escrow.sol` and the `frontend` folder are separate and still work as before.

## Run everything on one computer

Needs Node.js 22.13 or later and Chrome with MetaMask. The first time, in Command Prompt from
the project folder:

```
cd contracts
npm install
cd ..\courier
npm install
cd ..\app
npm install
npm start
```

After that only `npm start` in `app`. It starts the chain, the contract, the courier, the
checker, the file server and the app, and opens `http://localhost:5173`. Ctrl+C stops it all
and wipes the local chain. Close the old frontend, chain or courier windows first.

## Set up MetaMask (once)

1. Best in a separate Chrome profile, away from any wallet with real money.
2. Import the six test accounts below, each with its private key.
3. Open the app and press **Connect wallet**. Tick **all six** accounts in MetaMask.
   MetaMask then asks to add the local test chain. Approve it.
4. To play another role, choose that account in the app's wallet menu or in MetaMask.

| Role | Address | Private key |
|---|---|---|
| Buyer | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80` |
| Seller | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d` |
| Attestor 1 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a` |
| Attestor 2 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | `0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6` |
| Attestor 3 | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` | `0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a` |
| Arbitrator | `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` | `0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba` |

These keys come with Hardhat and are public. **Never send real money to these accounts.**

**After every restart**, clear MetaMask's old history for each account you use, or its
transactions can fail or hang: menu > Settings > Developer tools > **Delete activity and nonce
data**, with the local test chain selected.

If the old frontend already added chain 31337 to MetaMask, amounts may show there as ETH
instead of POL. The numbers are the same.

## A full run

1. Buyer: **New escrow**, "Fill in an example", "Fill in the demo wallets", and sign.
2. Seller: accept the terms. Each attestor: stake 1 POL. Buyer: lock the money.
3. Seller: at DemoShip Courier (`http://localhost:4000`, account `sender-01`) book a parcel with
   the same packages, weight and destination as the terms. Copy its tracking number.
4. Seller: enter the number, print the secret card, sign.
5. Seller: add the documents. MetaMask first asks to sign in to the file server, which is free.
   Two attestors open them, compare them and vote.
6. Courier staff (`staff-01`): set the parcel to Picked up, In transit, Out for delivery, Delivered.
7. Two attestors: **Check with zkTLS**, then vote.
8. Buyer: **Scan the card** with the webcam, use a picture, or type the code. The seller is paid
   in that same transaction.

Instead of step 8 the buyer can report a problem, which goes to the arbitrator, or stay silent:
skip 73 hours with the testing tools, and then the seller can take the payment.

## Put it online

Everything below has a free plan. Do it in this order.

**1. The courier.** Follow `../courier/README.md`. Note its address.

**2. The contract, on the Polygon Amoy testnet.** Make a new MetaMask account only for this and
get about 0.3 test POL for it from <https://faucet.polygon.technology>. Then:

```
cd contracts
npx hardhat keystore set AMOY_RPC_URL
npx hardhat keystore set AMOY_PRIVATE_KEY
npx hardhat run scripts/deploy-trade.ts --network amoy
```

The first two ask for the value and keep it encrypted on your computer. A free RPC address is
`https://polygon-amoy.drpc.org`. The key is the new account's private key. The last command
writes the contract's address into `app/src/contracts/deployments.json`. Commit that file.

Test POL is scarce, so on Amoy each attestor stakes 0.02 POL and an escrow holds at most 0.04.
To change it, run `set STAKE_POL=0.05` before the last command.

**3. The app.** On Vercel: **Add New > Project**, the same repository, **Root Directory** `app`.
Add `VITE_CHAIN_ID` = `80002` and `VITE_COURIER_URL` = the courier's address. Deploy, then under
**Storage** connect a **Neon** database in Singapore, and redeploy. All settings are listed in
[.env.example](.env.example). `https://YOUR-APP.vercel.app/api/health` must say `"ok":true`.

**4. The attestors.** Each runs the checker on their own computer: `../zktls/README.md`.

Everything tagged "Testing phase only" disappears by itself on Amoy.

**On a phone:** install MetaMask, and open the app's address in MetaMask's own browser. Scanning
uses the phone's camera.

## Tests

```
npm test            in app: the file server
npm test            in courier
npx hardhat test    in contracts
cargo test          in zktls, needs Rust
```

## Limits, stated openly

- The contract was tested, also with random deals, but not audited. Use test money only.
- A blockchain does nothing by itself. After 72 quiet hours somebody has to press the button
  that pays the seller.
- What people write in a claim is public on the blockchain. Files are not: only the six people in
  an escrow can open them. Whoever runs the file server's database could read them too.
- zkTLS proves what the courier's website said. It cannot see into the package.
