import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { type Address, getAddress, isAddressEqual } from 'viem';

const DAY = 24 * 60 * 60;
const NOT_CHECKED = 0;
const FULLY_FUNDED = 2;

void describe('PaidUpFactory', async function () {
  const { networkHelpers, viem } = await network.create();
  const { time } = networkHelpers;
  const [employer, otherEmployer, outsider] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const token = await viem.deployContract('TestDollar');

  async function settings() {
    const payday = BigInt((await time.latest()) + 30 * DAY);
    return [token.address, payday, BigInt(28 * DAY)] as const;
  }
  const deploy = () => viem.deployContract('PaidUpFactory');
  type Factory = Awaited<ReturnType<typeof deploy>>;

  async function create(factory: Factory, wallet = employer) {
    await factory.write.createPayPeriod(await settings(), { account: wallet.account });
    const made = await factory.read.payPeriodsOf([wallet.account.address]);
    return viem.getContractAt('PaidUp', made[made.length - 1]);
  }

  void it('makes the caller the employer and passes on every setting', async function () {
    const factory = await deploy();
    const [tokenAddress, payday, collectionTime] = await settings();
    await factory.write.createPayPeriod([tokenAddress, payday, collectionTime], {
      account: otherEmployer.account,
    });
    const [address] = await factory.read.payPeriodsOf([otherEmployer.account.address]);
    const paidUp = await viem.getContractAt('PaidUp', address);

    assert.ok(isAddressEqual(await paidUp.read.employer(), otherEmployer.account.address));
    assert.ok(isAddressEqual(await paidUp.read.token(), tokenAddress));
    assert.equal(await paidUp.read.payday(), payday);
    assert.equal(await paidUp.read.collectionTime(), collectionTime);
    assert.deepEqual(await paidUp.read.badge(), [NOT_CHECKED, 0n]);
  });

  void it('makes a calling contract the employer, not the person behind it', async function () {
    const factory = await deploy();
    const middleman = await viem.deployContract('Middleman');
    await middleman.write.create([factory.address, ...(await settings())]);
    const [address] = await factory.read.payPeriodsOf([middleman.address]);
    const paidUp = await viem.getContractAt('PaidUp', address);
    assert.ok(isAddressEqual(await paidUp.read.employer(), middleman.address));
    assert.deepEqual(await factory.read.payPeriodsOf([employer.account.address]), []);
  });

  void it('lists each employer’s own pay periods, oldest first', async function () {
    const factory = await deploy();
    const first = await create(factory);
    const second = await create(factory);
    const other = await create(factory, otherEmployer);
    const listed = async (address: Address) =>
      (await factory.read.payPeriodsOf([address])).map((payPeriod) => getAddress(payPeriod));

    assert.deepEqual(await listed(employer.account.address), [getAddress(first.address), getAddress(second.address)]);
    assert.deepEqual(await listed(otherEmployer.account.address), [getAddress(other.address)]);
    assert.deepEqual(await listed(outsider.account.address), []);
  });

  void it('announces every new pay period', async function () {
    const factory = await deploy();
    const { address } = await create(factory);
    const [event] = await factory.getEvents.PayPeriodCreated({ employer: employer.account.address });
    assert.ok(event.args.payPeriod && isAddressEqual(event.args.payPeriod, address));
  });

  void it('recognises only what it made', async function () {
    const factory = await deploy();
    const genuine = await create(factory);
    const fromAnotherFactory = await create(await deploy());
    const madeByHand = await viem.deployContract('PaidUp', [employer.account.address, ...(await settings())]);

    assert.equal(await factory.read.isPayPeriod([genuine.address]), true);
    for (const address of [fromAnotherFactory.address, madeByHand.address, factory.address, employer.account.address]) {
      assert.equal(await factory.read.isPayPeriod([address]), false);
    }
  });

  void it('does not recognise a contract with PaidUp’s exact code and a made-up badge', async function () {
    const factory = await deploy();
    const genuine = await create(factory);
    const fakeAddress = '0x00000000000000000000000000000000000fa4e1';
    const code = await publicClient.getCode({ address: genuine.address });
    assert.ok(code);

    // On a real network, a cheat does this by writing their own setup that ends by saving PaidUp's code.
    await networkHelpers.setCode(fakeAddress, code);
    await networkHelpers.setStorageAt(fakeAddress, 0, 1); // started
    await networkHelpers.setStorageAt(fakeAddress, 10, FULLY_FUNDED); // the badge
    const fake = await viem.getContractAt('PaidUp', fakeAddress);

    // Looking at the contract itself gives no sign that anything is wrong.
    assert.equal(await publicClient.getCode({ address: fakeAddress }), code);
    assert.equal((await fake.read.badge())[0], FULLY_FUNDED);
    assert.equal(await fake.read.started(), true);
    // The factory knows.
    assert.equal(await factory.read.isPayPeriod([fakeAddress]), false);
  });

  void it('remembers nothing when the settings are refused', async function () {
    const factory = await deploy();
    const [tokenAddress, , collectionTime] = await settings();
    const past = BigInt(await time.latest());
    await assert.rejects(factory.write.createPayPeriod([tokenAddress, past, collectionTime]), /InvalidPayday/);
    assert.deepEqual(await factory.read.payPeriodsOf([employer.account.address]), []);
  });
});
