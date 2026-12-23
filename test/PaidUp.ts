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

const AGREEMENT = keccak256(toHex('Host 5 AMAs, write 5 X posts, send 4 weekly reports + random secret'));
const OTHER_AGREEMENT = keccak256(toHex('Host 50 AMAs + another random secret'));

const NOT_YOURS_TO_READ = { name: 'AclUserDecryptionError' };
const NOT_PUBLIC = { name: 'AclPublicDecryptionError' };

void describe('PaidUp', async function () {
  const { fhevm, viem } = await network.create();
  const [employer, ada, tunde, sam, outsider] = await viem.getWalletClients();
  type Wallet = typeof employer;

  const deploy = () => viem.deployContract('PaidUp');
  type PaidUp = Awaited<ReturnType<typeof deploy>>;

  const encrypt = (paidUp: PaidUp, value: bigint, user: Address = employer.account.address) =>
    fhevm.helpers.encryptUint64({ value, contractAddress: paidUp.address, userAddress: user });

  async function offerUnits(paidUp: PaidUp, worker: Wallet, units: bigint, agreement: Hex = AGREEMENT) {
    const { externalEuint64, inputProof } = await encrypt(paidUp, units);
    await paidUp.write.offerPay([worker.account.address, agreement, externalEuint64, inputProof]);
  }
  const offer = (paidUp: PaidUp, worker: Wallet, dollars: number, agreement: Hex = AGREEMENT) =>
    offerUnits(paidUp, worker, usd(dollars), agreement);

  const offerOf = (paidUp: PaidUp, worker: Wallet) => paidUp.read.offerOf([worker.account.address]);

  // Accepts exactly what the worker can see right now.
  async function accept(paidUp: PaidUp, worker: Wallet) {
    const { pay, agreement } = await offerOf(paidUp, worker);
    await paidUp.write.accept([pay, agreement], { account: worker.account });
  }

  async function lockUnits(paidUp: PaidUp, units: bigint) {
    const { externalEuint64, inputProof } = await encrypt(paidUp, units);
    await paidUp.write.setLockedAmount([externalEuint64, inputProof]);
  }
  const lock = (paidUp: PaidUp, dollars: number) => lockUnits(paidUp, usd(dollars));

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
        paidUp.write.accept([seen.pay, seen.agreement], { account: ada.account }),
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
        paidUp.write.accept([pay, AGREEMENT], { account: ada.account }),
        paidUp,
        'OfferChanged',
      );
    });

    void it('lets nobody accept or decline for someone else', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      const { pay, agreement } = await offerOf(paidUp, ada);

      for (const { account } of [employer, tunde, outsider]) {
        await viem.assertions.revertWithCustomError(
          paidUp.write.accept([pay, agreement], { account }),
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

        await lock(paidUp, dollarsLeft);
        assert.equal(await checkAndPublish(paidUp), FULLY_FUNDED);
        await lockUnits(paidUp, usd(dollarsLeft) - 1n);
        assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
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

    void it('refuses offers, removals and locking from anyone except the employer', async function () {
      const paidUp = await deploy();
      await offer(paidUp, ada, 200);
      const { externalEuint64, inputProof } = await encrypt(paidUp, usd(999), ada.account.address);
      const { account } = ada;

      for (const attempt of [
        () => paidUp.write.offerPay([account.address, AGREEMENT, externalEuint64, inputProof], { account }),
        () => paidUp.write.removeWorker([account.address], { account }),
        () => paidUp.write.setLockedAmount([externalEuint64, inputProof], { account }),
      ]) {
        await viem.assertions.revertWithCustomError(attempt(), paidUp, 'OnlyEmployer');
      }
    });

    void it('refuses an invalid worker or an empty agreement', async function () {
      const paidUp = await deploy();
      const { externalEuint64, inputProof } = await encrypt(paidUp, usd(200));

      for (const worker of [zeroAddress, employer.account.address]) {
        await viem.assertions.revertWithCustomError(
          paidUp.write.offerPay([worker, AGREEMENT, externalEuint64, inputProof]),
          paidUp,
          'InvalidWorker',
        );
      }
      await viem.assertions.revertWithCustomError(
        paidUp.write.offerPay([ada.account.address, zeroHash, externalEuint64, inputProof]),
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

    void it('is right when the locked amount is more, equal, slightly short or nothing', async function () {
      const paidUp = await acceptedExampleTeam();
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);

      for (const [units, expected] of [
        [usd(1500), FULLY_FUNDED],
        [usd(1000), FULLY_FUNDED],
        [usd(1000) - 1n, NOT_ENOUGH_MONEY],
        [usd(700), NOT_ENOUGH_MONEY],
      ] as const) {
        await lockUnits(paidUp, units);
        assert.equal(await checkAndPublish(paidUp), expected);
      }
    });

    void it('is not fooled by huge pay amounts', async function () {
      const paidUp = await deploy();
      const biggestPay = 2n ** 64n - 1n;
      await offerUnits(paidUp, ada, biggestPay);
      await offerUnits(paidUp, tunde, 1n);
      await accept(paidUp, ada);
      await accept(paidUp, tunde);

      await lockUnits(paidUp, biggestPay);
      assert.equal(await checkAndPublish(paidUp), NOT_ENOUGH_MONEY);
    });

    void it('is cleared by a new offer, a removed worker or a new locked amount', async function () {
      const paidUp = await acceptedExampleTeam();
      await lock(paidUp, 1000);

      const changes = [
        () => lock(paidUp, 2000),
        async () => {
          await offer(paidUp, ada, 250);
          assert.deepEqual(await paidUp.read.badge(), [NOT_CHECKED, 0n]);
          await accept(paidUp, ada);
        },
        () => paidUp.write.removeWorker([sam.account.address]),
      ];
      for (const change of changes) {
        assert.notEqual(await checkAndPublish(paidUp), NOT_CHECKED);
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

  void it('starts on BNB testnet but refuses the real BNB network', async function () {
    const testnet = await network.create({ network: 'hardhatMainnet', override: { chainId: 97 } });
    await testnet.viem.deployContract('PaidUp');

    const realNetwork = await network.create({ network: 'hardhatMainnet', override: { chainId: 56 } });
    await assert.rejects(realNetwork.viem.deployContract('PaidUp'), /TestNetworksOnly/);
  });
});
