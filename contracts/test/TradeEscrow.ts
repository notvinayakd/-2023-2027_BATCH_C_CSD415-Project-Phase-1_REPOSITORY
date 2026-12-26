import { expect } from "chai";
import { network } from "hardhat";

const { ethers, provider } = await network.create();

const DAY = 24 * 60 * 60;
const AMOUNT = ethers.parseEther("1.5");
const FEE = (AMOUNT * 200n) / 10000n;
const BOND = (AMOUNT * 500n) / 10000n;
const STAKE = ethers.parseEther("1");
const SECRET = "K7QM2XPD9RVAH4TE";
const RECORD = ethers.id("courier record: delivered");
const DOCS: [string, string, string] = [ethers.id("invoice"), ethers.id("packing"), ethers.id("awb")];
const NONE = ethers.ZeroHash;
const Phase = { Proposed: 0n, Accepted: 1n, Locked: 2n, Shipped: 3n, Arbitration: 4n, Paid: 5n, Refunded: 6n, Lapsed: 7n };
const How = { CardAccepted: 1n, NoObjection: 2n, Ruling: 3n, ArbitratorSilent: 4n, NotShipped: 5n, NoDocuments: 6n, SetupExpired: 7n };

const [buyer, seller, a1, a2, a3, arb, stranger] = await ethers.getSigners();

async function now() {
  return (await ethers.provider.getBlock("latest"))!.timestamp;
}
async function skip(seconds: number) {
  await provider.request({ method: "evm_increaseTime", params: [seconds] });
  await provider.request({ method: "evm_mine", params: [] });
}
async function terms(over = {}) {
  const t = await now();
  return {
    ref: "KOC-RTM-0014", goods: "Black pepper, whole", origin: "Kochi, India",
    destination: "Rotterdam, Netherlands", packages: 12, weightGrams: 184500, requiredDocs: 7,
    amount: AMOUNT, setupDeadline: t + 5 * DAY, shipBy: t + 10 * DAY, expiry: t + 40 * DAY,
    arbitrationWindow: 5 * DAY, ...over,
  };
}

let registry: any;
async function freshRegistry() {
  registry = await ethers.deployContract("TradeRegistry", [STAKE]);
}
async function propose(over = {}, who: any = {}) {
  const args = [
    who.seller ?? seller.address,
    who.arb ?? arb.address,
    who.attestors ?? [a1.address, a2.address, a3.address],
    await terms(over),
  ];
  const address = await registry.connect(buyer).propose.staticCall(...args);
  await registry.connect(buyer).propose(...args);
  return (await ethers.getContractAt("TradeEscrow", address)) as any;
}
let serial = 0;
const as = (e: any, who: any) => e.connect(who) as any;

// Each helper takes the deal one step further.
async function accepted() { const e = await propose(); await as(e, seller).accept(); return e; }
async function locked() {
  const e = await accepted();
  for (const a of [a1, a2, a3]) await as(e, a).stake({ value: STAKE });
  await as(e, buyer).lock({ value: AMOUNT + FEE });
  return e;
}
async function shipped() {
  const e = await locked();
  await as(e, seller).ship(`TRK-${10000000 + serial++}`, await e.cardHash(SECRET));
  return e;
}
async function presented() { const e = await shipped(); await as(e, seller).present(DOCS); return e; }
async function passed() {
  const e = await presented();
  await as(e, a1).voteDocuments(1, true, "");
  await as(e, a3).voteDocuments(1, true, "");
  return e;
}
async function delivered() {
  const e = await passed();
  await as(e, a1).voteDelivered(RECORD);
  await as(e, a2).voteDelivered(RECORD);
  return e;
}
async function claimed(why = 1) {
  const e = await delivered();
  await as(e, buyer).claim(why, "The packages hold sand", ethers.id("video"), { value: BOND });
  return e;
}
// Nothing may ever be left behind once every attestor has collected.
async function expectEmpty(e: any) {
  for (const a of [a1, a2, a3]) if ((await e.owed(a.address)) > 0n) await as(e, a).collect();
  expect(await ethers.provider.getBalance(await e.getAddress())).to.equal(0n);
}

