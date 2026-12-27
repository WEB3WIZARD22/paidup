# PaidUp PRD

Dec 22, 2026

PaidUp lets a Web3 project lock its workers’ pay before work starts. Anyone can check that the pay is fully funded, but nobody can see what each person earns.

We plan to enter it in the [BNB Privacy Hackathon](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon), Zama track, which has a 10,000 cUSDT prize pool. PaidUp is a working name.

**Decision needed from the team:** approve the scope, the dispute rules and the roles below, so building can start.

## Problem

Moderators, community managers and ambassadors often work first and hope to be paid later. One of us waited 6 to 7 months for pay from a fintech project.

Workers cannot check beforehand whether a project has the money. Paying openly on a blockchain would prove it, but would also show everyone’s salary.

## Users

| User | What they need |
| --- | --- |
| Worker (moderator, ambassador, community manager) | Know the pay is locked before starting, and collect it as soon as the work is approved |
| Employer (Web3 project or founder) | Attract good people without publishing salaries or the budget |
| Public visitor | Check whether a project is fully funded |

## Goals

- One employer and three workers complete a full pay cycle on BNB Smart Chain testnet.
- The public badge gives the right answer in both cases: enough money and not enough money.
- A worker can read only their own pay.
- A first-time tester accepts an agreement and collects pay without our help.

## Not in this version

- Real money. We use free test tokens only.
- Recovering old debts or forcing a project to join.
- File uploads, chat, Discord or Telegram bots, and a mobile app.
- Tax, contracts of employment or legal advice.
- A general payroll or project management tool. Several other entries already do private payroll, so the public funded badge must stay our main feature.

## How it works

1. The employer sets the tasks and pay.
2. The worker checks their own pay and tasks, then accepts.
3. The employer locks the pay.
4. The public badge shows Fully funded.
5. The worker does the work and adds proof.
6. The employer approves each task, or objects with a reason. No reply in 3 days counts as approval.
7. If there is an objection, the worker has 2 days to fix the task or reply.
8. If they still disagree, nobody has to judge. The pay for that task is split in half right away.
9. The worker collects their hidden pay for a task as soon as it is approved, without waiting for payday. So a one-time job can be paid on the same day.
10. Payday is the last day to send proof. After every task is settled and collected, the employer closes the pay period and gets back what is left.

**Workers always see their own pay and tasks before they accept.** They can decline or ask for a change. They never see what other workers earn.

If the worker’s fix satisfies the employer, the task counts as approved and nothing is split.

### Example

A project hires Ada for $200, Tunde for $300 and Sam for $500.

1. Each worker sees their own pay and task list, then accepts.
2. The project locks $1,000. PaidUp compares it with the hidden total.
3. The public page shows **Fully funded**. It does not show the salaries.
4. If the project locked only $700, the page would show **Not enough money**. It would not show how much is missing.

## Work agreement

Every task has a number, a standard, a type of proof and a share of the pay. The shares must add up to 100%. Both sides accept the agreement before work starts, and neither can change it alone.

| Task | Counts as done when | Proof | Share of pay |
| --- | --- | --- | --- |
| Host 5 AMAs | Each lasts at least 30 minutes | Recording link | 40% |
| Write 5 X posts | Each covers the agreed topic and is published on time | Post link | 40% |
| Send 4 weekly reports | Sent every Friday | Report link | 20% |

If Ada hosts 4 of the 5 AMAs and finishes everything else, she earns 92%. On $200, she collects $184 and $16 goes back to the employer.

## Review and dispute rules

1. The worker adds proof during the month, and the employer reviews it every week.
2. The employer has 3 days after proof is submitted to approve or object. No reply counts as approval.
3. An objection must name the task and the standard it missed.
4. The worker has 2 days to fix the task or reply. They can send new proof at most 2 times for each task, so nobody can keep the pay period open forever.
5. If they still disagree, the worker presses “I disagree”. The worker then earns half of that task’s pay right away, and the other half returns to the employer. This is final. No person decides, not even PaidUp.
6. Undisputed pay is not held back. Pay for rejected work returns to the employer.

## Privacy

