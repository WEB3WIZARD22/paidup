import { useEffect, useState } from 'react';

import { keepWords, textsInLink } from './words.ts';

function readLink() {
  const texts = textsInLink(window.location.hash);
  // Kept, so the next visit also works without the private link.
  texts.forEach(keepWords);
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
