# PaidUp

**Proof that the pay is there, without showing anyone's salary.**

Many Web3 workers, such as moderators and ambassadors, do the work first and hope to be paid later. With PaidUp, a
project locks its workers' pay before the work starts. Anyone can check that the pay is **Fully funded**, but nobody can
see what each person earns.

Built for the [BNB Privacy Hackathon](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon), Zama track.

> **Test version.** PaidUp uses test tokens on test networks only. The code has not been audited. Do not use real money.

## How it works

1. The employer creates a pay period: the payday, the time workers have to collect, and a neutral person for disputes.
2. The employer offers each worker hidden pay for a list of tasks.
3. Each worker opens their own pay, checks the tasks, and accepts or declines.
4. The employer locks private test dollars in the contract.
5. Anyone can ask for a check. The contract compares two hidden numbers, the locked money and the total pay, and only the
   answer is made public: **Fully funded** or **Not enough money**.
6. Once the pay is fully funded, the employer cannot take the money back, change an offer or remove a worker.
7. Workers send proof of each task, and the employer approves it or objects.
8. From payday, workers collect their hidden pay. The leftovers go back to the employer.

### When people disagree or go quiet

| What happens                             | Result                                                         |
| ---------------------------------------- | -------------------------------------------------------------- |
| The employer does not reply for 3 days   | The task counts as approved                                    |
| The employer objects                     | The worker has 2 days to fix the task or dispute the objection |
| The worker does nothing for those 2 days | The task is rejected                                           |
| The worker disputes                      | The neutral person has 3 days to approve or reject that task   |
| The neutral person does not reply        | The pay for that task is split equally                         |
| A worker does not collect in time        | The employer can close the period and take that money back     |

A dispute never holds back the pay for a worker's other tasks.

## What stays hidden, and who can open it

PaidUp uses [Zama's fully homomorphic encryption](https://docs.zama.org/protocol). It works like a locked box that can do
maths without being opened.

| Information                               | Employer | That worker | Neutral person | Public |
| ----------------------------------------- | -------- | ----------- | -------------- | ------ |
| Fully funded or not                       | Yes      | Yes         | Yes            | Yes    |
| One worker's pay                          | Yes      | Yes         | No             | No     |
| Other workers' pay                        | Yes      | No          | No             | No     |
| Total locked                              | Yes      | No          | No             | No     |
| Wallet addresses, task shares and results | Yes      | Yes         | Yes            | Yes    |

The contract never opens the total pay to anyone. Agreements, proof and reasons stay off the blockchain. Only a
fingerprint of each one is stored, so a later change can be noticed.

### Known limits

- **Turning normal dollars into private ones shows the amount.** Employers should convert extra, at a different time from
  locking the pay. In a very small team, an exact conversion could reveal a salary.
- **The percentage of work approved is public**, although the pay is not.
- **The contract cannot tell who owns the neutral person's wallet.** Workers should check who it is before accepting.
- **An equal split can reward bad work** if the neutral person never replies.

## Where the project stands

| Part                                                             | Status                |
| ---------------------------------------------------------------- | --------------------- |
| First badge contract, using typed numbers instead of real tokens | Tested on BNB testnet |
| Full contract, from hidden offers to collecting and closing      | Tested locally        |
| Full contract with the real cUSDCMock on BNB testnet             | Next                  |
| Website                                                          | Not started           |

The first badge contract is
[on BNB testnet](https://testnet.bscscan.com/address/0xcfadb7363db4dced436536a2d1e84e90dafbef2c).

## Run the tests

You need [Node.js](https://nodejs.org) 22.23.4 or later. You do not need a wallet or any test coins.

```bash
npm install
npm run compile
npm test
```

| Command                 | What it does                                                   |
| ----------------------- | -------------------------------------------------------------- |
| `npm test`              | Runs all the tests on a pretend blockchain                     |
| `npm run test:coverage` | Runs the tests and shows which lines they reach                |
| `npm run lint`          | Checks the code style                                          |
| `npm run build:ts`      | Checks the TypeScript types                                    |
| `npm run badge:local`   | Rehearses the first badge check on your computer               |
| `npm run badge:testnet` | Runs it on BNB testnet, which needs a test wallet and test BNB |

For BNB testnet, use a wallet that has never held real money. Hardhat asks for its key and keeps it encrypted, outside
this project:

```bash
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
```

Never put a private key in the code, a `.env` file or a commit.

## Where to look

| File                                                               | What it is                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------ |
| [`contracts/PaidUp.sol`](contracts/PaidUp.sol)                     | The full contract                                      |
| [`test/PaidUp.ts`](test/PaidUp.ts)                                 | Its tests, including privacy checks and every deadline |
| [`contracts/PaidUpBadge.sol`](contracts/PaidUpBadge.sol)           | The first badge contract, kept as the early prototype  |
| [`contracts/mocks/TestDollar.sol`](contracts/mocks/TestDollar.sol) | A pretend private dollar, for local tests only         |
| [`PRD.md`](PRD.md)                                                 | The product plan and rules                             |

On BNB testnet, the full contract accepts only the hackathon's private test dollar, cUSDCMock
(`0xbD875FBC6048461f703691793049Da082CeF9e78`). It refuses to start on any main network.

## Before real money

PaidUp would need at least an independent security audit, a way to check who the neutral person is, and hidden approval
percentages.

## Credits

- Built on [Zama's Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template). The project setup, the
  `FHECounter` example, and the `tasks` and `ignition` folders come from it. The files listed under "Where to look" were
  made for PaidUp.
- Private tokens use the ERC-7984 standard from
  [OpenZeppelin Confidential Contracts](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts).

## License

[BSD-3-Clause-Clear](LICENSE), the same as the template.