PaidUp uses fully homomorphic encryption (FHE). It works like a locked box that can do maths without being opened: the app adds and compares hidden numbers, then reveals only the answer.

| Information | Employer | That worker | Public |
| --- | --- | --- | --- |
| Funded or not | Yes | Yes | Yes |
| One worker’s pay | Yes | Yes | No |
| Other workers’ pay | Yes | No | No |
| Total locked | Yes | No | No |
| Task list and proof | Yes | Yes | No |
| Wallet addresses and transaction times | Yes | Yes | Yes |
| Percentage of work approved | Yes | Yes | Yes, in this version |
| How the employer treated earlier tasks | Yes | Yes | Yes |

### Known limits we will state openly

- **Wallets are visible.** People can see that a wallet collected pay, but not how much.
- **Converting tokens shows the amount.** This happens when normal tokens become private, and again when they are converted back. Employers should convert extra money, separately from locking pay.
- **The approved percentage is visible on the blockchain.** It does not reveal the pay. Hiding it is a later improvement.
- **Very small teams leak more.** If a project has one worker and converts exactly that person’s pay, the visible conversion reveals the salary.
- **Lost words cannot be recovered.** We keep no copy of agreements, proof or reasons. If both sides lose the private link and their browser data, the words are gone. The pay is still safe.

The words of agreements, proof and reasons are only in private links and in the browsers that opened them. Only a digital fingerprint goes on the blockchain, so both sides can tell if the words were changed.

## Screens and requirements

The first version needs four screens.

| Screen | What the user can do | It works when |
| --- | --- | --- |
| Public project page | See the badge, the pay period, when it was last checked and the employer’s history | It opens without a wallet and shows no amounts |
| Employer dashboard | Add workers, pay and tasks; lock pay | Locking too little shows Not enough money |
| Worker page | See the employer’s history, reveal own pay, accept the agreement, add proof, disagree, collect | A second worker’s wallet cannot reveal the first worker’s pay |
| Review page | Approve a task, or object with a reason | An objection without a reason is refused |

### Rules the app must enforce

- The badge shows Fully funded only after every listed worker has accepted their pay.
- Any change to the pay list or locked money clears the badge until it is checked again.
- The pay must be fully funded at least 3 days before payday, so workers have time to do the work.
- The employer cannot withdraw locked pay while the period is open.
- Workers can collect as soon as a task is approved, and no part of the pay can be collected twice.
- Leftover money returns to the employer only after every task is settled.
- Every screen says that this is a test version using test tokens.

### Later, if time allows

- Hidden approval percentages
- Private file uploads for proof
- Telegram alerts when the badge changes
- Several months locked in advance
- History for workers, and a way to recognise an employer who returns with a new wallet

## Technical design

PaidUp is one set of smart contracts and one website. There is no server and no database.

