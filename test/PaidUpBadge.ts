import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { type Address, getAddress, toHex, zeroAddress, zeroHash } from 'viem';

// Test dollars have 6 decimals, so $1 is 1_000_000.
const usd = (dollars: number) => BigInt(dollars) * 1_000_000n;

const NOT_CHECKED = 0;
const NOT_ENOUGH_MONEY = 1;
const FULLY_FUNDED = 2;

const NOT_YOURS_TO_READ = { name: 'AclUserDecryptionError' };
const NOT_PUBLIC = { name: 'AclPublicDecryptionError' };

void describe('PaidUpBadge', async function () {
  const { fhevm, viem } = await network.create();
  const [employer, ada, tunde, sam, outsider] = await viem.getWalletClients();

  const deploy = () => viem.deployContract('PaidUpBadge');
  type Badge = Awaited<ReturnType<typeof deploy>>;

  const encrypt = (badge: Badge, value: bigint, user: Address = employer.account.address) =>
    fhevm.helpers.encryptUint64({ value, contractAddress: badge.address, userAddress: user });

  async function setPay(badge: Badge, worker: Address, dollars: number) {
    await setPayUnits(badge, worker, usd(dollars));
  }

  async function setPayUnits(badge: Badge, worker: Address, units: bigint) {
    const { externalEuint64, inputProof } = await encrypt(badge, units);
    await badge.write.setPay([worker, externalEuint64, inputProof]);
  }

  async function setLockedAmount(badge: Badge, dollars: number) {
    await setLockedUnits(badge, usd(dollars));
  }

  async function setLockedUnits(badge: Badge, units: bigint) {
    const { externalEuint64, inputProof } = await encrypt(badge, units);
    await badge.write.setLockedAmount([externalEuint64, inputProof]);
  }

  const read = (badge: Badge, euint64: `0x${string}`, user: Address) =>
    fhevm.helpers.decryptUint64({ euint64, contractAddress: badge.address, userAddress: user });

  // Ada $200, Tunde $300 and Sam $500: the example in the PRD, $1,000 in total.
  async function setExampleTeam(badge: Badge) {
    await setPay(badge, ada.account.address, 200);
    await setPay(badge, tunde.account.address, 300);
    await setPay(badge, sam.account.address, 500);
  }

  const openAnswer = async (badge: Badge) => {
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({
      ebool: await badge.read.funded(),
    });
    return { answer: clearValue, proof: checkSignaturesArgs.decryptionProof };
  };

  const badgeStatus = async (badge: Badge) => (await badge.read.badge())[0];

  // An outsider does every step, because the public badge must not depend on the employer.
  async function checkAndPublish(badge: Badge) {
    await badge.write.checkFunding({ account: outsider.account });
    const { answer, proof } = await openAnswer(badge);
    await badge.write.publishBadge([answer, proof], { account: outsider.account });
    return badgeStatus(badge);
  }

  void it('starts empty, with the deployer as the employer', async function () {
    const badge = await deploy();

    assert.equal(getAddress(await badge.read.employer()), getAddress(employer.account.address));
    assert.deepEqual(await badge.read.workers(), []);
    assert.equal(await badge.read.lockedAmount(), zeroHash);
    assert.equal(await badge.read.payOf([ada.account.address]), zeroHash);
  });

  void it('lets each worker read their own pay, and the employer read all of it', async function () {
    const badge = await deploy();
    const team = [
      { worker: ada.account.address, dollars: 200 },
      { worker: tunde.account.address, dollars: 300 },
      { worker: sam.account.address, dollars: 500 },
    ];
    for (const { worker, dollars } of team) await setPay(badge, worker, dollars);

    for (const { worker, dollars } of team) {
      const pay = await badge.read.payOf([worker]);
      assert.equal(await read(badge, pay, worker), usd(dollars));
      assert.equal(await read(badge, pay, employer.account.address), usd(dollars));
    }
  });

  void it('hides a worker’s pay from other workers, outsiders and the public', async function () {
    const badge = await deploy();
    await setPay(badge, ada.account.address, 200);
    await setPay(badge, tunde.account.address, 300);
    const adaPay = await badge.read.payOf([ada.account.address]);

    await assert.rejects(read(badge, adaPay, tunde.account.address), NOT_YOURS_TO_READ);
    await assert.rejects(read(badge, adaPay, outsider.account.address), NOT_YOURS_TO_READ);
    await assert.rejects(fhevm.helpers.decryptPublicUint64({ euint64: adaPay }), NOT_PUBLIC);
  });

  void it('shows the locked amount to the employer only', async function () {
    const badge = await deploy();
    await setPay(badge, ada.account.address, 200);
    await setLockedAmount(badge, 1000);
    const locked = await badge.read.lockedAmount();

    assert.equal(await read(badge, locked, employer.account.address), usd(1000));
    await assert.rejects(read(badge, locked, ada.account.address), NOT_YOURS_TO_READ);
    await assert.rejects(read(badge, locked, outsider.account.address), NOT_YOURS_TO_READ);
    await assert.rejects(fhevm.helpers.decryptPublicUint64({ euint64: locked }), NOT_PUBLIC);
  });

  void it('changes a worker’s pay without listing them twice', async function () {
    const badge = await deploy();
    await setPay(badge, ada.account.address, 200);
    await setPay(badge, ada.account.address, 250);

    const workers = await badge.read.workers();
    assert.deepEqual(workers.map(getAddress), [getAddress(ada.account.address)]);
    const pay = await badge.read.payOf([ada.account.address]);
    assert.equal(await read(badge, pay, ada.account.address), usd(250));
  });

  void it('refuses changes from anyone except the employer', async function () {
    const badge = await deploy();
    const { externalEuint64, inputProof } = await encrypt(badge, usd(999), ada.account.address);

    await viem.assertions.revertWithCustomError(
      badge.write.setPay([ada.account.address, externalEuint64, inputProof], { account: ada.account }),
      badge,
      'OnlyEmployer',
    );
    await viem.assertions.revertWithCustomError(
      badge.write.setLockedAmount([externalEuint64, inputProof], { account: ada.account }),
      badge,
      'OnlyEmployer',
    );
  });

  void it('refuses an empty address or the employer as a worker', async function () {
    const badge = await deploy();
    const { externalEuint64, inputProof } = await encrypt(badge, usd(200));

    for (const worker of [zeroAddress, employer.account.address]) {
      await viem.assertions.revertWithCustomError(
        badge.write.setPay([worker, externalEuint64, inputProof]),
        badge,
        'InvalidWorker',
      );
    }
  });

  void it('shows Fully funded when the locked amount covers the total pay', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);

    await setLockedAmount(badge, 1000);
    assert.equal(await checkAndPublish(badge), FULLY_FUNDED);
    await setLockedAmount(badge, 1500);
    assert.equal(await checkAndPublish(badge), FULLY_FUNDED);
  });

  void it('shows Not enough money when the locked amount is too small, even by the smallest unit', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);

    await setLockedAmount(badge, 700);
    assert.equal(await checkAndPublish(badge), NOT_ENOUGH_MONEY);
    await setLockedUnits(badge, usd(1000) - 1n);
    assert.equal(await checkAndPublish(badge), NOT_ENOUGH_MONEY);
  });

  void it('shows Not enough money when nothing has been locked', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);

    assert.equal(await checkAndPublish(badge), NOT_ENOUGH_MONEY);
  });

  void it('uses the new pay, not the old pay, after a change', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await setLockedAmount(badge, 1000);

    await setPay(badge, ada.account.address, 201);
    assert.equal(await checkAndPublish(badge), NOT_ENOUGH_MONEY);
    await setPay(badge, ada.account.address, 100);
    await setLockedAmount(badge, 900);
    assert.equal(await checkAndPublish(badge), FULLY_FUNDED);
  });

  void it('is not fooled by huge pay amounts', async function () {
    const badge = await deploy();
    const biggestPay = 2n ** 64n - 1n;
    await setPayUnits(badge, ada.account.address, biggestPay);
    await setPayUnits(badge, tunde.account.address, 1n);

    await setLockedUnits(badge, biggestPay);
    assert.equal(await checkAndPublish(badge), NOT_ENOUGH_MONEY);
  });

  void it('clears the badge when pay or the locked amount changes', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await setLockedAmount(badge, 1000);

    assert.equal(await checkAndPublish(badge), FULLY_FUNDED);
    await setPay(badge, ada.account.address, 250);
    assert.deepEqual(await badge.read.badge(), [NOT_CHECKED, 0n]);
    assert.equal(await badge.read.funded(), zeroHash);

    assert.equal(await checkAndPublish(badge), NOT_ENOUGH_MONEY);
    await setLockedAmount(badge, 1050);
    assert.deepEqual(await badge.read.badge(), [NOT_CHECKED, 0n]);
    assert.equal(await badge.read.funded(), zeroHash);
  });

  void it('records when the check happened', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await badge.write.checkFunding();
    const { timestamp } = await (await viem.getPublicClient()).getBlock();

    assert.deepEqual(await badge.read.badge(), [NOT_CHECKED, timestamp]);
  });

  void it('publishes only the yes or no, and keeps every amount hidden', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await setLockedAmount(badge, 1000);
    assert.equal(await checkAndPublish(badge), FULLY_FUNDED);

    const amounts = [await badge.read.lockedAmount()];
    for (const worker of await badge.read.workers()) amounts.push(await badge.read.payOf([worker]));
    assert.equal(amounts.length, 4);
    for (const euint64 of amounts) {
      await assert.rejects(fhevm.helpers.decryptPublicUint64({ euint64 }), NOT_PUBLIC);
      await assert.rejects(read(badge, euint64, outsider.account.address), NOT_YOURS_TO_READ);
    }
  });

  void it('keeps the total pay hidden from everyone', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await setLockedAmount(badge, 1000);
    await checkAndPublish(badge);

    // The contract never hands out the total, so read it straight from storage, as a snooper could.
    const client = await viem.getPublicClient();
    const totals: `0x${string}`[] = [];
    for (let slot = 0; slot < 10; slot++) {
      const value = await client.getStorageAt({ address: badge.address, slot: toHex(slot) });
      if (value === undefined) continue;
      const clear = await fhevm.cleartextDb.readUint128({ euint128: value }).catch(() => undefined);
      if (clear === usd(1000)) totals.push(value);
    }
    assert.equal(totals.length, 1);
    const [euint128] = totals;

    await assert.rejects(fhevm.helpers.decryptPublicUint128({ euint128 }), NOT_PUBLIC);
    for (const { account } of [ada, outsider]) {
      await assert.rejects(
        fhevm.helpers.decryptUint128({ euint128, contractAddress: badge.address, userAddress: account.address }),
        NOT_YOURS_TO_READ,
      );
    }
  });

  void it('rejects a fake answer', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await setLockedAmount(badge, 700);
    await badge.write.checkFunding();
    const { answer, proof } = await openAnswer(badge);
    assert.equal(answer, false);

    await assert.rejects(badge.write.publishBadge([true, proof]), /KMSInvalidSigner/);
    await assert.rejects(badge.write.publishBadge([true, '0x']), /EmptyDecryptionProof/);
    assert.equal(await badgeStatus(badge), NOT_CHECKED);
  });

  void it('rejects a genuine but old answer', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await setLockedAmount(badge, 1000);
    await badge.write.checkFunding();
    const old = await openAnswer(badge);
    assert.equal(old.answer, true);

    await setLockedAmount(badge, 700);
    await viem.assertions.revertWithCustomError(badge.write.publishBadge([true, old.proof]), badge, 'NothingToPublish');
    await badge.write.checkFunding();
    await assert.rejects(badge.write.publishBadge([true, old.proof]), /KMSInvalidSigner/);
    assert.equal(await badgeStatus(badge), NOT_CHECKED);
  });

  void it('does not let anyone reset a published badge by checking again', async function () {
    const badge = await deploy();
    await setExampleTeam(badge);
    await setLockedAmount(badge, 1000);
    assert.equal(await checkAndPublish(badge), FULLY_FUNDED);

    await viem.assertions.revertWithCustomError(
      badge.write.checkFunding({ account: outsider.account }),
      badge,
      'AlreadyChecked',
    );
    assert.equal(await badgeStatus(badge), FULLY_FUNDED);
  });

  void it('refuses to check a project with no workers', async function () {
    const badge = await deploy();
    await setLockedAmount(badge, 1000);

    await viem.assertions.revertWithCustomError(badge.write.checkFunding(), badge, 'NoWorkers');
  });

  void it('starts on BNB testnet but refuses the real BNB network', async function () {
    const testnet = await network.create({ network: 'hardhatMainnet', override: { chainId: 97 } });
    await testnet.viem.deployContract('PaidUpBadge');

    const realNetwork = await network.create({ network: 'hardhatMainnet', override: { chainId: 56 } });
    await assert.rejects(realNetwork.viem.deployContract('PaidUpBadge'), /TestNetworksOnly/);
  });
});
