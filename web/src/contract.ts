// Made by `npm run export:web`. Do not edit by hand.
export const PAIDUP_ABI = [
  {
    inputs: [],
    name: 'acceptedCount',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'badge',
    outputs: [
      { internalType: 'enum PaidUp.Badge', name: 'status', type: 'uint8' },
      { internalType: 'uint256', name: 'checkedAt', type: 'uint256' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'closed',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'worker', type: 'address' }],
    name: 'collectBy',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'worker', type: 'address' }],
    name: 'collectedBasisPoints',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'collectionTime',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'worker', type: 'address' }],
    name: 'earnedBasisPoints',
    outputs: [{ internalType: 'uint256', name: 'points', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'employer',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'neutralPerson',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'worker', type: 'address' }],
    name: 'offerOf',
    outputs: [
      {
        components: [
          { internalType: 'enum PaidUp.OfferStatus', name: 'status', type: 'uint8' },
          { internalType: 'euint64', name: 'pay', type: 'bytes32' },
          { internalType: 'bytes32', name: 'agreement', type: 'bytes32' },
        ],
        internalType: 'struct PaidUp.Offer',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'payday',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'started',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'worker', type: 'address' }],
    name: 'tasksOf',
    outputs: [
      {
        components: [
          { internalType: 'uint8', name: 'share', type: 'uint8' },
          { internalType: 'enum PaidUp.TaskStatus', name: 'status', type: 'uint8' },
          { internalType: 'uint64', name: 'deadline', type: 'uint64' },
          { internalType: 'bytes32', name: 'proof', type: 'bytes32' },
          { internalType: 'bytes32', name: 'reason', type: 'bytes32' },
          { internalType: 'bytes32', name: 'reply', type: 'bytes32' },
        ],
        internalType: 'struct PaidUp.Task[]',
        name: 'tasks',
        type: 'tuple[]',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'workers',
    outputs: [{ internalType: 'address[]', name: '', type: 'address[]' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export const FACTORY_ABI = [
  {
    anonymous: false,
    inputs: [
      { indexed: true, internalType: 'address', name: 'employer', type: 'address' },
      { indexed: true, internalType: 'address', name: 'payPeriod', type: 'address' },
    ],
    name: 'PayPeriodCreated',
    type: 'event',
  },
  {
    inputs: [
      { internalType: 'contract IERC7984', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'payday', type: 'uint256' },
      { internalType: 'uint256', name: 'collectionTime', type: 'uint256' },
      { internalType: 'address', name: 'neutralPerson', type: 'address' },
    ],
    name: 'createPayPeriod',
    outputs: [{ internalType: 'address', name: 'payPeriod', type: 'address' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'payPeriod', type: 'address' }],
    name: 'isPayPeriod',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'employer', type: 'address' }],
    name: 'payPeriodsOf',
    outputs: [{ internalType: 'address[]', name: '', type: 'address[]' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
