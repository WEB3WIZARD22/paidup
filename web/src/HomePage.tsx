import { type SubmitEvent, useState } from 'react';
import { isAddress } from 'viem';

import { Seal } from './art.tsx';

/** A whole pay period that we ran on BNB testnet, from the first offer until it closed. */
const EXAMPLE = '0x09dBa47Ef244524D2769e0F91e820750Ec60474a';

export function HomePage({ wrongLink }: { wrongLink: boolean }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState(
    wrongLink ? 'That link does not lead to a project. Try its address here.' : '',
  );

  function check(event: SubmitEvent) {
    event.preventDefault();
    const address = text.trim();
    if (isAddress(address, { strict: false })) window.location.assign(`/pay/${address}`);
    else setProblem('An address starts with 0x and has 40 more letters and numbers.');
  }

  return (
    <>
      <section className="hero funded home">
        <div className="wrap hero-columns">
          <div className="hero-words">
            <h1>Is the pay really there?</h1>
            <p className="meaning">
              See whether a project has locked its team’s pay, without seeing what anyone earns.
            </p>
            <form onSubmit={check} noValidate>
              <label htmlFor="address">Contract address of the project</label>
              <div className="form-row">
                <input
                  id="address"
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setProblem('');
                  }}
                  placeholder="0x"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={problem !== ''}
                  aria-describedby="address-problem"
                />
                <button type="submit">Check the pay</button>
              </div>
              <p id="address-problem" className="problem" role="alert">
                {problem}
              </p>
            </form>
            <a className="example" href={`/pay/${EXAMPLE}`}>
              See a finished example
            </a>
          </div>
          <div className="hero-art">
            <Seal look="funded" />
          </div>
        </div>
      </section>
      <HowItWorks />
    </>
  );
}

function HowItWorks() {
  return (
    <section className="how">
      <div className="wrap">
        <h2>How it works</h2>
        <div className="how-steps">
          <p>
            <strong>The employer locks the pay.</strong> They add the workers, the tasks and the pay, then lock the
            money before the work starts.
          </p>
          <p>
            <strong>Anyone can check it.</strong> The public page says if the pay is fully funded. It never shows an
            amount.
          </p>
          <p>
            <strong>Workers collect their pay.</strong> They send proof of each task, and collect from payday. If the
            two sides cannot agree on a task, its pay is split in half.
          </p>
        </div>
        <div className="try">
          <h2>Try it for free</h2>
          <p>
            You need a wallet such as MetaMask and a little free test BNB for the fees. The test dollars are free on
            this website. To try both sides alone, use two accounts in your wallet: one as the employer and one as the
            worker.
          </p>
          <a className="button-link" href="/employer">
            Pay a team
          </a>
        </div>
      </div>
    </section>
  );
}