describe("TradeRegistry", () => {
  beforeEach(freshRegistry);

  it("starts an escrow once, and only from the registry", async () => {
    const e = await propose();
    const args = [buyer.address, seller.address, arb.address, [a1.address, a2.address, a3.address], await terms()];
    await expect(as(e, stranger).start(...args)).to.be.revertedWith("Already started");
    const code: any = await ethers.getContractAt("TradeEscrow", await registry.escrowCode());
    await expect(as(code, stranger).start(...args)).to.be.revertedWith("Already started");
  });

  it("works with another stake, and caps the amount at two stakes", async () => {
    const small = ethers.parseEther("0.02");
    registry = await ethers.deployContract("TradeRegistry", [small]);
    await expect(propose({ amount: small * 2n + 1n })).to.be.revertedWith("Amount out of range");
    const e = await propose({ amount: small * 2n });
    await as(e, seller).accept();
    await expect(as(e, a1).stake({ value: STAKE })).to.be.revertedWith("Send exactly the stake");
    await as(e, a1).stake({ value: small });
  });

  it("lists an escrow for all six wallets and nobody else", async () => {
    const e = await propose();
    const address = await e.getAddress();
    for (const w of [buyer, seller, a1, a2, a3, arb])
      expect(await registry.listFor(w.address)).to.deep.equal([address]);
    expect(await registry.listFor(stranger.address)).to.deep.equal([]);
  });

  it("makes the caller the buyer", async () => {
    expect((await (await propose()).getInfo()).buyer).to.equal(buyer.address);
  });

  it("accepts a tracking number once, across all escrows", async () => {
    const one = await locked();
    const two = await locked();
    await as(one, seller).ship("TRK-55555555", await one.cardHash(SECRET));
    await expect(as(two, seller).ship("TRK-55555555", await two.cardHash(SECRET)))
      .to.be.revertedWith("Tracking number already used");
  });

  it("refuses lower case and spaces, which could disguise a used number", async () => {
    const e = await locked();
    for (const bad of ["trk-55555555", "TRK 55555555", "TRK"])
      await expect(as(e, seller).ship(bad, await e.cardHash(SECRET))).to.be.revertedWith("Bad tracking number");
  });

  it("does not let an outsider use up tracking numbers", async () => {
    await expect(registry.connect(stranger).useTrackingNumber("TRK-55555555")).to.be.revertedWith("Not an escrow");
  });
});

