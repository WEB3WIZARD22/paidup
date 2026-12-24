import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type WalletApp, follow } from '../src/use-wallet.ts';

const request = () => Promise.reject(new Error('Not asked here.'));

void describe('following a wallet', () => {
  void it('hears about changes until it stops', () => {
    const listeners = new Map<string, () => void>();
    const provider = {
      request,
      on: (event: string, listener: () => void) => listeners.set(event, listener),
      removeListener: (event: string) => listeners.delete(event),
    } as unknown as WalletApp['provider'];
    let updates = 0;
    const stop = follow(provider, () => {
      updates += 1;
    });
    assert.deepEqual([...listeners.keys()], ['accountsChanged', 'chainChanged']);
    for (const listener of listeners.values()) listener();
    assert.equal(updates, 2);
    stop();
    assert.equal(listeners.size, 0);
  });

  void it('still works with a wallet that cannot tell about changes', () => {
    const stop = follow({ request }, () => undefined);
    assert.doesNotThrow(stop);
  });
});
