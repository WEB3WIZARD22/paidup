import { type SubmitEvent, useEffect, useRef, useState } from 'react';

import { Seal } from './art.tsx';
import { pageFor } from './pasted-link.ts';

/** A whole pay period that we ran on BNB testnet with real wallets, from the first offer until it closed. */
const EXAMPLE = '0xb7743F451E525d2ad3B0C45baCd2CBd07d60D36F';

export function HomePage({ wrongLink }: { wrongLink: boolean }) {
  return (
    <>
      <section className="hero funded home">
        <div className="wrap hero-columns">
          <div className="hero-words">
            <h1>Know the pay is there</h1>
            <p className="meaning">
              PaidUp locks a team’s pay before the work starts. Anyone can check that the money is there, but not what
              each person earns.
            </p>
            <div className="form-row">
              <a className="button" href="/employer">
                Pay a team
              </a>
              <a className="button plain" href="#check">
                Check a project
              </a>
            </div>
            <a className="example" href={`/pay/${EXAMPLE}`}>
              See a finished example
            </a>
          </div>
          <div className="hero-art">
            <Seal look="funded" />
          </div>
        </div>
      </section>
      <Start />
      <Check wrongLink={wrongLink} />
      <HowItWorks />
    </>
  );
}

function Start() {
  return (
    <section className="wrap start">
      <h2>Where do you start?</h2>
      <div className="start-choices">
        <div>
          <h3>You pay a team</h3>
          <p>Add your workers and their tasks, lock the money, and share a page that proves it.</p>
          <a className="button-link" href="/employer">
            Pay a team
          </a>
        </div>
        <div>
          <h3>You work for a project</h3>
          <p>Your employer sends you a private link. It shows your own pay and tasks, before you accept.</p>
          <a className="button-link" href="#check">
            Open my link
          </a>
        </div>
        <div>
          <h3>You want to check a project</h3>
          <p>See if a team’s pay is really locked. You do not need a wallet or an account.</p>
          <a className="button-link" href="#check">
            Check a project
          </a>
        </div>
      </div>
    </section>
  );
}

/** One box for every link that people get, so nobody has to know what a contract address is. */
function Check({ wrongLink }: { wrongLink: boolean }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState(wrongLink ? 'That link does not lead to a project. Try it again here.' : '');
  const section = useRef<HTMLElement>(null);

  // The browser looks for #check before this page is drawn, so it cannot go there by itself.
  useEffect(() => {
    if (wrongLink || window.location.hash === '#check') section.current?.scrollIntoView();
  }, [wrongLink]);

  function open(event: SubmitEvent) {
    event.preventDefault();
    const page = pageFor(text);
    if (page) window.location.assign(page);
    else setProblem('Paste the whole link you got, or an address that starts with 0x.');
  }

  return (
    <section id="check" className="check" ref={section}>
      <div className="wrap">
        <h2>Open a project or your own pay</h2>
        <form onSubmit={open} noValidate>
          <label htmlFor="address">Paste the link you got, or the project’s contract address</label>
          <div className="form-row">
            <input
              id="address"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setProblem('');
              }}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={problem !== ''}
              aria-describedby="address-problem"
            />
            <button type="submit" className="main-button">
              Open
            </button>
          </div>
          <p id="address-problem" className="problem" role="alert">
            {problem}
          </p>
        </form>
      </div>
    </section>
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
            <strong>Workers collect their pay.</strong> They send proof of each task, and collect its pay as soon as it
            is approved. If the two sides cannot agree on a task, its pay is split in half.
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