describe("TradeEscrow setup", () => {
  beforeEach(freshRegistry);

  it("rejects a wallet named twice: no party can be its own attestor or arbitrator", async () => {
    const m = "Wallets must be different";
    await expect(propose({}, { attestors: [buyer.address, a2.address, a3.address] })).to.be.revertedWith(m);
    await expect(propose({}, { attestors: [a1.address, seller.address, a3.address] })).to.be.revertedWith(m);
    await expect(propose({}, { attestors: [a1.address, a1.address, a3.address] })).to.be.revertedWith(m);
    await expect(propose({}, { arb: a2.address })).to.be.revertedWith(m);
    await expect(propose({}, { seller: buyer.address })).to.be.revertedWith(m);
  });

  it("rejects bad terms", async () => {
    const t = await now();
    await expect(propose({ amount: ethers.parseEther("2.01") })).to.be.revertedWith("Amount out of range");
    await expect(propose({ amount: 0 })).to.be.revertedWith("Amount out of range");
    await expect(propose({ requiredDocs: 0 })).to.be.revertedWith("Choose a document");
    await expect(propose({ setupDeadline: t - 1 })).to.be.revertedWith("Setup date has passed");
    await expect(propose({ shipBy: t + DAY })).to.be.revertedWith("Ship date too early");
    await expect(propose({ expiry: t + 9 * DAY })).to.be.revertedWith("Expiry too early");
  });

  it("only the seller accepts, and stakes wait for that", async () => {
    const e = await propose();
    await expect(as(e, a1).stake({ value: STAKE })).to.be.revertedWith("Not possible at this step");
    await expect(as(e, stranger).accept()).to.be.revertedWith("Not your part");
    await as(e, seller).accept();
    expect((await e.getInfo()).phase).to.equal(Phase.Accepted);
  });

  it("takes money only after all three attestors have staked", async () => {
    const e = await accepted();
    await as(e, a1).stake({ value: STAKE });
    await as(e, a2).stake({ value: STAKE });
    await expect(as(e, buyer).lock({ value: AMOUNT + FEE })).to.be.revertedWith("All attestors must stake first");
    await expect(as(e, a1).stake({ value: STAKE })).to.be.revertedWith("Already staked");
    await expect(as(e, a3).stake({ value: STAKE - 1n })).to.be.revertedWith("Send exactly the stake");
    await as(e, a3).stake({ value: STAKE });
    await expect(as(e, buyer).lock({ value: AMOUNT })).to.be.revertedWith("Send the amount plus 2%");
    await as(e, buyer).lock({ value: AMOUNT + FEE });
    expect((await e.getInfo()).phase).to.equal(Phase.Locked);
  });

  it("gives stakes back when the deal lapses unfunded", async () => {
    const e = await accepted();
    await as(e, a1).stake({ value: STAKE });
    await expect(as(e, a1).lapse()).to.be.revertedWith("Too early");
    await skip(6 * DAY);
    await expect(as(e, a2).stake({ value: STAKE })).to.be.revertedWith("Too late");
    await as(e, a1).lapse();
    await expect(as(e, a1).collect()).to.changeEtherBalance(ethers, a1, STAKE);
    await expect(as(e, a2).collect()).to.be.revertedWith("Nothing to collect");
    await expectEmpty(e);
  });
});

describe("TradeEscrow secret card", () => {
  beforeEach(freshRegistry);

  it("pays at once when the buyer sends the secret, before any vote", async () => {
    const e = await shipped();
    const tx = as(e, buyer).acceptGoods(SECRET);
    // Nobody voted, so nobody earned the fee: it goes back to the buyer.
    await expect(tx).to.changeEtherBalances(ethers, [buyer, seller], [FEE, AMOUNT]);
    const i = await e.getInfo();
    expect([i.phase, i.how]).to.deep.equal([Phase.Paid, How.CardAccepted]);
    await expectEmpty(e);
  });

  it("is useless in anyone else's hands", async () => {
    const e = await delivered();
    for (const w of [seller, a1, arb, stranger])
      await expect(as(e, w).acceptGoods(SECRET)).to.be.revertedWith("Not your part");
  });

  it("refuses a wrong secret and a card from another escrow", async () => {
    const e = await shipped();
    const other = await shipped();
    await expect(as(e, buyer).acceptGoods("K7QM2XPD9RVAH4TF")).to.be.revertedWith("Code does not match");
    expect(await e.cardHash(SECRET)).to.not.equal(await other.cardHash(SECRET));
  });

  it("cannot pay twice", async () => {
    const e = await shipped();
    await as(e, buyer).acceptGoods(SECRET);
    await expect(as(e, buyer).acceptGoods(SECRET)).to.be.revertedWith("Nothing to accept");
  });

  it("lets the buyer accept after claiming, and returns the bond", async () => {
    const e = await claimed();
    await expect(as(e, buyer).acceptGoods(SECRET)).to.changeEtherBalances(ethers, [buyer, seller], [BOND, AMOUNT]);
    await expectEmpty(e);
  });
});