| Part | Proposed choice | Job |
| --- | --- | --- |
| Blockchain | BNB Smart Chain testnet | Required by the Zama track |
| Smart contract | Solidity with Zama’s FHE library | Holds pay, checks funding, applies rules |
| Developer tools | [Zama Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template) | Runs on both Windows and Mac |
| Test money | cUSDCMock, listed on the [hackathon page](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) | Private test dollars |
| Website | React with the [Zama SDK](https://docs.zama.org/protocol/sdk) | Encrypts pay and lets workers reveal their own |
| Private links | The part of a link after the #, which browsers never send to a server | Carry the task text, proof links and reasons between the employer and the worker |

### Main contract actions

| Action | Who | Result |
| --- | --- | --- |
| Create period | Employer | Sets payday and the time to collect |
| Set pay | Employer | Stores each worker’s encrypted pay |
| Accept | Worker | Confirms the pay and the agreement’s fingerprint |
| Lock funds | Employer | Moves private test tokens into the contract |
| Check funding | Anyone | Compares locked money with total pay and publishes yes or no |
| Submit proof | Worker | Records the proof’s fingerprint and starts the 3-day timer |
| Approve or object | Employer | Settles a task or starts the 2-day reply time |
| Disagree | Worker | Splits the pay of one task in half right away |
| Collect | Worker | Sends the hidden pay multiplied by the approved percentage, minus what was already collected |
| Close | Employer | Returns leftover money |

### Rules for the developer

- Zama supports [adding, comparing and multiplying hidden numbers](https://docs.zama.org/protocol/llms-full.txt). It can divide only by a visible number, so we multiply by the percentage and divide by 100.
- A private transfer with too little money may move zero instead of failing. The contract must count the amount that actually arrived, never the amount requested.
- The contract makes only the yes or no answer public. It must never make a pay amount or total public.
- Blockchain timers do not run by themselves. The worker presses Collect, and the contract then checks whether the employer’s 3 days to review have passed.
- No private keys, passwords or real names go into the public code.

## Hackathon fit

Entries close on 15 January 2027 at 23:59 UTC, which is 12:59 am on 16 January in Nigeria. Our own target is Jan 13, 2027.

| What Zama judges | How PaidUp answers it |
| --- | --- |
| Use case | Workers can check that their pay exists before they start |
| Confidentiality design | One public yes or no, with every salary hidden and limits stated |
| Working from start to finish | A full pay cycle on testnet, including one dispute |
| User experience | Plain words, five screens and no crypto jargon |
| Mainnet readiness | Tests, clear rules and a list of what must change before real money |

### What we must submit

- [ ] Public code with clear documentation
- [ ] Working contract on BNB Smart Chain testnet
- [ ] Live website
- [ ] Three-minute video
- [ ] X thread or article introducing PaidUp

Source: [BNB Privacy Hackathon page](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon), checked 22 December 2026.

## Team roles

| Person | Main job |
| --- | --- |
| Builder | Build the contract and website |
| Reviewer | Review every code change and check the privacy rules |
| Third teammate | Test every screen, record problems, write the user guide and prepare the video |

## Schedule

**Go or stop on 26 December:** a test contract must compare hidden pay with hidden locked money and publish the right yes or no. If it cannot, we simplify the idea or choose another one.

### 23 to 26 December: prove the idea

- [ ] 23 Dec: all three approve this PRD and register on HackQuest
- [ ] 24 Dec: install the tools and run Zama’s example
- [ ] 25 Dec: write the small badge contract
- [ ] 26 Dec: put it on testnet and test both badge answers

### 27 December to 2 January: build the contract

- [ ] 27 to 28 Dec: pay list, acceptance and locking
- [ ] 29 to 30 Dec: proof, approval and the 3-day rule
- [ ] 31 Dec to 1 Jan: disputes, collecting pay and returning leftovers
- [ ] 2 Jan: the reviewer checks the full contract

### 3 to 8 January: build the website

- [ ] 3 to 4 Jan: public page and employer dashboard
- [ ] 5 to 6 Jan: worker page and review page
- [ ] 7 Jan: disagree button and employer’s history
- [ ] 8 Jan: put the website online

### 9 to 13 January: test and submit

- [ ] 9 to 10 Jan: five people outside the team try it
- [ ] 11 Jan: fix the biggest problems and stop adding features
- [ ] 12 Jan: record the video, finish the README and publish the X thread
- [ ] 13 Jan: submit, then open every link to check it works

## Risks

| Risk | What we do |
| --- | --- |
| Judges see another payroll app | Lead the demo with the public badge, not with sending salaries |
| An employer lists fake or very low pay | Count the badge only after each worker accepts their own pay |
| An employer rejects good work to save money | They get back only half, and everyone can see their disputes |
| A worker sends bad proof and disagrees to get half | The first version cannot stop this. Workers’ history comes later |
| An employer with a bad history uses a new wallet | The page says “No history yet”. A better answer comes later |
| The code is too hard for a new developer | Use the 26 December test, and cut the employer’s history first if we fall behind |
| The Virtax hackathon takes our time until 2 January | Agree now who works on which project |
| Someone uses real money | Test tokens only, with a clear warning on every screen |

## Open questions

- [ ] How long does a worker have to collect pay? Proposal: 30 days after payday.
- [ ] Can prizes be paid to a team in Nigeria? The hackathon page does not state country or team-size rules.
- [ ] Can we enter more than one track? The page does not say.
- [ ] Is the name PaidUp free to use? We have not checked it.
- [ ] Has a similar funded badge been entered since our 22 December search? Check again before submitting.
