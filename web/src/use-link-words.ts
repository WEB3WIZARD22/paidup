import { useEffect, useState } from 'react';

import type { PayPeriod, Worker } from './pay-period.ts';
import { wordsToKeep } from './words-to-keep.ts';
import { keepWords, rememberWords, textsInLink } from './words.ts';

function readLink() {
  const texts = textsInLink(window.location.hash);
  // Not saved yet, because anyone can make a link.
  texts.forEach(rememberWords);
  return texts;
}

/** The private texts in this page's link. A newer link for the same page does not reload it, so this follows along. */
export function useLinkWords() {
  const [texts, setTexts] = useState(readLink);
  useEffect(() => {
    const update = () => {
      setTexts(readLink());
    };
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('hashchange', update);
    };
  }, []);
  return texts;
}

/** Saves the words that the blockchain knows, so the next visit also works without the private link. */
export function useSavedWords(texts: string[], { address, workers }: PayPeriod, onlyFor?: Worker) {
  useEffect(() => {
    wordsToKeep(texts, address, onlyFor ? [onlyFor] : workers).forEach(keepWords);
  }, [texts, address, workers, onlyFor]);
}