describe("TradeEscrow documents", () => {
  beforeEach(freshRegistry);

  it("needs every required document", async () => {
    const e = await shipped();
    await expect(as(e, seller).present([DOCS[0], NONE, DOCS[2]])).to.be.revertedWith("Missing document");
    await as(e, seller).present(DOCS);
    await expect(as(e, seller).present(DOCS)).to.be.revertedWith("Already presented");
  });

  it("passes on 2 of 3 and takes one vote each", async () => {
    const e = await presented();
    await as(e, a1).voteDocuments(1, true, "");
    await expect(as(e, a1).voteDocuments(1, true, "")).to.be.revertedWith("Already voted");
    await expect(as(e, stranger).voteDocuments(1, true, "")).to.be.revertedWith("Not your part");
    expect((await e.getInfo()).docs).to.equal(1n);
    await as(e, a2).voteDocuments(1, false, "Weight differs");
    expect((await e.getInfo()).docs).to.equal(1n);
    await as(e, a3).voteDocuments(1, true, "");
    expect((await e.getInfo()).docs).to.equal(2n);
  });

  it("lets the seller fix refused documents and be judged afresh", async () => {
    const e = await presented();
    await expect(as(e, a1).voteDocuments(1, false, "")).to.be.revertedWith("Say what differs");
    await as(e, a1).voteDocuments(1, false, "11 packages, not 12");
    await as(e, a3).voteDocuments(1, false, "11 packages, not 12");
    expect((await e.getInfo()).docs).to.equal(3n);
    await as(e, seller).present([DOCS[0], ethers.id("fixed"), DOCS[2]]);
    // A vote prepared for the old files must not count for the new ones.
    await expect(as(e, a2).voteDocuments(1, true, "")).to.be.revertedWith("Not being checked");
    await as(e, a1).voteDocuments(2, true, "");
    await as(e, a2).voteDocuments(2, true, "");
    expect((await e.getInfo()).docs).to.equal(2n);
  });

  it("leaves the seller three days to dispute a refusal made on the last day", async () => {
    const e = await shipped();
    await skip(21 * DAY - 60);
    await as(e, seller).present(DOCS);
    await skip(DAY);
    await as(e, a1).voteDocuments(1, false, "No");
    await as(e, a2).voteDocuments(1, false, "No");
    await expect(as(e, seller).present(DOCS)).to.be.revertedWith("Too late");
    await expect(as(e, buyer).refund()).to.be.revertedWith("Too early");
    const asked = await ethers.provider.send("evm_snapshot", []);
    await as(e, seller).askArbitrator("They match", NONE);
    expect((await e.getInfo()).phase).to.equal(Phase.Arbitration);
    await ethers.provider.send("evm_revert", [asked]);
    await skip(4 * DAY);
    await expect(as(e, seller).askArbitrator("They match", NONE)).to.be.revertedWith("Too late");
    await as(e, buyer).refund();
    await expectEmpty(e);
  });

  it("refunds everything when the seller never ships", async () => {
    const e = await locked();
    await expect(as(e, buyer).refund()).to.be.revertedWith("Too early");
    await skip(11 * DAY);
    await expect(as(e, seller).ship("TRK-77777777", ethers.id("x"))).to.be.revertedWith("Too late");
    await expect(as(e, buyer).refund()).to.changeEtherBalance(ethers, buyer, AMOUNT + FEE);
    await expectEmpty(e);
  });

  it("refunds when no documents are presented in 21 days, but not while they are checked", async () => {
    const e = await shipped();
    const checking = await presented();
    await skip(22 * DAY);
    await expect(as(checking, buyer).refund()).to.be.revertedWith("Documents were presented");
    await as(e, buyer).refund();
    expect((await e.getInfo()).how).to.equal(How.NoDocuments);
  });

  it("after 5 days without 2 of 3, only the attestors who did not vote lose 20%", async () => {
    const e = await presented();
    await as(e, a1).voteDocuments(1, true, "");
    await expect(as(e, seller).escalate()).to.be.revertedWith("Too early");
    await skip(6 * DAY);
    await as(e, seller).escalate();
    const i = await e.getInfo();
    expect(i.phase).to.equal(Phase.Arbitration);
    expect([...i.stakes]).to.deep.equal([STAKE, (STAKE * 8n) / 10n, (STAKE * 8n) / 10n]);
    // Attestor 1 is right when the seller is paid: whole fee plus both slashes.
    await as(e, arb).rule(true, [false, false, false]);
    expect(await e.owed(a1.address)).to.equal(STAKE + FEE + (STAKE * 4n) / 10n);
    await expectEmpty(e);
  });
});

