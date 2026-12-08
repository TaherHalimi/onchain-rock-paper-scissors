const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const [NONE, ROCK, PAPER, SCISSORS] = [0, 1, 2, 3];

async function setup() {
  const [host, guest, other] = await ethers.getSigners();
  const r = await ethers.deployContract("RockPaperScissors");
  const { chainId } = await ethers.provider.getNetwork();
  const addr = await r.getAddress();
  const commit = (move, salt) =>
    ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(
        ["uint256", "address", "address", "uint8", "bytes32"],
        [chainId, addr, host.address, move, salt]
      )
    );
  const start = async (move) => {
    const salt = ethers.hexlify(ethers.randomBytes(32));
    await r.create(commit(move, salt));
    return { id: await r.gameCount(), salt };
  };
  return { r, host, guest, other, commit, start };
}

describe("RockPaperScissors", () => {
  it("scores all nine combinations", async () => {
    const { r, host, guest, start } = await setup();
    const beats = { [ROCK]: SCISSORS, [PAPER]: ROCK, [SCISSORS]: PAPER };
    for (const h of [ROCK, PAPER, SCISSORS])
      for (const g of [ROCK, PAPER, SCISSORS]) {
        const { id, salt } = await start(h);
        await r.connect(guest).join(id, g);
        const winner = h === g ? ethers.ZeroAddress : beats[h] === g ? host.address : guest.address;
        await expect(r.reveal(id, h, salt)).to.emit(r, "Finished").withArgs(id, winner);
      }
    expect(await r.wins(host.address)).to.equal(3n);
    expect(await r.wins(guest.address)).to.equal(3n);
  });

  it("the documented off-chain commitment matches the contract", async () => {
    const { r, host, commit } = await setup();
    expect(await r.commitmentFor(host.address, PAPER, ethers.id("s"))).to.equal(commit(PAPER, ethers.id("s")));
  });

  it("the host cannot switch moves, and nobody else can reveal", async () => {
    const { r, guest, start } = await setup();
    const { id, salt } = await start(ROCK);
    await r.connect(guest).join(id, PAPER);
    await expect(r.reveal(id, SCISSORS, salt)).to.be.revertedWithCustomError(r, "BadReveal");
    await expect(r.connect(guest).reveal(id, ROCK, salt)).to.be.revertedWithCustomError(r, "NotHost");
  });

  it("silence loses, only after the deadline", async () => {
    const { r, guest, start } = await setup();
    const { id, salt } = await start(ROCK);
    await r.connect(guest).join(id, PAPER);
    const { deadline } = await r.games(id);
    await expect(r.claimTimeout(id)).to.be.revertedWithCustomError(r, "TooEarly");
    await time.increaseTo(deadline + 1n);
    await expect(r.reveal(id, ROCK, salt)).to.be.revertedWithCustomError(r, "TooLate");
    await r.claimTimeout(id);
    expect(await r.wins(guest.address)).to.equal(1n);
  });

  it("a reveal exactly at the deadline still counts", async () => {
    const { r, host, guest, start } = await setup();
    const { id, salt } = await start(ROCK);
    await r.connect(guest).join(id, SCISSORS);
    await time.setNextBlockTimestamp((await r.games(id)).deadline);
    await r.reveal(id, ROCK, salt);
    expect(await r.wins(host.address)).to.equal(1n);
  });

  it("rejects self-play, empty moves, second guests and replays", async () => {
    const { r, guest, other, start } = await setup();
    const { id, salt } = await start(ROCK);
    await expect(r.join(id, ROCK)).to.be.revertedWithCustomError(r, "SelfPlay");
    await expect(r.connect(guest).join(id, NONE)).to.be.revertedWithCustomError(r, "BadMove");
    await r.connect(guest).join(id, SCISSORS);
    await expect(r.connect(other).join(id, PAPER)).to.be.revertedWithCustomError(r, "WrongState");
    await r.reveal(id, ROCK, salt);
    await expect(r.reveal(id, ROCK, salt)).to.be.revertedWithCustomError(r, "WrongState");
    await expect(r.claimTimeout(id)).to.be.revertedWithCustomError(r, "WrongState");
  });

  it("only the host can cancel, and only before someone joins", async () => {
    const { r, guest, start } = await setup();
    const a = await start(ROCK);
    await expect(r.connect(guest).cancel(a.id)).to.be.revertedWithCustomError(r, "NotHost");
    await r.cancel(a.id);
    await expect(r.connect(guest).join(a.id, ROCK)).to.be.revertedWithCustomError(r, "WrongState");
    const b = await start(ROCK);
    await r.connect(guest).join(b.id, ROCK);
    await expect(r.cancel(b.id)).to.be.revertedWithCustomError(r, "WrongState");
  });
});
