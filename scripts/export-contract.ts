// Copies what the website needs to know about the PaidUp contract into `web/src/contract.ts`.
// Run `npm run export:web` after every change to the contract.
import { writeFileSync } from 'node:fs';

import { artifacts } from 'hardhat';
import { format, resolveConfig } from 'prettier';

import { type Slot, fingerprint } from '../web/src/fingerprint.js';

const FILE = 'web/src/contract.ts';
const READS = [
  'acceptedCount',
  'badge',
  'closed',
  'collectBy',
  'collectedBasisPoints',
  'collectionTime',
  'earnedBasisPoints',
  'employer',
  'neutralPerson',
  'offerOf',
  'payday',
  'started',
  'tasksOf',
  'workers',
];

const build = await artifacts.readArtifact('PaidUp');
const abi = build.abi.filter((item) => item.type === 'function' && READS.includes(item.name));
if (abi.length !== READS.length) throw new Error('The contract no longer has everything the website reads.');
const slots: Slot[] = Object.values(build.immutableReferences)
  .flat()
  .map(({ start, length }) => ({ start, length }))
  .sort((a, b) => a.start - b.start);

const source = `// Made by \`npm run export:web\`. Do not edit by hand.
export const PAIDUP_ABI = ${JSON.stringify(abi)} as const;

export const SETTING_SLOTS = ${JSON.stringify(slots)};

export const PAIDUP_FINGERPRINT = '${fingerprint(build.deployedBytecode, slots)}';
`;
writeFileSync(FILE, await format(source, { ...(await resolveConfig(FILE)), filepath: FILE }));
console.log(`${FILE} is up to date.`);