describe("TradeEscrow delivery", () => {
  beforeEach(freshRegistry);

  it("waits for the documents, and needs two attestors who saw the same record", async () => {
    const early = await presented();
    await expect(as(early, a1).voteDelivered(RECORD)).to.be.revertedWith("Documents have not passed");
    const e = await passed();
    await as(e, a1).voteDelivered(RECORD);
    await as(e, a2).voteDelivered(ethers.id("another record"));
    expect((await e.getInfo()).deliveredAt).to.equal(0n);
    await as(e, a3).voteDelivered(RECORD);
    expect((await e.getInfo()).deliveredAt).to.not.equal(0n);
  });

  it("pays the seller after 72 quiet hours, not before, and splits the fee by correct votes", async () => {
    const e = await delivered();
    await skip(71 * 3600);
    await expect(as(e, seller).release()).to.be.revertedWith("Too early");
    await skip(2 * 3600);
    await expect(as(e, buyer).claim(1, "late", NONE, { value: BOND })).to.be.revertedWith("Too late");
    await expect(as(e, stranger).release()).to.changeEtherBalance(ethers, seller, AMOUNT);
    // Attestor 1 voted twice, attestors 2 and 3 once each: 2 : 1 : 1.
    expect([...(await e.getInfo()).rewards]).to.deep.equal([FEE / 2n, FEE / 4n, FEE / 4n]);
    await expectEmpty(e);
  });

  it("pays nothing for a guessed record", async () => {
    const e = await passed();
    await as(e, a2).voteDelivered(ethers.id("a guess"));
    await as(e, a1).voteDelivered(RECORD);
    await as(e, a3).voteDelivered(RECORD);
    await skip(73 * 3600);
    await as(e, seller).release();
    expect([...(await e.getInfo()).rewards]).to.deep.equal([FEE / 2n, 0n, FEE / 2n]);
    await expectEmpty(e);
  });

  it("goes to the arbitrator if delivery is never confirmed, and slashes nobody", async () => {
    const e = await passed();
    await skip(31 * DAY);
    await as(e, buyer).escalate();
    const i = await e.getInfo();
    expect([...i.stakes]).to.deep.equal([STAKE, STAKE, STAKE]);
    expect(i.why).to.equal(6n);
  });

  it("keeps the stakes locked until the deal ends", async () => {
    const e = await delivered();
    await expect(as(e, a1).collect()).to.be.revertedWith("Nothing to collect");
  });
});

