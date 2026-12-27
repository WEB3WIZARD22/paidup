# PaidUp

[![License](https://img.shields.io/badge/license-BSD--3--Clause--Clear-blue)](LICENSE)
[![Solidity](https://img.shields.io/badge/solidity-0.8.27-363636)](contracts/PaidUp.sol)
[![Network](https://img.shields.io/badge/network-BNB%20Smart%20Chain%20testnet-f0b90b)](https://testnet.bscscan.com)

PaidUp lets a Web3 project lock its workers' pay before the work starts. Anyone can check that the pay is fully funded,
but only the employer and the worker can see what that worker earns.

Try it at [paidup.emmanuelayanleye.com](https://paidup.emmanuelayanleye.com) with free test tokens, or look at a
[finished pay period](https://paidup.emmanuelayanleye.com/pay/0xb7743F451E525d2ad3B0C45baCd2CBd07d60D36F).

It is our entry for the Zama track of the
[BNB Privacy Hackathon](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon).

> [!WARNING]
> This is a test version. It has not been audited and only runs on test networks. Do not use it with real money.

## Contents

- [Overview](#overview)
- [How it works](#how-it-works)
- [Privacy](#privacy)
- [Contracts](#contracts)
- [Website](#website)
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
    E --> F[Workers collect approved pay]
    F --> G[Leftovers return to employer]
```

1. The employer creates a pay period with a payday and a time to collect. Each task needs its first proof by payday.
2. Each worker decrypts their own offer, checks the tasks and accepts or declines.
3. The employer locks confidential test dollars. The contract counts the amount that arrived, not the amount promised.
4. Once every worker has accepted, anyone can call `checkFunding`. The contract compares the locked amount with the
   total pay while both stay encrypted.
5. Once the result is published as fully funded, the employer can no longer withdraw, change an offer or remove a worker.
   This must happen at least 3 days before payday, so there is time to work.
6. Workers submit proof for each task, and the employer approves it or objects. If they cannot agree, the pay for that
   task is split in half.
7. Workers collect the pay for a task as soon as it is settled, so a small job can be paid the same day. When every task
   is settled and collected, the employer closes the period and gets the leftovers back.

### Review deadlines

| Event                | Time to respond                     | If nobody responds                 |
| -------------------- | ----------------------------------- | ---------------------------------- |
| Worker submits proof | Employer: 3 days                    | The task is approved               |
| Employer objects     | Worker: 2 days to fix or disagree   | The task is not paid               |
| Payday passes        | Worker: 1 week to 1 year to collect | The employer can take the pay back |

A task with no proof by payday is not paid. After an objection, the worker can still send a fix after payday, within
the 2 days.

A worker can send new proof for a task at most twice. If they disagree with an objection, the contract splits that
task's pay in half right away. This is final, and no person decides it.

The employer picks the collection time, and workers see it before they accept. A dispute covers one task only, so pay for
the rest is not affected.

## Privacy

| Data                               | Employer | That worker | Public |
| ---------------------------------- | :------: | :---------: | :----: |
| Funded or not                      |   Yes    |     Yes     |  Yes   |
| A worker's pay                     |   Yes    |     Yes     |   No   |
| Total locked                       |   Yes    |     No      |   No   |
| Wallet addresses                   |   Yes    |     Yes     |  Yes   |
| Task percentages and their results |   Yes    |     Yes     |  Yes   |

Workers cannot see each other's pay. The contract never decrypts the total pay for anyone. Agreements, proof and
reasons stay off-chain, and only their hashes are stored. The website passes the words on in private links and keeps them
in the browser.

## Contracts

[`PaidUpFactory.sol`](contracts/PaidUpFactory.sol) creates every pay period and remembers which ones are real. The
website only trusts pay periods from this factory, so nobody can show a made-up badge.

[`PaidUp.sol`](contracts/PaidUp.sol) is one pay period.

| Caller   | Functions                                                                            |
| -------- | ------------------------------------------------------------------------------------ |
| Employer | `offerPay`, `removeWorker`, `unlockFunds`, `approveTask`, `objectToTask`, `close`    |
| Worker   | `accept`, `decline`, `submitProof`, `disputeTask`, `collect`                         |
| Anyone   | `checkFunding`, `publishBadge`, `badge`, `tasksOf`, `earnedBasisPoints`, `collectBy` |

The employer locks pay by sending tokens to the contract with the token's `confidentialTransferAndCall`. Tokens follow
the ERC-7984 standard.

A pay period can have up to 50 workers, with up to 50 tasks each.

## Website

| Page                  | For       | What it does                                                    |
| --------------------- | --------- | --------------------------------------------------------------- |
| `/`                   | Everyone  | Explains PaidUp and opens any link or contract address          |
| `/pay/<address>`      | Everyone  | Shows the badge, the progress and the employer's history        |
| `/employer`           | Employers | Creates pay periods and lists them                              |
| `/employer/<address>` | Employers | Adds workers, locks pay, reviews work and closes the pay period |
| `/work/<address>`     | Workers   | Opens their own pay, accepts, sends proof and collects          |

Pay is encrypted in the browser before it is sent. We run no server or database. Employers and workers need a browser
wallet such as MetaMask on BNB testnet, with a little free test BNB for the fees. The public page needs no wallet.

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

### Run the website

```bash
cd web
npm install
npm test
npm run dev
```

### Other commands

```bash
npm run test:coverage  # tests with a coverage report
npm run lint           # ESLint and Prettier
npm run build:ts       # TypeScript type check
npm run full:local     # play a whole pay period with three workers locally
npm run export:web     # update the website after a contract change
```

### BNB testnet

Use a wallet that has never held real money. Hardhat asks for the key and stores it encrypted, outside this repository:

```bash
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npm run factory:testnet  # deploy the factory and save its address for the website
npm run full:testnet     # play a whole pay period with free test dollars
```

The testnet run pauses until payday, a little over 3 days later. Run the same command again to finish it.

## Deployments

| Contract                                         | Network     | Address                                                                                                                        |
| ------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [`PaidUpFactory`](contracts/PaidUpFactory.sol)   | BNB testnet | [`0x46b1d5f760fb9c01d299994ee61ed12eb1da27e1`](https://testnet.bscscan.com/address/0x46b1d5f760fb9c01d299994ee61ed12eb1da27e1) |
| [`PaidUpBadge`](contracts/PaidUpBadge.sol)       | BNB testnet | [`0xcfadb7363db4dced436536a2d1e84e90dafbef2c`](https://testnet.bscscan.com/address/0xcfadb7363db4dced436536a2d1e84e90dafbef2c) |
| cUSDCMock, the only token `PaidUp` accepts there | BNB testnet | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |

`PaidUpBadge` is our first prototype. It compares hidden numbers but holds no tokens.

## Repository structure

```text
contracts/
├── PaidUp.sol            One pay period
├── PaidUpFactory.sol     Creates pay periods and knows which are real
├── PaidUpBadge.sol       The badge prototype
├── FHECounter.sol        Example from the Zama template
└── mocks/                Contracts for local tests
test/                     Tests for each contract
scripts/                  Factory deployment and full runs
web/                      The website and its tests
PRD.md                    Product plan and rules
```

## Security

The contract has not been audited. It refuses to deploy on any main network.

Known limitations:

- Wrapping normal tokens into confidential ones is public, so an exact amount could hint at the pay. The website always
  wraps the same amount for everyone.
- Turning confidential tokens back into normal ones is public too. If a worker does this with their pay, everyone can see
  the amount.
- The percentage of work approved is public, although the pay is not.
- The contract does not know who did good work. A worker can send bad proof and disagree to get half, and an employer can
  object to good work to pay only half. The website shows an employer's earlier disputes to every worker.
- An employer can start again with a new wallet and an empty history.
- An employer can invent a team from their own wallets. **Fully funded** proves that the money is locked, not that the
  workers are real people.
- The words of agreements, proof and reasons are only in the private links and in the browsers that opened them. If both
  are lost, only the hashes remain.

## Roadmap

- [x] Funding badge prototype on BNB testnet
- [x] Full contract: offers, locking, tasks, disputes and collection
- [x] Full pay period on BNB testnet with cUSDCMock
- [x] Website for employers, workers and the public
- [x] Full pay period on BNB testnet with the final rules
- [x] Website online
- [ ] Demo video

After the hackathon, we would like to hide the approval percentages, show workers' history, support several months at once
and get an audit.

## Contributing

1. Create a branch for one feature or fix.
2. Run `npm test`, `npm run build:ts` and `npm run lint`. For the website, also run `npm test` and `npm run build` in
   `web`.
3. Open a pull request and ask a teammate to review it.

Never commit private keys, passwords or `.env` files.

## License

Released under the [BSD-3-Clause-Clear](LICENSE) license, except the files in [`contracts/`](contracts), which are under
the MIT license.

PaidUp started from the [Zama Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template) and uses
[OpenZeppelin Confidential Contracts](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts).
