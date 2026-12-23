# PaidUp

[![License](https://img.shields.io/badge/license-BSD--3--Clause--Clear-blue)](LICENSE)
[![Solidity](https://img.shields.io/badge/solidity-0.8.27-363636)](contracts/PaidUp.sol)
[![Network](https://img.shields.io/badge/network-BNB%20Smart%20Chain%20testnet-f0b90b)](https://testnet.bscscan.com)

PaidUp lets a Web3 project lock its workers' pay before the work starts. Anyone can check that the pay is fully funded,
and nobody can see what each person earns.

It is our entry for the Zama track of the
[BNB Privacy Hackathon](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon).

> [!WARNING]
> This is a test version. It has not been audited and only runs on test networks. Do not use it with real money.

## Contents

- [Overview](#overview)
- [How it works](#how-it-works)
- [Privacy](#privacy)
- [Contract](#contract)
- [Getting started](#getting-started)
- [Deployments](#deployments)
- [Repository structure](#repository-structure)
- [Security](#security)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Overview

Moderators, ambassadors and community managers often work first and hope to be paid later. One of us once waited six
to seven months to be paid.

Locking the money in a normal contract would fix the trust problem, but it would also publish everyone's salary. PaidUp
keeps the amounts encrypted with [Zama's FHEVM](https://docs.zama.org/protocol) and publishes a single answer: **Fully
funded** or **Not enough money**.

## How it works

```mermaid
flowchart LR
    A[Employer offers hidden pay] --> B[Workers accept]
    B --> C[Employer locks tokens]
    C --> D{Fully funded?}
    D -- No --> C
    D -- Yes --> E[Work and review]
    E --> F[Payday: workers collect]
    F --> G[Leftovers return to employer]
```

1. The employer creates a pay period with a payday, a collection time and a neutral person for disputes.
2. Each worker decrypts their own offer, checks the tasks and accepts or declines.
3. The employer locks confidential test dollars. The contract counts the amount that arrived, not the amount promised.
4. Anyone can call `checkFunding`. The contract compares the locked amount with the total pay while both stay encrypted.
5. Once the result is published as fully funded, the employer can no longer withdraw, change an offer or remove a worker.
6. Workers submit proof for each task, and the employer approves it or objects.
7. From payday, workers collect what they earned. When everyone is done, the employer closes the period.

### Review deadlines

| Event                         | Time to respond                  | If nobody responds                 |
| ----------------------------- | -------------------------------- | ---------------------------------- |
| Worker submits proof          | Employer: 3 days                 | The task is approved               |
| Employer objects              | Worker: 2 days to fix or dispute | The task is rejected               |
| Worker disputes the objection | Neutral person: 3 days           | The task's pay is split equally    |
| Payday passes                 | Worker: 1 week to 1 year         | The employer can take the pay back |

The employer picks the collection time, and workers see it before they accept. A dispute covers one task only, so pay for
the rest is not held back.

## Privacy

| Data                               | Employer | That worker | Neutral person | Public |
| ---------------------------------- | :------: | :---------: | :------------: | :----: |
| Funded or not                      |   Yes    |     Yes     |      Yes       |  Yes   |
| A worker's pay                     |   Yes    |     Yes     |       No       |   No   |
| Total locked                       |   Yes    |     No      |       No       |   No   |
| Wallet addresses                   |   Yes    |     Yes     |      Yes       |  Yes   |
| Task percentages and their results |   Yes    |     Yes     |      Yes       |  Yes   |

Workers cannot see each other's pay. The contract never decrypts the total pay for anyone. Agreements, proof and
objections stay off-chain, and only their hashes are stored.

## Contract

Everything is in [`PaidUp.sol`](contracts/PaidUp.sol). One contract is one pay period.

| Caller         | Functions                                                                            |
| -------------- | ------------------------------------------------------------------------------------ |
| Employer       | `offerPay`, `removeWorker`, `unlockFunds`, `approveTask`, `objectToTask`, `close`    |
| Worker         | `accept`, `decline`, `submitProof`, `disputeTask`, `collect`                         |
| Neutral person | `decideTask`                                                                         |
| Anyone         | `checkFunding`, `publishBadge`, `badge`, `tasksOf`, `earnedBasisPoints`, `collectBy` |

The employer locks pay by sending tokens to the contract with the token's `confidentialTransferAndCall`. Tokens follow
the ERC-7984 standard.

A pay period can have up to 50 workers, with up to 50 tasks each.

## Getting started

### Requirements

- [Node.js](https://nodejs.org) 22.23.4 or later
- npm 10 or later

### Install and test

```bash
npm install
npm run compile
npm test
```

The tests run on a local chain, so you do not need a wallet or test coins.

### Other commands

```bash
npm run test:coverage  # tests with a coverage report
npm run lint           # ESLint and Prettier
npm run build:ts       # TypeScript type check
npm run badge:local    # rehearse the funding badge check locally
```

### BNB testnet

Use a wallet that has never held real money. Hardhat asks for the key and stores it encrypted, outside this repository:

```bash
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npm run badge:testnet
```

## Deployments

| Contract                                         | Network     | Address                                                                                                                        |
| ------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [`PaidUpBadge`](contracts/PaidUpBadge.sol)       | BNB testnet | [`0xcfadb7363db4dced436536a2d1e84e90dafbef2c`](https://testnet.bscscan.com/address/0xcfadb7363db4dced436536a2d1e84e90dafbef2c) |
| cUSDCMock, the only token `PaidUp` accepts there | BNB testnet | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |

`PaidUpBadge` is our first prototype. It compares hidden numbers but holds no tokens. `PaidUp` has passed its tests
locally and is not on testnet yet.

## Repository structure

```text
contracts/
├── PaidUp.sol            The full contract
├── PaidUpBadge.sol       The badge prototype
├── FHECounter.sol        Example from the Zama template
└── mocks/TestDollar.sol  Confidential token for local tests
test/                     Tests for each contract
scripts/check-badges.ts   Badge check for local and testnet runs
PRD.md                    Product plan and rules
```

## Security

The contract has not been audited. It refuses to deploy on any main network.

Known limitations:

- Wrapping normal tokens into confidential ones is public. An employer should wrap more than needed, at a different time
  from locking. In a very small team, an exact amount could reveal a salary.
- The percentage of work approved is public, although the pay is not.
- The contract cannot tell who controls the neutral person's wallet, so workers should check before accepting.
- If the neutral person never replies, the equal split can favour whoever was wrong.

## Roadmap

- [x] Funding badge prototype on BNB testnet
- [x] Full contract: offers, locking, tasks, disputes and collection
- [ ] Full pay period on BNB testnet with cUSDCMock
- [ ] Website
- [ ] Demo video

After the hackathon, we would like to hide the approval percentages, support several months at once and get an audit.

## Contributing

1. Create a branch for one feature or fix.
2. Run `npm test`, `npm run build:ts` and `npm run lint`.
3. Open a pull request and ask a teammate to review it.

Never commit private keys, passwords or `.env` files.

## License

Released under the [BSD-3-Clause-Clear](LICENSE) license.

PaidUp started from the [Zama Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template) and uses
[OpenZeppelin Confidential Contracts](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts).