describe("TradeEscrow claims and arbitration", () => {
  beforeEach(freshRegistry);

  it("freezes the money for a 5% bond and a real reason", async () => {
    const e = await delivered();
    await expect(as(e, buyer).claim(1, "Sand", NONE, { value: BOND - 1n })).to.be.revertedWith("Send the 5% bond");
    await expect(as(e, buyer).claim(4, "Sand", NONE, { value: BOND })).to.be.revertedWith("Not a reason");
    await expect(as(e, stranger).claim(1, "Sand", NONE, { value: BOND })).to.be.revertedWith("Not your part");
    await as(e, buyer).claim(1, "Sand", NONE, { value: BOND });
    await skip(4 * DAY);
    await expect(as(e, seller).release()).to.be.revertedWith("Not possible at this step");
  });

  it("false claim: the seller gets the money and the bond, less the 2% ruling fee", async () => {
    const e = await claimed();
    await expect(as(e, arb).rule(true, [false, false, false]))
      .to.changeEtherBalances(ethers, [seller, buyer, arb], [AMOUNT - FEE + BOND, 0n, FEE]);
    await expectEmpty(e);
  });

  it("true claim: the buyer gets the money and bond, and proven liars lose the whole stake", async () => {
    const e = await claimed();
    // Attestors 1 and 2 lied. Nobody voted against, so their stakes and the
    // unearned fee go to the buyer too.
    await expect(as(e, arb).rule(false, [true, true, false]))
      .to.changeEtherBalances(ethers, [buyer, seller, arb], [AMOUNT - FEE + BOND + FEE + 2n * STAKE, 0n, FEE]);
    expect(await e.owed(a1.address)).to.equal(0n);
    expect(await e.owed(a3.address)).to.equal(STAKE);
    await expectEmpty(e);
  });

  it("only the arbitrator rules, only once, and only against attestors who voted", async () => {
    const e = await presented();
    await as(e, a1).voteDocuments(1, false, "No");
    await as(e, a2).voteDocuments(1, false, "No");
    await expect(as(e, buyer).askArbitrator("Please", NONE)).to.be.revertedWith("Not your part");
    await as(e, seller).askArbitrator("They do match", NONE);
    await expect(as(e, stranger).rule(true, [false, false, false])).to.be.revertedWith("Not your part");
    await expect(as(e, arb).rule(true, [false, false, true])).to.be.revertedWith("That attestor did not vote");
    await as(e, arb).rule(true, [true, true, false]);
    await expect(as(e, arb).rule(true, [false, false, false])).to.be.revertedWith("Not possible at this step");
    await expectEmpty(e);
  });

  it("silent arbitrator: seller is paid if delivery was confirmed, bond goes back", async () => {
    const e = await claimed();
    await expect(as(e, seller).forceRuling()).to.be.revertedWith("Too early");
    await skip(6 * DAY);
    await expect(as(e, arb).rule(false, [false, false, false])).to.be.revertedWith("Too late");
    await expect(as(e, seller).forceRuling()).to.changeEtherBalances(ethers, [seller, buyer], [AMOUNT, BOND]);
    await expectEmpty(e);
  });

  it("silent arbitrator: buyer is refunded if delivery was never confirmed", async () => {
    const e = await presented();
    await skip(6 * DAY);
    await as(e, buyer).escalate();
    await skip(6 * DAY);
    await as(e, buyer).forceRuling();
    expect((await e.getInfo()).phase).to.equal(Phase.Refunded);
    await expectEmpty(e);
  });

  it("lets only the buyer and seller add an answer", async () => {
    const e = await claimed();
    await expect(as(e, seller).answer("We packed pepper", NONE)).to.emit(e, "Answered");
    await expect(as(e, stranger).answer("Hi", NONE)).to.be.revertedWith("Not your part");
  });

  it("limits each side to five answers", async () => {
    const e = await claimed();
    for (let i = 0; i < 5; i++) await as(e, seller).answer("Again", NONE);
    await expect(as(e, seller).answer("Again", NONE)).to.be.revertedWith("You have said enough");
    await as(e, buyer).answer("My turn", NONE);
  });

  it("a wallet that burns gas cannot block the payment of the others", async () => {
    const hog: any = await ethers.deployContract("BurnsGas");
    const args = [seller.address, arb.address, [a1.address, a2.address, a3.address], await terms()];
    const act = (to: any, c: any, fn: string, params: any[] = [], value = 0n) =>
      hog.act(to, c.interface.encodeFunctionData(fn, params), { value });
    await act(await registry.getAddress(), registry, "propose", args);
    const [address] = await registry.listFor(await hog.getAddress());
    const e: any = await ethers.getContractAt("TradeEscrow", address);
    await as(e, seller).accept();
    for (const a of [a1, a2, a3]) await as(e, a).stake({ value: STAKE });
    await act(address, e, "lock", [], AMOUNT + FEE);
    await as(e, seller).ship("TRK-99999999", await e.cardHash(SECRET));
    await as(e, seller).present(DOCS);
    for (const a of [a1, a2]) await as(e, a).voteDocuments(1, true, "");
    for (const a of [a1, a2]) await as(e, a).voteDelivered(RECORD);
    await act(address, e, "claim", [1, "Sand", NONE], BOND);
    await skip(6 * DAY);
    // The buyer is owed the bond, and its wallet burns whatever gas it is given.
    const tx = as(e, seller).forceRuling({ gasLimit: 600_000 });
    await expect(tx).to.changeEtherBalance(ethers, seller, AMOUNT);
    expect(await e.owed(await hog.getAddress())).to.equal(BOND);
  });

  it("remembers the blocks where something happened, each once", async () => {
    const e = await claimed();
    const blocks = [...(await e.history())];
    expect(new Set(blocks).size).to.equal(blocks.length);
    const wanted = await e.queryFilter("*", 0);
    expect([...new Set(wanted.map((x: any) => BigInt(x.blockNumber)))]).to.deep.equal(blocks);
  });

  it("a seller wallet that refuses money cannot freeze the deal", async () => {
    const odd: any = await ethers.deployContract("RefusesMoney");
    const e = await propose({}, { seller: await odd.getAddress() });
    const act = (fn: string, args: any[] = []) =>
      odd.act(e.getAddress(), e.interface.encodeFunctionData(fn, args));
    await act("accept");
    for (const a of [a1, a2, a3]) await as(e, a).stake({ value: STAKE });
    await as(e, buyer).lock({ value: AMOUNT + FEE });
    await act("ship", ["TRK-88888888", await e.cardHash(SECRET)]);
    await as(e, buyer).acceptGoods(SECRET);
    expect(await e.owed(await odd.getAddress())).to.equal(AMOUNT);
    await odd.setOpen(true);
    await expect(act("collect")).to.changeEtherBalance(ethers, odd, AMOUNT);
    await expectEmpty(e);
  });
});

