// Copies what the website needs to know about our contracts into `web/src/contract.ts`.
// Run `npm run export:web` after every change to them.
import { writeFileSync } from 'node:fs';

import { artifacts } from 'hardhat';
import { format, resolveConfig } from 'prettier';

const FILE = 'web/src/contract.ts';
const PAIDUP_USES = [
  'accept',
  'acceptedCount',
  'approveTask',
  'badge',
  'checkFunding',
  'close',
  'closed',
  'collect',
  'collectBy',
  'collectedBasisPoints',
  'collectionTime',
  'decline',
  'disputeTask',
  'earnedBasisPoints',
  'employer',
  'funded',
  'lockedAmount',
  'neutralPerson',
  'objectToTask',
  'offerOf',
  'offerPay',
  'payday',
  'publishBadge',
  'removeWorker',
  'started',
  'submitProof',
  'tasksOf',
  'unlockFunds',
  'workers',
];

const FACTORY_USES = ['createPayPeriod', 'isPayPeriod', 'payPeriodsOf', 'PayPeriodCreated'];

async function pick(contract: 'PaidUp' | 'PaidUpFactory', names: string[]) {
  const { abi } = await artifacts.readArtifact(contract);
  const chosen = abi.filter((item) => 'name' in item && names.includes(item.name));
  if (chosen.length !== names.length) throw new Error(`${contract} no longer has everything the website uses.`);
  return JSON.stringify(chosen);
}

const source = `// Made by \`npm run export:web\`. Do not edit by hand.
export const PAIDUP_ABI = ${await pick('PaidUp', PAIDUP_USES)} as const;

export const FACTORY_ABI = ${await pick('PaidUpFactory', FACTORY_USES)} as const;
`;
writeFileSync(FILE, await format(source, { ...(await resolveConfig(FILE)), filepath: FILE }));
console.log(`${FILE} is up to date.`);
