import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { type Address, type Hex, getAddress, keccak256, toHex, zeroAddress, zeroHash } from 'viem';

// Test dollars have 6 decimals, so $1 is 1_000_000.
const usd = (dollars: number) => BigInt(dollars) * 1_000_000n;

const NOT_CHECKED = 0;
const NOT_ENOUGH_MONEY = 1;
const FULLY_FUNDED = 2;

const NONE = 0;
const OFFERED = 1;
const ACCEPTED = 2;
const DECLINED = 3;

// The hackathon's private test dollar on BNB testnet.
const BNB_TESTNET_CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78';

const AGREEMENT = keccak256(toHex('Host 5 AMAs, write 5 X posts, send 4 weekly reports + random secret'));
const SHARES = [40, 40, 20];
const OTHER_AGREEMENT = keccak256(toHex('Host 50 AMAs + another random secret'));

// Task statuses.
const OPEN = 0;
const SUBMITTED = 1;
const OBJECTED = 2;
const APPROVED = 3;
const REJECTED = 4;
const DISPUTED = 5;
const SPLIT = 6;

const DAY = 24 * 60 * 60;
const PROOF = keccak256(toHex('https://example.com/recording + random secret'));
const FIXED_PROOF = keccak256(toHex('https://example.com/longer-recording + random secret'));
const REASON = keccak256(toHex('Task 1: lasted 20 minutes, not 30 + random secret'));

const REPLY = keccak256(toHex('The recording was cut short, but the AMA lasted 31 minutes + random secret'));

const NOT_YOURS_TO_READ = { name: 'AclUserDecryptionError' };
const NOT_PUBLIC = { name: 'AclPublicDecryptionError' };