// Plays many deals with random moves and random waiting. Whatever happens, the
// contract must always hold enough, every deal must be able to end, and
// nothing may stay behind.
describe("TradeEscrow random deals", () => {
  beforeEach(freshRegistry);

  let state = 20261225; // fixed, so a failure can be repeated
  const random = (n: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  };
  const people = [buyer, seller, a1, a2, a3, arb];
  const pick = (list: any[]) => list[random(list.length)];

  const moves: [any[], (e: any) => Promise<any>][] = [
    [[a1, a2, a3], async (e) => e.voteDocuments((await e.getInfo()).round, random(5) > 0, "Differs")],
    [[a1, a2, a3], async (e) => e.voteDelivered(random(4) ? RECORD : ethers.id("other"))],
    [[seller], (e) => e.present(DOCS)],
    [[seller], (e) => e.askArbitrator("They match", NONE)],
    [[buyer], (e) => e.claim(1 + random(3), "Sand", NONE, { value: BOND })],
    [[arb], (e) => random(3) ? Promise.reject(new Error("skip")) : e.rule(random(2) === 0, [random(3) === 0, random(3) === 0, random(3) === 0])],
    [[buyer], (e) => (random(8) ? Promise.reject(new Error("skip")) : e.acceptGoods(SECRET))],
    [people, (e) => e.escalate()],
    [people, (e) => e.forceRuling()],
    [people, (e) => e.release()],
    [people, (e) => e.refund()],
  ];

  it("keeps the money right in 60 of them", async () => {
    const endings = new Set<bigint>();
    for (let deal = 0; deal < 60; deal++) {
      const e = random(6) ? await shipped() : await locked();
      const address = await e.getAddress();
      let info = await e.getInfo();
      for (let step = 0; info.phase < Phase.Paid; step++) {
        expect(step, "a deal must be able to end").to.be.lessThan(400);
        const [who, move] = pick(moves);
        try {
          await move(as(e, pick(who)));
        } catch {
          if (random(4) === 0) await skip(random(6 * DAY));
        }
        info = await e.getInfo();
        const balance = await ethers.provider.getBalance(address);
        if (info.phase < Phase.Paid) {
          const least = AMOUNT + FEE + info.bond + 3n * STAKE;
          expect(balance).to.equal(least); // slashed stake stays inside until the end
        }
      }
      endings.add(info.how);
      await expectEmpty(e);
    }
    expect(endings.size, "the walk reached most endings").to.be.greaterThan(4);
  });
});
