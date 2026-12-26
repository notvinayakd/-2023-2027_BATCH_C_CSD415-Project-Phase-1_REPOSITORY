// Deploys TradeRegistry and tells the app where it is.
//
//   npx hardhat run scripts/deploy-trade.ts --network localhost
//   npx hardhat run scripts/deploy-trade.ts --network amoy
//
// Locally it uses Hardhat's last test account, which nobody plays, so a fresh
// chain always gives the registry the same address. On Amoy it uses the account
// of AMOY_PRIVATE_KEY.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { network } from "hardhat";

const { ethers } = await network.create();
const chainId = Number((await ethers.provider.getNetwork()).chainId);
const deployer = (await ethers.getSigners()).at(-1)!;

// What each attestor stakes, in POL. A deal is at most twice this. Free test
// POL is scarce on Amoy, so it is small there.
const stake = process.env.STAKE_POL ?? (chainId === 80002 ? "0.02" : "1");

const registry = await ethers.deployContract("TradeRegistry", [ethers.parseEther(stake)], deployer);
await registry.waitForDeployment();
const address = await registry.getAddress();

const out = new URL("../../app/src/contracts/", import.meta.url);
await mkdir(out, { recursive: true });
for (const name of ["TradeEscrow", "TradeRegistry"]) {
  const file = new URL(`../artifacts/contracts/${name}.sol/${name}.json`, import.meta.url);
  const { abi } = JSON.parse(await readFile(file, "utf8"));
  await writeFile(new URL(`${name}.json`, out), JSON.stringify(abi, null, 2) + "\n");
}
const file = new URL("deployments.json", out);
const known = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
known[chainId] = { registry: address, stake };
await writeFile(file, JSON.stringify(known, null, 2) + "\n");
console.log(`TradeRegistry on chain ${chainId}: ${address}, stake ${stake} POL`);
