// The PaidUp logo, and the fine line patterns that banknotes use.
import type { Look } from './pay-period.ts';

const LOGO =
  'M14 42 A38 38 0 1 1 52 80 H38 V116 H14 Z M52 25 A11.5 11.5 0 0 0 45.5 46 L41.5 63 H62.5 L58.5 46 A11.5 11.5 0 0 0 52 25 Z';

export function Logo({ height }: { height: number }) {
  return (
    <svg className="logo" height={height} width={(height * 80) / 116} viewBox="12 2 80 116" aria-hidden="true">
      <path d={LOGO} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

const short = (value: number) => String(Math.round(value * 10) / 10);
type Point = readonly [number, number];

/** One closed wavy ring. Turning copies of it a little at a time makes the pattern. */
function ring(radius: number, wave: number, waves: number) {
  const count = waves * 8;
  const points = Array.from({ length: count }, (_, index): Point => {
    const angle = (index / count) * 2 * Math.PI;
    const distance = radius + wave * Math.cos(waves * angle);
    return [distance * Math.cos(angle), distance * Math.sin(angle)];
  });
  const middle = ([ax, ay]: Point, [bx, by]: Point) => `${short((ax + bx) / 2)} ${short((ay + by) / 2)}`;
  const curves = points.map((point, index) => {
    const next = points[(index + 1) % count];
    return `Q${short(point[0])} ${short(point[1])} ${middle(point, next)}`;
  });
  return `M${middle(points[count - 1], points[0])}${curves.join('')}Z`;
}
const RINGS = [
  { path: ring(292, 20, 24), waves: 24, copies: 4, second: false },
  { path: ring(212, 58, 10), waves: 10, copies: 7, second: true },
  { path: ring(150, 34, 12), waves: 12, copies: 6, second: false },
];

function Pattern() {
  return (
    <>
      {RINGS.map(({ path, waves, copies, second }) => (
        <g key={waves} className={second ? 'line-two' : 'line-one'}>
          {Array.from({ length: copies }, (_, index) => (
            <path key={index} d={path} transform={`rotate(${short(((360 / waves) * index) / copies)})`} />
          ))}
        </g>
      ))}
      <circle className="line-one" r="318" />
    </>
  );
}

const SEALS: Record<Look, string> = {
  funded: 'A complete engraved seal around the PaidUp logo',
  short: 'An engraved seal with a piece missing',
  empty: 'An empty outline where the seal will be',
};

export function Seal({ look }: { look: Look }) {
  return (
    <svg className="seal" viewBox="-330 -330 660 660" role="img" aria-label={SEALS[look]}>
      <clipPath id="missing-piece">
        <path d="M0 0 L-400 -400 H400 V-160 L0 0 L400 330 V400 H-400 V-400 Z" />
      </clipPath>
      {look === 'empty' ? (
        <g className="outline">
          <circle r="318" />
          <circle r="272" />
          <circle r="154" />
        </g>
      ) : (
        <g clipPath={look === 'short' ? 'url(#missing-piece)' : undefined}>
          <Pattern />
        </g>
      )}
      <path className="seal-logo" d={LOGO} transform="translate(-84 -98) scale(1.62)" fillRule="evenodd" />
    </svg>
  );
}

const WAVES = Array.from({ length: 6 }, (_, line) => {
  const points = Array.from({ length: 81 }, (_, step) => {
    const x = step * 15 - 20;
    return `${short(x)} ${short(40 + 34 * Math.sin((x / 120) * 2 * Math.PI + (line * Math.PI) / 3))}`;
  });
  return `M${points.join('L')}`;
});

/** The strip that covers an amount nobody here may see. */
export function HiddenAmount() {
  return (
    <svg
      className="hidden-amount"
      viewBox="0 0 1000 80"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Hidden"
    >
      {WAVES.map((path, index) => (
        <path key={path} className={index % 2 ? 'line-one' : 'line-two'} d={path} />
      ))}
    </svg>
  );
}
