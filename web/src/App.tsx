import type { ReactNode } from 'react';
import { type Address, getAddress, isAddress } from 'viem';

import { EmployerPage } from './EmployerPage.tsx';
import { HomePage } from './HomePage.tsx';
import { PublicPage } from './PublicPage.tsx';
import { WorkerPage } from './WorkerPage.tsx';
import { Logo } from './art.tsx';

/** Every pay period has its own link: /pay/ and then the address of its contract. */
function contractInLink(): Address | 'none' | 'wrong' {
  const { pathname } = window.location;
  if (pathname === '/') return 'none';
  const address = /^\/pay\/([^/]+)\/?$/.exec(pathname)?.[1];
  return address && isAddress(address, { strict: false }) ? getAddress(address) : 'wrong';
}

export function App() {
  const employer = /^\/employer(?:\/([^/]+))?\/?$/.exec(window.location.pathname);
  if (employer && (!employer[1] || isAddress(employer[1], { strict: false }))) {
    return (
      <Frame>
        <EmployerPage address={employer[1] ? getAddress(employer[1]) : undefined} />
      </Frame>
    );
  }
  const work = /^\/work\/([^/]+)\/?$/.exec(window.location.pathname)?.[1];
  if (work && isAddress(work, { strict: false })) {
    return (
      <Frame>
        <WorkerPage address={getAddress(work)} />
      </Frame>
    );
  }
  const contract = contractInLink();
  return (
    <Frame>
      {contract === 'none' || contract === 'wrong' ? (
        <HomePage wrongLink={contract === 'wrong'} />
      ) : (
        <PublicPage address={contract} />
      )}
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <>
      <p className="notice">
        <span className="wrap">Test version. Free test tokens only, never real money.</span>
      </p>
      <header className="wrap header">
        <a className="brand" href="/">
          <Logo height={34} />
          PaidUp
        </a>
        <nav aria-label="Main">
          <a className="header-link" href="/#check">
            Check a project
          </a>
          <a className="header-link" href="/employer">
            Pay a team
          </a>
        </nav>
      </header>
      <main>{children}</main>
      <footer>
        <div className="wrap footer">
          <span className="brand">
            <Logo height={24} />
            PaidUp
          </span>
          <span>Runs on BNB testnet. Pay is hidden with Zama encryption.</span>
        </div>
      </footer>
    </>
  );
}
