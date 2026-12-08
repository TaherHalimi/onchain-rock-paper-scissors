# onchain-rock-paper-scissors

Rock paper scissors on a public blockchain, where nobody can peek. No stakes: wins are only counted.

> Educational and **unaudited**. Use on testnets only.

## The problem and the fix

Everything on-chain is public, so whoever moves second could just read the first move. The fix is commit-reveal:

1. The host calls `create` with a hash of their move plus a secret salt.
2. The guest calls `join` with an open move. The host can no longer change theirs.
3. The host calls `reveal` with the move and salt. The contract checks the hash and scores it.

A host who sees they lost could simply not reveal, so after 24 hours anyone can call `claimTimeout` and the guest wins.

## Making a commitment (ethers v6)

```js
const salt = ethers.hexlify(ethers.randomBytes(32)); // save this, or you cannot reveal
const commitment = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
  ["uint256", "address", "address", "uint8", "bytes32"],
  [chainId, contractAddress, hostAddress, move, salt] // 1 rock, 2 paper, 3 scissors
));
```

Use a fresh random salt every game. With three possible moves, a guessable or reused salt gives yours away.

## Limits

- Win counts can be farmed with two wallets, so don't attach rewards to them.
- Anyone can join an open game; there are no private invites.

## Run

```bash
npm install
npx hardhat test
```

## Stack

Solidity 0.8.24, Hardhat 2. The contract has no dependencies.

## License

MIT
