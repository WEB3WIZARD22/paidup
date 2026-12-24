import 'react';

declare module 'react' {
  // Our own CSS variables, which React's types do not know.
  interface CSSProperties {
    '--letters'?: number;
  }
}