void describe('PaidUp', async function () {
  const { fhevm, networkHelpers, viem } = await network.create();
  const { time } = networkHelpers;
  const [employer, ada, tunde, sam, outsider, neutral] = await viem.getWalletClients();
  type Wallet = typeof employer;

  // Every test gets a new contract and a new pretend dollar. The employer starts with $10,000. Payday is in 30 days.
  async function deploy(startingUnits = usd(10_000)) {
    const token = await viem.deployContract('TestDollar');
    await token.write.mint([employer.account.address, startingUnits]);
    const payday = BigInt((await time.latest()) + 30 * DAY);
    return viem.deployContract('PaidUp', [token.address, payday, neutral.account.address]);
  }
  type PaidUp = Awaited<ReturnType<typeof deploy>>;
  const tokenOf = async (paidUp: PaidUp) => viem.getContractAt('TestDollar', await paidUp.read.token());
  type Token = Awaited<ReturnType<typeof tokenOf>>;

  const encrypt = (paidUp: PaidUp, value: bigint, user: Address = employer.account.address) =>
    fhevm.helpers.encryptUint64({ value, contractAddress: paidUp.address, userAddress: user });

  async function offerUnits(
    paidUp: PaidUp,
    worker: Wallet,
    units: bigint,
    agreement: Hex = AGREEMENT,
    shares = SHARES,
  ) {
    const { externalEuint64, inputProof } = await encrypt(paidUp, units);
    await paidUp.write.offerPay([worker.account.address, agreement, shares, externalEuint64, inputProof]);
  }
  const offer = (paidUp: PaidUp, worker: Wallet, dollars: number, agreement: Hex = AGREEMENT) =>
    offerUnits(paidUp, worker, usd(dollars), agreement);

  const offerOf = (paidUp: PaidUp, worker: Wallet) => paidUp.read.offerOf([worker.account.address]);

  const tasksOf = (paidUp: PaidUp, worker: Wallet) => paidUp.read.tasksOf([worker.account.address]);

  // Accepts exactly what the worker can see right now.
  async function accept(paidUp: PaidUp, worker: Wallet) {
    const { pay, agreement } = await offerOf(paidUp, worker);
    const shares = (await tasksOf(paidUp, worker)).map((task) => task.share);
    await paidUp.write.accept([pay, agreement, shares], { account: worker.account });
  }

  // Sends tokens to the contract, which locks them.
  async function sendAndLock(token: Token, paidUp: PaidUp, units: bigint, sender: Wallet = employer) {
    const { externalEuint64, inputProof } = await fhevm.helpers.encryptUint64({
      value: units,
      contractAddress: token.address,
      userAddress: sender.account.address,
    });
    const args = [paidUp.address, externalEuint64, inputProof, '0x'] as const;
    await token.write.confidentialTransferAndCall(args, { account: sender.account });
  }
  const lockUnits = async (paidUp: PaidUp, units: bigint) => sendAndLock(await tokenOf(paidUp), paidUp, units);
  const lock = (paidUp: PaidUp, dollars: number) => lockUnits(paidUp, usd(dollars));

  // Peeks at a hidden token balance, which is only possible on the pretend blockchain.
  async function balance(paidUp: PaidUp, owner: Address) {
    const token = await tokenOf(paidUp);
    return fhevm.cleartextDb.readUint64({ euint64: await token.read.confidentialBalanceOf([owner]) });
  }

  const read = (paidUp: PaidUp, euint64: Hex, user: Wallet) =>
    fhevm.helpers.decryptUint64({ euint64, contractAddress: paidUp.address, userAddress: user.account.address });

  // Ada $200, Tunde $300 and Sam $500: the example in the PRD, $1,000 in total.
  async function offerExampleTeam(paidUp: PaidUp) {
    await offer(paidUp, ada, 200);
    await offer(paidUp, tunde, 300);
    await offer(paidUp, sam, 500);
  }
  async function acceptedExampleTeam() {
    const paidUp = await deploy();
    await offerExampleTeam(paidUp);
    for (const worker of [ada, tunde, sam]) await accept(paidUp, worker);
    return paidUp;
  }

  const openAnswer = async (paidUp: PaidUp) => {
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({
      ebool: await paidUp.read.funded(),
    });
    return { answer: clearValue, proof: checkSignaturesArgs.decryptionProof };
  };
  const badgeStatus = async (paidUp: PaidUp) => (await paidUp.read.badge())[0];

  // An outsider does every step, because the public badge must not depend on the employer.
  async function checkAndPublish(paidUp: PaidUp) {
    await paidUp.write.checkFunding({ account: outsider.account });
    const { answer, proof } = await openAnswer(paidUp);
    await paidUp.write.publishBadge([answer, proof], { account: outsider.account });
    return badgeStatus(paidUp);
  }

  void describe('offers and acceptance', function () {
    void it('starts empty, with the deployer as the employer', async function () {
      const paidUp = await deploy();

      assert.equal(getAddress(await paidUp.read.employer()), getAddress(employer.account.address));
      assert.deepEqual(await paidUp.read.workers(), []);
      assert.equal(await paidUp.read.acceptedCount(), 0n);
      assert.deepEqual(await offerOf(paidUp, ada), { status: NONE, pay: zeroHash, agreement: zeroHash });
    });

    void it('lets a worker read their pay and agreement before accepting', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);

      const { status, pay, agreement } = await offerOf(paidUp, ada);
      assert.equal(status, OFFERED);
      assert.equal(agreement, AGREEMENT);
      assert.equal(await read(paidUp, pay, ada), usd(200));
    });

    void it('records an acceptance', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      await accept(paidUp, ada);

      assert.equal((await offerOf(paidUp, ada)).status, ACCEPTED);
      assert.equal(await paidUp.read.acceptedCount(), 1n);
    });

    void it('refuses an acceptance if the pay was swapped after the worker looked', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      const seen = await offerOf(paidUp, ada);
      await offer(paidUp, ada, 1);

      await viem.assertions.revertWithCustomError(
        paidUp.write.accept([seen.pay, seen.agreement, SHARES], { account: ada.account }),
        paidUp,
        'OfferChanged',
      );
      assert.equal(await paidUp.read.acceptedCount(), 0n);
    });

    void it('refuses an acceptance if the agreement was swapped after the worker looked', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200, OTHER_AGREEMENT);
      const { pay } = await offerOf(paidUp, ada);

      await viem.assertions.revertWithCustomError(
        paidUp.write.accept([pay, AGREEMENT, SHARES], { account: ada.account }),
        paidUp,
        'OfferChanged',
      );
    });

    void it('refuses an acceptance if the task shares were swapped after the worker looked', async function () {
      const paidUp = await deploy();
      await offerUnits(paidUp, ada, usd(200), AGREEMENT, [20, 40, 40]);
      const { pay } = await offerOf(paidUp, ada);

      for (const seen of [SHARES, [20, 40], [20, 40, 40, 0], []]) {
        await viem.assertions.revertWithCustomError(
          paidUp.write.accept([pay, AGREEMENT, seen], { account: ada.account }),
          paidUp,
          'OfferChanged',
        );
      }
    });

    void it('refuses task shares that do not add up to 100', async function () {
      const paidUp = await deploy();
      for (const shares of [[], [99], [50, 51], [100, 0], [200, 156]]) {
        await assert.rejects(offerUnits(paidUp, ada, usd(200), AGREEMENT, shares), /InvalidShares/);
      }
      assert.deepEqual(await paidUp.read.workers(), []);
    });

    void it('replaces the old tasks when an offer changes, and deletes them with the worker', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      await offerUnits(paidUp, ada, usd(200), AGREEMENT, [100]);
      assert.deepEqual(
        (await tasksOf(paidUp, ada)).map((task) => task.share),
        [100],
      );
      await paidUp.write.removeWorker([ada.account.address]);
      assert.deepEqual(await tasksOf(paidUp, ada), []);
    });

    void it('lets nobody accept or decline for someone else', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      const { pay, agreement } = await offerOf(paidUp, ada);

      for (const { account } of [employer, tunde, outsider]) {
        await viem.assertions.revertWithCustomError(
          paidUp.write.accept([pay, agreement, SHARES], { account }),
          paidUp,
          'NoOpenOffer',
        );
        await viem.assertions.revertWithCustomError(paidUp.write.decline({ account }), paidUp, 'NoOpenOffer');
      }
      assert.equal((await offerOf(paidUp, ada)).status, OFFERED);
    });

    void it('counts each worker only once', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      await accept(paidUp, ada);

      await assert.rejects(accept(paidUp, ada), /NoOpenOffer/);
      await viem.assertions.revertWithCustomError(
        paidUp.write.decline({ account: ada.account }),
        paidUp,
        'NoOpenOffer',
      );
      assert.equal(await paidUp.read.acceptedCount(), 1n);
    });

    void it('needs a new acceptance after the employer changes an offer', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      await accept(paidUp, ada);
      await offer(paidUp, ada, 250);

      assert.equal((await offerOf(paidUp, ada)).status, OFFERED);
      assert.equal(await paidUp.read.acceptedCount(), 0n);
      assert.equal((await paidUp.read.workers()).length, 1);
      await accept(paidUp, ada);
      assert.equal(await paidUp.read.acceptedCount(), 1n);
    });

    void it('lets a worker decline, then accept a better offer', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 100);
      await paidUp.write.decline({ account: ada.account });
      assert.equal((await offerOf(paidUp, ada)).status, DECLINED);
      await assert.rejects(accept(paidUp, ada), /NoOpenOffer/);

      await offer(paidUp, ada, 200);
      await accept(paidUp, ada);
      assert.equal((await offerOf(paidUp, ada)).status, ACCEPTED);
    });

    void it('removes any worker, and takes their pay out of the total', async function () {
      for (const [removed, dollarsLeft] of [
        [ada, 800],
        [tunde, 700],
        [sam, 500],
      ] as const) {
        const paidUp = await acceptedExampleTeam();
        await paidUp.write.removeWorker([removed.account.address]);

        const left = [ada, tunde, sam].filter((worker) => worker !== removed);
        assert.deepEqual(
          (await paidUp.read.workers()).map((worker) => getAddress(worker)).sort(),
          left.map((worker) => getAddress(worker.account.address)).sort(),
        );
        assert.equal(await paidUp.read.acceptedCount(), 2n);
        assert.equal((await offerOf(paidUp, removed)).status, NONE);

        await lockUnits(paidUp, usd(dollarsLeft) - 1n);
        assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
        await lockUnits(paidUp, 1n);
        assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);
      }
    });

    void it('can list a worker again after removing them', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 900);
      await paidUp.write.removeWorker([ada.account.address]);
      await offer(paidUp, ada, 200);
      await accept(paidUp, ada);

      await lock(paidUp, 200);
      assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);
    });

    void it('refuses offers, removals, locking and unlocking from anyone except the employer', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      await lock(paidUp, 200);
      const token = await tokenOf(paidUp);
      await token.write.mint([ada.account.address, usd(999)]);
      const { externalEuint64, inputProof } = await encrypt(paidUp, usd(999), ada.account.address);
      const { account } = ada;

      for (const attempt of [
        () => paidUp.write.offerPay([account.address, AGREEMENT, SHARES, externalEuint64, inputProof], { account }),
        () => paidUp.write.removeWorker([account.address], { account }),
        () => paidUp.write.unlockFunds({ account }),
      ]) {
        await viem.assertions.revertWithCustomError(attempt(), paidUp, 'OnlyEmployer');
      }
      await assert.rejects(sendAndLock(token, paidUp, usd(1), ada), /OnlyEmployer/);
      assert.equal(await balance(paidUp, ada.account.address), usd(999));
      assert.equal(await balance(paidUp, paidUp.address), usd(200));
    });

    void it('refuses an invalid worker or an empty agreement', async function () {
      const paidUp = await deploy();
      const { externalEuint64, inputProof } = await encrypt(paidUp, usd(200));

      for (const worker of [zeroAddress, employer.account.address]) {
        await viem.assertions.revertWithCustomError(
          paidUp.write.offerPay([worker, AGREEMENT, SHARES, externalEuint64, inputProof]),
          paidUp,
          'InvalidWorker',
        );
      }
      await viem.assertions.revertWithCustomError(
        paidUp.write.offerPay([ada.account.address, zeroHash, SHARES, externalEuint64, inputProof]),
        paidUp,
        'InvalidAgreement',
      );
      await viem.assertions.revertWithCustomError(
        paidUp.write.removeWorker([ada.account.address]),
        paidUp,
        'InvalidWorker',
      );
    });
  });

  void describe('locking test dollars', function () {
    void it('moves real tokens from the employer into the contract', async function () {
      const paidUp = await deploy();
      await lock(paidUp, 1000);

      assert.equal(await balance(paidUp, employer.account.address), usd(9000));
      assert.equal(await balance(paidUp, paidUp.address), usd(1000));
      assert.equal(await read(paidUp, await paidUp.read.lockedAmount(), employer), usd(1000));
    });

    void it('counts what arrived, not what the employer promised', async function () {
      const paidUp = await deploy(usd(500));
      await offerExampleTeam(paidUp);
      for (const worker of [ada, tunde, sam]) await accept(paidUp, worker);

      await lock(paidUp, 1000);
      assert.equal(await balance(paidUp, employer.account.address), usd(500));
      assert.equal(await read(paidUp, await paidUp.read.lockedAmount(), employer), 0n);
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
    });

    void it('adds up several payments', async function () {
      const paidUp = await deploy();
      for (const dollars of [200, 300, 500]) await lock(paidUp, dollars);

      assert.equal(await balance(paidUp, paidUp.address), usd(1000));
      assert.equal(await read(paidUp, await paidUp.read.lockedAmount(), employer), usd(1000));
    });

    void it('returns everything if the employer unlocks before the start', async function () {
      const paidUp = await deploy();
      await lock(paidUp, 700);
      await lock(paidUp, 300);
      await paidUp.write.unlockFunds();

      assert.equal(await balance(paidUp, employer.account.address), usd(10_000));
      assert.equal(await balance(paidUp, paidUp.address), 0n);
      assert.equal(await paidUp.read.lockedAmount(), zeroHash);
      await viem.assertions.revertWithCustomError(paidUp.write.unlockFunds(), paidUp, 'NothingLocked');
    });

    void it('does not start while there is not enough money', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 700);
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);

      assert.equal(await paidUp.read.started(), false);
      await paidUp.write.unlockFunds();
      assert.equal(await balance(paidUp, employer.account.address), usd(10_000));
    });

    void it('stops the employer from backing out once the pay is fully funded', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      assert.equal(await paidUp.read.started(), false);
      assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);
      assert.equal(await paidUp.read.started(), true);

      const { externalEuint64, inputProof } = await encrypt(paidUp, usd(1));
      for (const attempt of [
        () => paidUp.write.unlockFunds(),
        () => paidUp.write.removeWorker([ada.account.address]),
        () => paidUp.write.offerPay([ada.account.address, AGREEMENT, SHARES, externalEuint64, inputProof]),
        () => paidUp.write.offerPay([outsider.account.address, AGREEMENT, SHARES, externalEuint64, inputProof]),
      ]) {
        await viem.assertions.revertWithCustomError(attempt(), paidUp, 'PeriodStarted');
      }
      await assert.rejects(lock(paidUp, 1), /PeriodStarted/);
      assert.equal(await balance(paidUp, paidUp.address), usd(1000));
      assert.equal(await badgeStatus(paidUp), FULLY_FUNDED);
    });

    void it('ignores a made-up token and pretend payment messages', async function () {
      const paidUp = await acceptedExampleTeam();
      const fake = await viem.deployContract('TestDollar');
      await fake.write.mint([employer.account.address, usd(1000)]);
      await assert.rejects(sendAndLock(fake, paidUp, usd(1000)), /OnlyToken/);

      const { externalEuint64 } = await encrypt(paidUp, usd(1000));
      const { address } = employer.account;
      await viem.assertions.revertWithCustomError(
        paidUp.write.onConfidentialTransferReceived([address, address, externalEuint64, '0x']),
        paidUp,
        'OnlyToken',
      );
      assert.equal(await paidUp.read.lockedAmount(), zeroHash);
    });

    void it('accepts only the hackathon test dollar on BNB testnet, and refuses the real BNB network', async function () {
      const payday = BigInt((await time.latest()) + 365 * DAY);
      const testnet = await network.create({ network: 'hardhatMainnet', override: { chainId: 97 } });
      const fake = await testnet.viem.deployContract('TestDollar');
      await assert.rejects(
        testnet.viem.deployContract('PaidUp', [fake.address, payday, neutral.account.address]),
        /WrongToken/,
      );
      await testnet.viem.deployContract('PaidUp', [BNB_TESTNET_CUSDC, payday, neutral.account.address]);

      const realNetwork = await network.create({ network: 'hardhatMainnet', override: { chainId: 56 } });
      const attempt = realNetwork.viem.deployContract('PaidUp', [BNB_TESTNET_CUSDC, payday, neutral.account.address]);
      await assert.rejects(attempt, /TestNetworksOnly/);
    });
  });

  void describe('tasks', function () {
    const { address } = ada.account;

    // Ada's tasks from the PRD: 5 AMAs (8% each), 5 X posts (8% each) and 4 weekly reports (5% each).
    const ADA_TASKS = [...Array<number>(10).fill(8), ...Array<number>(4).fill(5)];

    async function startedPeriod(shares = SHARES) {
      const paidUp = await deploy();
      await offerUnits(paidUp, ada, usd(200), AGREEMENT, shares);
      await accept(paidUp, ada);
      await lock(paidUp, 200);
      assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);
      return paidUp;
    }
    const submit = (paidUp: PaidUp, taskId: number, proof: Hex = PROOF, worker: Wallet = ada) =>
      paidUp.write.submitProof([BigInt(taskId), proof], { account: worker.account });
    const approve = (paidUp: PaidUp, taskId: number) => paidUp.write.approveTask([address, BigInt(taskId)]);
    const object = (paidUp: PaidUp, taskId: number) => paidUp.write.objectToTask([address, BigInt(taskId), REASON]);
    const statusOf = async (paidUp: PaidUp, taskId: number) => (await tasksOf(paidUp, ada))[taskId].status;
    const deadlineOf = async (paidUp: PaidUp, taskId: number) => (await tasksOf(paidUp, ada))[taskId].deadline;
    const percent = async (paidUp: PaidUp) => Number(await paidUp.read.earnedBasisPoints([address])) / 100;

    void it('gives Ada 92% for 4 of 5 AMAs and everything else, like the PRD', async function () {
      const paidUp = await startedPeriod(ADA_TASKS);
      const missedAma = 4;
      for (const taskId of ADA_TASKS.keys()) {
        if (taskId === missedAma) continue;
        await submit(paidUp, taskId);
        await approve(paidUp, taskId);
      }

      assert.equal(await percent(paidUp), 92);
      await time.increaseTo((await paidUp.read.payday()) + 1n);
      assert.equal(await statusOf(paidUp, missedAma), REJECTED);
      assert.equal(await percent(paidUp), 92);
    });

    void it('counts a task only after approval', async function () {
      const paidUp = await startedPeriod();
      assert.equal(await statusOf(paidUp, 0), OPEN);
      await submit(paidUp, 0);
      const [task] = await tasksOf(paidUp, ada);
      assert.equal(task.status, SUBMITTED);
      assert.equal(task.proof, PROOF);
      assert.equal(task.deadline, BigInt((await time.latest()) + 3 * DAY));
      assert.equal(await percent(paidUp), 0);

      await approve(paidUp, 0);
      assert.equal(await statusOf(paidUp, 0), APPROVED);
      assert.equal(await percent(paidUp), 40);
    });

    void it('counts silence as approval, but only once the 3 days are over', async function () {
      const paidUp = await startedPeriod();
      await submit(paidUp, 0);
      const deadline = await deadlineOf(paidUp, 0);

      await time.increaseTo(deadline);
      assert.equal(await statusOf(paidUp, 0), SUBMITTED);
      assert.equal(await percent(paidUp), 0);
      await time.increaseTo(deadline + 1n);
      assert.equal(await statusOf(paidUp, 0), APPROVED);
      assert.equal(await percent(paidUp), 40);
    });

    void it('lets the employer object until the last second, and never after', async function () {
      const paidUp = await startedPeriod();
      await submit(paidUp, 0);
      await submit(paidUp, 1);
      const [first, second] = [await deadlineOf(paidUp, 0), await deadlineOf(paidUp, 1)];
      assert.ok(second > first);

      await time.setNextBlockTimestamp(first);
      await object(paidUp, 0);
      assert.equal(await statusOf(paidUp, 0), OBJECTED);

      await time.increaseTo(second + 1n);
      await assert.rejects(object(paidUp, 1), /NotUnderReview/);
      assert.equal(await statusOf(paidUp, 1), APPROVED);
    });

    void it('lets the worker fix a task, which starts a new 3-day review', async function () {
      const paidUp = await startedPeriod();
      await submit(paidUp, 0);
      await object(paidUp, 0);
      const objected = (await tasksOf(paidUp, ada))[0];
      assert.equal(objected.reason, REASON);
      assert.equal(objected.deadline, BigInt((await time.latest()) + 2 * DAY));

      await time.setNextBlockTimestamp(objected.deadline);
      await submit(paidUp, 0, FIXED_PROOF);
      const fixed = (await tasksOf(paidUp, ada))[0];
      assert.equal(fixed.status, SUBMITTED);
      assert.equal(fixed.proof, FIXED_PROOF);
      assert.equal(fixed.deadline, objected.deadline + BigInt(3 * DAY));

      await approve(paidUp, 0);
      assert.equal(await percent(paidUp), 40);
    });

    void it('rejects a task that is not fixed within 2 days', async function () {
      const paidUp = await startedPeriod();
      await submit(paidUp, 0);
      await object(paidUp, 0);
      await time.increaseTo((await deadlineOf(paidUp, 0)) + 1n);

      await assert.rejects(submit(paidUp, 0, FIXED_PROOF), /CannotSubmit/);
      assert.equal(await statusOf(paidUp, 0), REJECTED);
      await assert.rejects(approve(paidUp, 0), /NotUnderReview/);
      assert.equal(await percent(paidUp), 0);
    });

    void it('refuses first proof after payday, but still allows a fix', async function () {
      const paidUp = await startedPeriod();
      const payday = await paidUp.read.payday();
      await time.setNextBlockTimestamp(payday);
      await submit(paidUp, 0);
      await object(paidUp, 0);

      assert.equal(await statusOf(paidUp, 1), REJECTED);
      await assert.rejects(submit(paidUp, 1), /CannotSubmit/);
      await submit(paidUp, 0, FIXED_PROOF);
      await approve(paidUp, 0);
      assert.equal(await percent(paidUp), 40);
    });

    void it('refuses an objection without a reason, and proof without content', async function () {
      const paidUp = await startedPeriod();
      await assert.rejects(submit(paidUp, 0, zeroHash), /MissingProof/);
      await submit(paidUp, 0);
      await viem.assertions.revertWithCustomError(
        paidUp.write.objectToTask([address, 0n, zeroHash]),
        paidUp,
        'MissingReason',
      );
      assert.equal(await statusOf(paidUp, 0), SUBMITTED);
    });

    void it('lets only the worker submit, and only the employer review', async function () {
      const paidUp = await startedPeriod();
      for (const wallet of [employer, tunde, outsider]) {
        await assert.rejects(submit(paidUp, 0, PROOF, wallet), /InvalidTask/);
      }
      await submit(paidUp, 0);
      for (const { account } of [ada, tunde, outsider]) {
        await viem.assertions.revertWithCustomError(
          paidUp.write.approveTask([address, 0n], { account }),
          paidUp,
          'OnlyEmployer',
        );
        await viem.assertions.revertWithCustomError(
          paidUp.write.objectToTask([address, 0n, REASON], { account }),
          paidUp,
          'OnlyEmployer',
        );
      }
    });

    void it('refuses steps in the wrong order', async function () {
      const paidUp = await startedPeriod();
      await assert.rejects(approve(paidUp, 0), /NotUnderReview/);
      await assert.rejects(object(paidUp, 0), /NotUnderReview/);
      await assert.rejects(submit(paidUp, SHARES.length), /InvalidTask/);
      await assert.rejects(approve(paidUp, SHARES.length), /InvalidTask/);

      // Submitting again would restart the employer's 3 days.
      await submit(paidUp, 0);
      await assert.rejects(submit(paidUp, 0, FIXED_PROOF), /CannotSubmit/);
      await approve(paidUp, 0);
      await assert.rejects(submit(paidUp, 0), /CannotSubmit/);
      await assert.rejects(object(paidUp, 0), /NotUnderReview/);
      assert.equal(await percent(paidUp), 40);
    });

    void it('keeps each worker’s tasks separate', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      await checkAndPublish(paidUp);
      await submit(paidUp, 0, PROOF, tunde);
      await paidUp.write.approveTask([tunde.account.address, 0n]);

      assert.equal(await paidUp.read.earnedBasisPoints([tunde.account.address]), 4000n);
      assert.equal(await percent(paidUp), 0);
      assert.equal(await statusOf(paidUp, 0), OPEN);
    });

    void it('refuses work before the pay is locked', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      await accept(paidUp, ada);
      await assert.rejects(submit(paidUp, 0), /NotStarted/);
    });

    void it('refuses a payday in the past, or a start after payday', async function () {
      const token = await viem.deployContract('TestDollar');
      const now = BigInt(await time.latest());
      await assert.rejects(
        viem.deployContract('PaidUp', [token.address, now, neutral.account.address]),
        /InvalidPayday/,
      );

      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      await paidUp.write.checkFunding();
      const { answer, proof } = await openAnswer(paidUp);
      await time.setNextBlockTimestamp(await paidUp.read.payday());
      await assert.rejects(paidUp.write.publishBadge([answer, proof]), /PaydayPassed/);

      await paidUp.write.unlockFunds();
      assert.equal(await balance(paidUp, employer.account.address), usd(10_000));
    });

    void describe('disputes', function () {
      const dispute = (paidUp: PaidUp, taskId: number, reply: Hex = REPLY, worker: Wallet = ada) =>
        paidUp.write.disputeTask([BigInt(taskId), reply], { account: worker.account });
      const decide = (paidUp: PaidUp, taskId: number, approved: boolean, judge: Wallet = neutral) =>
        paidUp.write.decideTask([address, BigInt(taskId), approved], { account: judge.account });

      async function disputed(taskId = 0, shares = SHARES) {
        const paidUp = await startedPeriod(shares);
        await submit(paidUp, taskId);
        await object(paidUp, taskId);
        await dispute(paidUp, taskId);
        return paidUp;
      }

      void it('gives the neutral person 3 days, and pays nothing while they decide', async function () {
        const paidUp = await disputed();
        const [task] = await tasksOf(paidUp, ada);
        assert.equal(task.status, DISPUTED);
        assert.equal(task.reply, REPLY);
        assert.equal(task.proof, PROOF);
        assert.equal(task.reason, REASON);
        assert.equal(task.deadline, BigInt((await time.latest()) + 3 * DAY));
        assert.equal(await percent(paidUp), 0);
      });

      void it('counts the task if the neutral person approves it, and not if they reject it', async function () {
        for (const [approved, status, earned] of [
          [true, APPROVED, 40],
          [false, REJECTED, 0],
        ] as const) {
          const paidUp = await disputed();
          await decide(paidUp, 0, approved);
          assert.equal(await statusOf(paidUp, 0), status);
          assert.equal(await percent(paidUp), earned);

          // The decision is final, even much later.
          await assert.rejects(decide(paidUp, 0, !approved), /NotDisputed/);
          await assert.rejects(submit(paidUp, 0, FIXED_PROOF), /CannotSubmit/);
          await assert.rejects(dispute(paidUp, 0), /CannotDispute/);
          await time.increase(10 * DAY);
          assert.equal(await statusOf(paidUp, 0), status);
          assert.equal(await percent(paidUp), earned);
        }
      });

      void it('settles only the disputed task, and does not hold back other pay', async function () {
        const paidUp = await disputed();
        await submit(paidUp, 1);
        await approve(paidUp, 1);
        assert.equal(await percent(paidUp), 40);
        await assert.rejects(decide(paidUp, 1, false), /NotDisputed/);
        await assert.rejects(decide(paidUp, 2, true), /NotDisputed/);

        await decide(paidUp, 0, false);
        assert.deepEqual(
          (await tasksOf(paidUp, ada)).map((task) => task.status),
          [REJECTED, APPROVED, OPEN],
        );
        assert.equal(await percent(paidUp), 40);
      });

      void it('splits the share equally if the neutral person never replies, even for an odd share', async function () {
        for (const [shares, half] of [
          [[40, 60], 20],
          [[5, 95], 2.5],
          [[1, 99], 0.5],
        ] as const) {
          const paidUp = await disputed(0, [...shares]);
          const deadline = await deadlineOf(paidUp, 0);
          await time.increaseTo(deadline);
          assert.equal(await statusOf(paidUp, 0), DISPUTED);
          assert.equal(await percent(paidUp), 0);

          await time.increaseTo(deadline + 1n);
          assert.equal(await statusOf(paidUp, 0), SPLIT);
          assert.equal(await percent(paidUp), half);
        }
      });

      void it('lets the neutral person decide until the last second, and never after', async function () {
        const onTime = await disputed();
        await time.setNextBlockTimestamp(await deadlineOf(onTime, 0));
        await decide(onTime, 0, true);
        assert.equal(await statusOf(onTime, 0), APPROVED);

        const late = await disputed();
        await time.increaseTo((await deadlineOf(late, 0)) + 1n);
        await assert.rejects(decide(late, 0, true), /NotDisputed/);
        assert.equal(await statusOf(late, 0), SPLIT);
      });

      void it('lets the worker dispute until the last second of the 2 days, and never after', async function () {
        const paidUp = await startedPeriod();
        for (const taskId of [0, 1]) {
          await submit(paidUp, taskId);
          await object(paidUp, taskId);
        }
        await time.setNextBlockTimestamp(await deadlineOf(paidUp, 0));
        await dispute(paidUp, 0);
        assert.equal(await statusOf(paidUp, 0), DISPUTED);

        await time.increaseTo((await deadlineOf(paidUp, 1)) + 1n);
        await assert.rejects(dispute(paidUp, 1), /CannotDispute/);
        assert.equal(await statusOf(paidUp, 1), REJECTED);
      });

      void it('lets the worker dispute a second objection after trying a fix', async function () {
        const paidUp = await startedPeriod();
        await submit(paidUp, 0);
        await object(paidUp, 0);
        await submit(paidUp, 0, FIXED_PROOF);
        await object(paidUp, 0);
        await dispute(paidUp, 0);
        await decide(paidUp, 0, true);
        assert.equal((await tasksOf(paidUp, ada))[0].proof, FIXED_PROOF);
        assert.equal(await percent(paidUp), 40);
      });

      void it('lets nobody else decide or dispute', async function () {
        const paidUp = await disputed();
        for (const wallet of [employer, ada, tunde, outsider]) {
          await assert.rejects(decide(paidUp, 0, true, wallet), /OnlyNeutralPerson/);
        }
        await submit(paidUp, 1);
        await object(paidUp, 1);
        for (const wallet of [employer, neutral, tunde, outsider]) {
          await assert.rejects(dispute(paidUp, 1, REPLY, wallet), /InvalidTask/);
        }
        assert.equal(await statusOf(paidUp, 0), DISPUTED);
        assert.equal(await statusOf(paidUp, 1), OBJECTED);
      });

      void it('stops both sides from changing a task while it is disputed', async function () {
        const paidUp = await disputed();
        await assert.rejects(submit(paidUp, 0, FIXED_PROOF), /CannotSubmit/);
        await assert.rejects(approve(paidUp, 0), /NotUnderReview/);
        await assert.rejects(object(paidUp, 0), /NotUnderReview/);
        // Disputing again would restart the neutral person's 3 days.
        await assert.rejects(dispute(paidUp, 0), /CannotDispute/);
        assert.equal(await statusOf(paidUp, 0), DISPUTED);
      });

      void it('refuses a dispute without a reply, or without an objection', async function () {
        const paidUp = await startedPeriod();
        await assert.rejects(dispute(paidUp, 0), /CannotDispute/);
        await submit(paidUp, 0);
        await assert.rejects(dispute(paidUp, 0), /CannotDispute/);
        await assert.rejects(decide(paidUp, 0, false), /NotDisputed/);
        await object(paidUp, 0);
        await assert.rejects(dispute(paidUp, 0, zeroHash), /MissingReply/);
        await assert.rejects(dispute(paidUp, SHARES.length), /InvalidTask/);
        assert.equal(await statusOf(paidUp, 0), OBJECTED);
      });

      void it('refuses a neutral person who is the employer, a worker or nobody', async function () {
        const token = await viem.deployContract('TestDollar');
        const payday = BigInt((await time.latest()) + DAY);
        for (const person of [zeroAddress, employer.account.address]) {
          const attempt = viem.deployContract('PaidUp', [token.address, payday, person]);
          await assert.rejects(attempt, /InvalidNeutralPerson/);
        }
        const paidUp = await deploy();
        assert.equal(getAddress(await paidUp.read.neutralPerson()), getAddress(neutral.account.address));
        await assert.rejects(offer(paidUp, neutral, 200), /InvalidWorker/);
      });

      void it('never shows the pay or the locked amount to the neutral person', async function () {
        const paidUp = await disputed();
        await decide(paidUp, 0, true);
        const { pay } = await offerOf(paidUp, ada);
        await assert.rejects(read(paidUp, pay, neutral), NOT_YOURS_TO_READ);
        await assert.rejects(read(paidUp, await paidUp.read.lockedAmount(), neutral), NOT_YOURS_TO_READ);
      });
    });
  });

  void describe('badge', function () {
    void it('waits until every worker has accepted', async function () {
      const paidUp = await deploy();
      await offerExampleTeam(paidUp);
      await lock(paidUp, 1000);

      for (const worker of [ada, tunde, sam]) {
        await viem.assertions.revertWithCustomError(paidUp.write.checkFunding(), paidUp, 'WaitingForWorkers');
        await accept(paidUp, worker);
      }
      assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);
    });

    void it('does not count a worker who declined', async function () {
      const paidUp = await deploy();
      await offerExampleTeam(paidUp);
      await lock(paidUp, 1000);
      await accept(paidUp, ada);
      await accept(paidUp, tunde);
      await paidUp.write.decline({ account: sam.account });

      await viem.assertions.revertWithCustomError(paidUp.write.checkFunding(), paidUp, 'WaitingForWorkers');
    });

    void it('is right when the locked amount is nothing, short, slightly short, equal or more', async function () {
      const paidUp = await acceptedExampleTeam();
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
      await lock(paidUp, 700);
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
      await lockUnits(paidUp, usd(300) - 1n);
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
      await lockUnits(paidUp, 1n);
      assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);

      const generous = await acceptedExampleTeam();
      await lock(generous, 1500);
      assert.equal(await checkAndPublish(generous), FULLY_FUNDED);
    });

    void it('is not fooled by huge pay amounts', async function () {
      const biggestPay = 2n ** 64n - 1n;
      const paidUp = await deploy(biggestPay);
      await offerUnits(paidUp, ada, biggestPay);
      await offerUnits(paidUp, tunde, 1n);
      await accept(paidUp, ada);
      await accept(paidUp, tunde);

      await lockUnits(paidUp, biggestPay);
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
    });

    void it('is cleared by a new offer, a removed worker, or money going in or out', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 100);

      const changes = [
        () => lock(paidUp, 50),
        async () => {
          await offer(paidUp, ada, 250);
          assert.deepEqual(await paidUp.read.badge(), [NOT_CHECKED, 0n]);
          await accept(paidUp, ada);
        },
        () => paidUp.write.removeWorker([sam.account.address]),
        () => paidUp.write.unlockFunds(),
      ];
      for (const change of changes) {
        assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
        await change();
        assert.deepEqual(await paidUp.read.badge(), [NOT_CHECKED, 0n]);
        assert.equal(await paidUp.read.funded(), zeroHash);
      }
    });

    void it('rejects fake answers and genuine but old ones', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      await paidUp.write.checkFunding();
      const old = await openAnswer(paidUp);
      assert.equal(old.answer, true);

      await paidUp.write.unlockFunds();
      await lock(paidUp, 700);
      await assert.rejects(paidUp.write.publishBadge([true, old.proof]), /NothingToPublish/);
      await paidUp.write.checkFunding();
      const current = await openAnswer(paidUp);
      assert.equal(current.answer, false);

      await assert.rejects(paidUp.write.publishBadge([true, old.proof]), /KMSInvalidSigner/);
      await assert.rejects(paidUp.write.publishBadge([true, current.proof]), /KMSInvalidSigner/);
      await assert.rejects(paidUp.write.publishBadge([true, '0x']), /EmptyDecryptionProof/);
      assert.equal(await badgeStatus(paidUp), NOT_CHECKED);
    });

    void it('cannot be reset by checking again, or checked without workers', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);
      await viem.assertions.revertWithCustomError(paidUp.write.checkFunding(), paidUp, 'AlreadyChecked');
      assert.equal(await badgeStatus(paidUp), FULLY_FUNDED);

      await viem.assertions.revertWithCustomError((await deploy()).write.checkFunding(), paidUp, 'NoWorkers');
    });
  });

  void describe('privacy', function () {
    void it('shows each pay only to that worker and the employer, even after publishing', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      await checkAndPublish(paidUp);

      for (const [worker, dollars] of [
        [ada, 200],
        [tunde, 300],
        [sam, 500],
      ] as const) {
        const { pay } = await offerOf(paidUp, worker);
        assert.equal(await read(paidUp, pay, worker), usd(dollars));
        assert.equal(await read(paidUp, pay, employer), usd(dollars));
        for (const snooper of [ada, tunde, sam, outsider].filter((wallet) => wallet !== worker)) {
          await assert.rejects(read(paidUp, pay, snooper), NOT_YOURS_TO_READ);
        }
        await assert.rejects(fhevm.helpers.decryptPublicUint64({ euint64: pay }), NOT_PUBLIC);
      }
    });

    void it('shows the locked amount only to the employer', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      await checkAndPublish(paidUp);
      const locked = await paidUp.read.lockedAmount();

      assert.equal(await read(paidUp, locked, employer), usd(1000));
      for (const snooper of [ada, outsider]) {
        await assert.rejects(read(paidUp, locked, snooper), NOT_YOURS_TO_READ);
      }
      await assert.rejects(fhevm.helpers.decryptPublicUint64({ euint64: locked }), NOT_PUBLIC);
    });

    void it('hides the total pay from everyone', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);
      await checkAndPublish(paidUp);

      // The contract never hands out the total, so read it straight from storage, as a snooper could.
      const client = await viem.getPublicClient();
      const totals: Hex[] = [];
      for (let slot = 0; slot < 12; slot++) {
        const value = await client.getStorageAt({ address: paidUp.address, slot: toHex(slot) });
        if (value === undefined) continue;
        const clear = await fhevm.cleartextDb.readUint128({ euint128: value }).catch(() => undefined);
        if (clear === usd(1000)) totals.push(value);
      }
      assert.equal(totals.length, 1);
      const [euint128] = totals;

      await assert.rejects(fhevm.helpers.decryptPublicUint128({ euint128 }), NOT_PUBLIC);
      for (const { account } of [ada, outsider]) {
        await assert.rejects(
          fhevm.helpers.decryptUint128({ euint128, contractAddress: paidUp.address, userAddress: account.address }),
          NOT_YOURS_TO_READ,
        );
      }
    });
  });
});
