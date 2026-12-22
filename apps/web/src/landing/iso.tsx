import type { ReactNode } from "react";

/* Small isometric kit. Everything is drawn flat and placed with one of three 30° matrices. */
const C = 0.866;
/** A flat drawing laid on the floor. */
export const onFloor = (x: number, y: number) => `matrix(${C} 0.5 ${-C} 0.5 ${x} ${y})`;
/** A flat drawing standing upright, its base rising to the right. */
export const onWall = (x: number, y: number) => `matrix(${C} -0.5 0 1 ${x} ${y})`;

export const ink = "#5d7fd6";
export const pale = "#dbe5fd";
export const soft = "#b9ccfa";
export const blue = "#4a7bf0";
export const navy = "#1c2a55";

type Tone = { top: string; side: string; line: string };
export const tones: Record<"white" | "blue" | "navy", Tone> = {
  white: { top: "#fff", side: pale, line: ink },
  blue: { top: blue, side: soft, line: ink },
  navy: { top: navy, side: "#8ea6e8", line: navy },
};

/** A rounded slab whose top face is centred on (x, y). */
export function Slab({ x, y, size, h = 12, tone = "white", r = size * 0.2, children }: {
  x: number; y: number; size: number; h?: number; tone?: keyof typeof tones; r?: number; children?: ReactNode;
}) {
  const t = tones[tone];
  const face = (dy: number, fill: string, stroke?: string) => (
    <rect key={dy} x={-size / 2} y={-size / 2} width={size} height={size} rx={r} fill={fill} stroke={stroke} strokeWidth={1.2} transform={onFloor(x, y + dy)} />
  );
  // Leftmost and rightmost points of the projected rounded square, where the vertical edges sit.
  const reach = C * (size - 2 * r) + C * Math.SQRT2 * r;
  return (
    <g>
      {face(h, t.side, t.line)}
      {Array.from({ length: h - 1 }, (_, i) => face(h - 1 - i, t.side))}
      <path d={`M${x - reach} ${y}v${h}M${x + reach} ${y}v${h}`} stroke={t.line} strokeWidth={1.2} />
      {face(0, t.top, t.line)}
      {children && <g transform={onFloor(x, y)}>{children}</g>}
    </g>
  );
}

export function Shadow({ x, y, size }: { x: number; y: number; size: number }) {
  return <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.22} fill="#4a7bf0" opacity={0.08} filter="url(#blur)" transform={onFloor(x, y)} />;
}

export function Dash({ d }: { d: string }) {
  return <path className="dash" d={d} fill="none" stroke={ink} strokeWidth={1.2} strokeDasharray="4 5" />;
}

export function Scene({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  return (
    <svg className="scene" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs>
        <filter id="blur" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      {children}
    </svg>
  );
}
