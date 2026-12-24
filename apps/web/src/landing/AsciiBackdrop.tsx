const field = Array.from({ length: 46 }, (_, row) => Array.from({ length: 156 }, (_, column) => {
  const x = (column - 78) / 2;
  const y = row - 22;
  const distance = Math.hypot(x, y);
  const angle = Math.atan2(y, x);
  const wave = Math.sin(distance * 0.55 + Math.cos(angle * 6) * 2);
  return distance > 41 || wave < -0.2 ? " " : ".:+*#"[Math.min(4, Math.floor((wave + 0.2) * 4))];
}).join("")).join("\n");

export function AsciiBackdrop() {
  return <pre className="ascii-backdrop" aria-hidden="true">{field}</pre>;
}
