import { type SubmitEvent, useEffect, useState } from 'react';
import { type Address, type Hex, type TypedDataDefinition, zeroHash } from 'viem';

import {
  DOLLARS_AT_ONCE,
  PRIVATE_DOLLAR,
  checkFunding,
  closePayPeriod,
  getTestDollars,
  lockPay,
  publishBadge,
  readAnswerBox,
  readBalanceBox,
  readLockedBox,
  signWithWallet,
  unlockPay,
} from './chain.ts';
import { readDollars, writeDollars } from './dollars.ts';
import { type Box, hide, open, openAnswer } from './encryption.ts';
import { type Money, type Opened, inside, lockProblem, money, totalPay, whyNotCheck } from './money.ts';
import { Field, useAsking } from './parts.tsx';
import { Badge, type PayPeriod, isTooLate } from './pay-period.ts';
import { notCollected, whyNotClose } from './payday.ts';
import { type Connection, PlainProblem } from './use-wallet.ts';

type Props = { period: PayPeriod; connection: Connection; refresh: () => void };

/** Where the employer locks the pay. Every amount is only opened in this browser. */
export function Funding({ period, connection, refresh }: Props) {
  const { account } = connection;
  const contract = period.address as Address;
  const [balanceBox, setBalanceBox] = useState<Hex>();
  const [opened, setOpened] = useState<Opened>(new Map());
  /** True once the employer has asked to see the amounts. New ones then open without asking the wallet again. */
  const [showing, setShowing] = useState(false);
  const [typed, setTyped] = useState<string>();
  const [wrongAmount, setWrongAmount] = useState<string>();
  const [status, setStatus] = useState('');
  const { asking, problem, ask } = useAsking();

  useEffect(() => {
    // Every new reading of the pay period also looks at the balance again.
    readBalanceBox(account).then(setBalanceBox, () => undefined);
  }, [account, period]);

  const amounts = money(period, balanceBox, opened);
  const missing = amounts && amounts.total > amounts.locked ? amounts.total - amounts.locked : 0n;
  const text = typed ?? (missing > 0n ? writeDollars(missing) : '');

  async function openBoxes(boxes: Box[]) {
    const closed = boxes.filter(({ box }) => inside(box, opened) === undefined);
    if (closed.length === 0) return opened;
    const sign = (data: TypedDataDefinition) => signWithWallet(connection, data);
    const values = await open(closed, [contract, PRIVATE_DOLLAR], account, sign);
    const add = (known: Opened): Opened =>
      new Map([...known, ...closed.map(({ box }, index) => [box, values[index]] as const)]);
    setOpened(add);
    return add(opened);
  }
  const openAll = (balance: Hex) =>
    openBoxes([
      ...period.workers.map(({ payBox }) => ({ box: payBox, contract })),
      { box: period.lockedBox, contract },
      { box: balance, contract: PRIVATE_DOLLAR },
    ]);

  useEffect(() => {
    if (!showing || !balanceBox) return;
    openAll(balanceBox).catch(() => {
      // The button comes back, so the employer can try again.
      setShowing(false);
    });
  }, [showing, balanceBox, period]);

  /** Runs one button's work, which returns what to say when it worked. */
  const run = (work: () => Promise<string>) => {
    setStatus('');
    ask(async () => {
      try {
        setStatus(await work());
      } catch (error) {
        setStatus('');
        throw error;
      } finally {
        refresh();
      }
    });
  };
  const sent = () => {
    setStatus('Sent. Waiting for the blockchain, usually a few seconds…');
  };

  const showAmounts = () => {
    run(async () => {
      setStatus('Your wallet will ask you to sign. This is free. Opening the amounts takes a few seconds…');
      const balance = await readBalanceBox(account);
      setBalanceBox(balance);
      await openAll(balance);
      setShowing(true);
      return '';
    });
  };

  const getDollars = () => {
    run(async () => {
      await getTestDollars(connection, (step, words) => {
        setStatus(`Step ${String(step)} of 3: ${words}. Confirm it in your wallet, then wait a few seconds…`);
      });
      setWrongAmount(undefined);
      const balance = await readBalanceBox(account);
      setStatus('Opening your new balance…');
      await openBoxes([{ box: balance, contract: PRIVATE_DOLLAR }]);
      setBalanceBox(balance);
      return `You have $${writeDollars(DOLLARS_AT_ONCE)} more in private test dollars.`;
    });
  };

  function lock(event: SubmitEvent) {
    event.preventDefault();
    if (!amounts) return;
    const amount = readDollars(text);
    const wrong = lockProblem(amount, amounts.balance, writeDollars);
    setWrongAmount(wrong);
    if (!amount || wrong) return;
    run(async () => {
      const hiding = 'Hiding the amount in your browser. This takes about 20 seconds, or longer on a phone…';
      setStatus(hiding);
      const hidden = await hide(amount, PRIVATE_DOLLAR, account, (percent) => {
        setStatus(percent < 100 ? `Getting the encryption ready, only the first time: ${String(percent)}%` : hiding);
      });
      setStatus('The amount is hidden. Your wallet will now ask you to confirm.');
      const block = await lockPay(connection, contract, hidden, sent);
      setStatus('Making sure the money arrived…');
      const box = await readLockedBox(contract, block);
      const locked = inside(box, await openBoxes([{ box, contract }])) ?? 0n;
      if (locked !== amounts.locked + amount) {
        throw new PlainProblem('The locked amount is not what we expected. Look at the amounts above first.');
      }
      setTyped(undefined);
      return `$${writeDollars(amount)} arrived. $${writeDollars(locked)} is locked now.`;
    });
  }

  const check = () => {
    run(async () => {
      // The numbers may already be compared, if an earlier check stopped halfway.
      let box = await readAnswerBox(contract);
      if (box === zeroHash) {
        setStatus('Step 1 of 2: comparing the hidden numbers. Confirm it in your wallet, then wait a few seconds…');
        box = await checkFunding(connection, contract);
      }
      setStatus('Opening the answer. Only a yes or no comes out…');
      const answer = await openAnswer(box);
      setStatus(
        'Step 2 of 2: putting the answer on the public page. Confirm it in your wallet, then wait a few seconds…',
      );
      await publishBadge(connection, contract, answer);
      return answer.yes
        ? 'Fully funded. Your team can start working.'
        : 'Not enough money is locked. Lock more, then check again.';
    });
  };

  const takeBack = () => {
    run(async () => {
      setStatus('Confirm it in your wallet…');
      await unlockPay(connection, contract, sent);
      setTyped(undefined);
      return 'All the locked money is back in your wallet.';
    });
  };

  const close = () => {
    run(async () => {
      setStatus('Confirm it in your wallet…');
      const left = inside(period.lockedBox, opened);
      await closePayPeriod(connection, contract, sent);
      const what = left === undefined ? 'What was left' : `$${writeDollars(left)}`;
      return `The pay period is closed. ${what} is back in your wallet.`;
    });
  };

  const canStart = !period.started && !isTooLate(period);
  const cannotClose = whyNotClose(period);
  const late = notCollected(period).length;
  const notYet = whyNotCheck(period);
  return (
    <section className="panel funding">
      <h2>The money</h2>
      <dl className="amounts">
        <Amount label="Total pay" units={totalPay(period, opened)} opening={showing} />
        <Amount label="Locked now" units={inside(period.lockedBox, opened)} opening={showing} />
        <Amount label="In your wallet" units={inside(balanceBox, opened)} opening={showing} />
      </dl>
      {!showing && (
        <>
          <button type="button" className="main-button" disabled={asking} onClick={showAmounts}>
            Show the amounts
          </button>
          <p className="note">
            Your wallet signs to prove it is you. It is free, and only this browser sees the amounts.
          </p>
        </>
      )}
      {showing && canStart && (
        <form onSubmit={lock} noValidate>
          <Field
            id="lock-amount"
            label="Test dollars to lock"
            problem={wrongAmount}
            note={amounts ? lockNote(amounts, missing) : 'Opening the new amounts…'}
          >
            <input
              id="lock-amount"
              inputMode="decimal"
              autoComplete="off"
              value={text}
              disabled={asking}
              aria-invalid={wrongAmount !== undefined}
              aria-describedby="lock-amount-note"
              onChange={(event) => {
                setTyped(event.target.value);
                setWrongAmount(undefined);
              }}
            />
          </Field>
          <button type="submit" className="main-button" disabled={asking || !amounts}>
            Lock the money
          </button>
          <p className="note">
            Always use this button. Test dollars sent straight to the contract’s address do not count, and nobody can
            get them back.
          </p>
          <Extra
            label={`Get ${writeDollars(DOLLARS_AT_ONCE)} test dollars`}
            disabled={asking}
            onClick={getDollars}
            note="Free. Everyone gets the same amount, because this step is public and must not hint at your team’s pay."
          />
        </form>
      )}
      {canStart && period.badge === Badge.NotChecked && (
        <div>
          <button type="button" className="main-button" disabled={asking || notYet !== undefined} onClick={check}>
            Check the pay
          </button>
          <p className="note">
            {notYet ??
              'If enough is locked, the work starts. After that you cannot change the team or take the money back.'}
          </p>
        </div>
      )}
      {!period.started && !canStart && (
        <p>This pay period can no longer start. Create a new one with a later payday.</p>
      )}
      {!period.started && period.lockedBox !== zeroHash && (
        <Extra
          label="Take all the money back"
          disabled={asking}
          onClick={takeBack}
          note="Only possible until the pay is fully funded."
        />
      )}
      {period.started && !period.closed && (
        <div>
          {!cannotClose && late > 0 && (
            <p className="warning">
              {late === 1 ? '1 worker has' : `${String(late)} workers have`} not collected everything they earned. If
              you close now, they cannot collect it any more.
            </p>
          )}
          <button type="button" className="main-button" disabled={asking || cannotClose !== undefined} onClick={close}>
            Close the pay period
          </button>
          <p className="note">
            {cannotClose ?? 'The money that nobody earned or collected comes back to your wallet.'}
          </p>
        </div>
      )}
      <p role="status">{status}</p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </section>
  );
}

function lockNote({ total }: Money, missing: bigint) {
  if (total === 0n) return 'Add your workers first, so you know how much is needed.';
  if (missing === 0n) return 'Enough is locked for the whole team.';
  return `$${writeDollars(missing)} is still missing. The amount is hidden before it leaves your browser.`;
}

type AmountProps = { label: string; units: bigint | undefined; opening: boolean };

function Amount({ label, units, opening }: AmountProps) {
  const closed = opening ? 'Opening…' : 'Hidden';
  return (
    <div>
      <dt>{label}</dt>
      <dd>{units === undefined ? closed : `$${writeDollars(units)}`}</dd>
    </div>
  );
}

type ExtraProps = { label: string; note: string; disabled: boolean; onClick: () => void };

function Extra({ label, note, disabled, onClick }: ExtraProps) {
  return (
    <div>
      <button type="button" className="plain" disabled={disabled} onClick={onClick}>
        {label}
      </button>
      <p className="note">{note}</p>
    </div>
  );
}
