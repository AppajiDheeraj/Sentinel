import { blue, Dash, ink, navy, onWall, pale, Scene, Shadow, Slab, soft } from "./iso";

/* Mandate: paper sheets filed into two labelled folders. */
function Mandate() {
  const sheet = (x: number, y: number, rows: number) => (
    <g transform={onWall(x, y)}>
      <rect width={58} height={86} rx={4} fill="#fff" stroke={soft} strokeWidth={1.2} />
      {Array.from({ length: rows }, (_, i) => (
        <rect key={i} x={9} y={14 + i * 10} width={i % 3 === 2 ? 26 : 40} height={2.5} rx={1} fill={soft} />
      ))}
    </g>
  );
  const folder = (x: number, y: number, label: string, fill: string) => (
    <g className="lift">
      <g transform={onWall(x, y)}>
        <path d="M0 14q0-8 8-8h30l12 12h62q8 0 8 8v60q0 8-8 8H8q-8 0-8-8z" fill={soft} stroke={ink} strokeWidth={1.2} />
        <rect x={6} y={30} width={120} height={70} rx={8} fill={pale} stroke={ink} strokeWidth={1.2} />
        <rect x={24} y={52} width={82} height={24} rx={12} fill={fill} />
        <text x={65} y={68.5} textAnchor="middle" fill="#fff" fontSize={13}>{label}</text>
      </g>
    </g>
  );
  return (
    <Scene width={360} height={250}>
      {sheet(76, 92, 6)}
      {sheet(122, 72, 7)}
      {folder(50, 164, "Payees", "#8fabf5")}
      {sheet(186, 100, 6)}
      {sheet(232, 76, 4)}
      {folder(178, 178, "Limits", blue)}
    </Scene>
  );
}

/* Negotiation: your agent in the middle of a dashed route between three seller tiles. */
function Negotiation() {
  return (
    <Scene width={360} height={250}>
      <Dash d="M96 164C150 214 190 222 236 196M286 176C330 150 320 112 270 92" />
      <Shadow x={214} y={90} size={92} />
      <Slab x={214} y={66} size={88} h={14} />
      <image href="/sentinel-cloud.png" x={186} y={38} width={56} height={56} />
      <Shadow x={104} y={176} size={92} />
      <g className="lift">
        <Slab x={104} y={148} size={88} h={14}>
          <circle r={20} fill="#f28a2a" />
          <path d="M0-9l3 9M9-10l3 9" stroke="#fff" strokeWidth={3} strokeLinecap="round" />
        </Slab>
      </g>
      <path d="M104 92v40" stroke={ink} strokeWidth={1.2} strokeDasharray="3 4" />
      <ellipse cx={104} cy={90} rx={13} ry={9} fill="var(--coral)" />
      <text x={104} y={94} textAnchor="middle" fill="#fff" fontSize={11} fontWeight={700}>0.86</text>
      <Slab x={262} y={182} size={66} h={12}>
        <path d="M0-19L19 14h-38z" fill="#e052b0" />
      </Slab>
    </Scene>
  );
}

/* Checks: a coin stack beside a standing chart of the three demo quotes against the 0.80 USDC cap. */
function Checks() {
  const quotes = [{ v: 76 }, { v: 86, over: true }, { v: 60 }];
  return (
    <Scene width={360} height={250}>
      {[0, 1].map((i) => (
        <g key={i} transform={onWall(162 + i * 22, 100 - i * 22)}>
          <rect width={140} height={112} rx={6} fill="#fff" stroke={soft} strokeWidth={1.2} opacity={i ? 0.6 : 1} />
        </g>
      ))}
      <g transform={onWall(128, 138)}>
        <rect width={160} height={120} rx={6} fill="#f6f8ff" stroke={ink} strokeWidth={1.2} />
        <path d="M0 18h160" stroke={soft} />
        {[10, 19, 28].map((x) => <circle key={x} cx={x} cy={9} r={2.5} fill={soft} />)}
        {quotes.map(({ v, over }, i) => (
          <g key={v}>
            <rect x={28 + i * 40} y={112 - v * 0.9} width={22} height={v * 0.9} rx={3} fill={over ? "var(--coral)" : soft} />
            <text x={39 + i * 40} y={106 - v * 0.9} textAnchor="middle" fontSize={10} fill={over ? "var(--coral)" : ink}>{(v / 100).toFixed(2)}</text>
          </g>
        ))}
        <path d="M10 40h140" stroke={navy} strokeWidth={1.4} strokeDasharray="5 4" />
        <text x={150} y={34} textAnchor="end" fontSize={9} fill={navy}>cap 0.80</text>
      </g>
      <Shadow x={72} y={206} size={90} />
      <Slab x={72} y={192} size={70} h={14} />
      <Slab x={72} y={172} size={70} h={14} />
      <g className="lift">
        <Slab x={72} y={148} size={70} h={14} tone="navy">
          <path d="M-10 8L3 9L0-18" fill="none" stroke="#fff" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
        </Slab>
      </g>
    </Scene>
  );
}

/* Approvals: a floor of tiles; most decisions pass by, the navy one waits for you. */
function Approvals() {
  const pin = (x: number, y: number, fill: string) => (
    <g>
      <path d={`M${x} ${y - 8}V${y - 34}`} stroke={ink} strokeWidth={1.2} strokeDasharray="3 4" />
      <circle cx={x} cy={y - 58} r={7} fill={fill} />
      <path d={`M${x - 11} ${y - 36}q0-14 11-14t11 14z`} fill={fill} />
    </g>
  );
  return (
    <Scene width={540} height={250}>
      <Dash d="M0 62L330 252M130 24L540 260" />
      <Slab x={110} y={108} size={54} h={10} tone="blue" />
      <Slab x={208} y={108} size={54} h={10} />
      <Slab x={112} y={170} size={54} h={10} />
      <Slab x={188} y={152} size={54} h={10} />
      <Slab x={192} y={214} size={54} h={10} tone="blue" />
      <Slab x={278} y={200} size={54} h={10} />
      <Slab x={390} y={200} size={54} h={10} />
      <g className="lift">
        <Slab x={306} y={142} size={58} h={12} tone="navy" />
        {pin(306, 138, navy)}
      </g>
      {pin(110, 104, soft)}
      {pin(188, 148, blue)}
    </Scene>
  );
}

/* Two clients, one thread: an open laptop with the approval prompt and two floating message tiles. */
function Clients() {
  return (
    <Scene width={540} height={250}>
      <Shadow x={330} y={214} size={170} />
      {/* screen stands on the hinge line (240,196)-(396,106) */}
      <g transform={onWall(240, 92)}>
        <rect width={180} height={104} rx={9} fill="#fff" stroke={ink} strokeWidth={1.4} />
        <circle cx={90} cy={8} r={2} fill={ink} />
        <text x={90} y={50} textAnchor="middle" fontSize={20} fill={navy}>Approve 0.86?</text>
        <rect x={34} y={66} width={52} height={20} rx={10} fill={blue} />
        <rect x={94} y={66} width={52} height={20} rx={10} fill={pale} />
      </g>
      {/* keyboard deck */}
      <path d="M240 196L396 106L454 140L298 230Z" fill="#fff" stroke={ink} strokeWidth={1.4} />
      <path d="M240 196v9l58 34l156-90v-9L298 230z" fill={pale} stroke={ink} strokeWidth={1.2} />
      <path d="M260 196L386 123L417 141L291 214Z" fill={pale} />
      <path d="M322 209l30-17l18 10l-30 17z" fill="#fff" stroke={soft} />
      <g className="lift">
        <g transform={onWall(108, 122)}>
          <rect width={66} height={66} rx={12} fill="#fff" stroke={soft} strokeWidth={1.2} />
          <path d="M24 16l-5 34M45 16l-5 34M15 27h36M13 40h36" stroke={blue} strokeWidth={4} strokeLinecap="round" />
        </g>
      </g>
      <g className="lift">
        <g transform={onWall(178, 70)}>
          <rect width={60} height={58} rx={12} fill="#fff" stroke={soft} strokeWidth={1.2} />
          <path d="M14 16h32v20H28l-10 9v-9h-4z" fill={navy} />
        </g>
      </g>
      <Dash d="M140 140C160 180 190 196 240 196" />
    </Scene>
  );
}

const cells = [
  { id: "mandates", title: "Mandates you set", text: "Choose who can be paid, how much per payment, how many times and until when.", art: <Mandate /> },
  { id: "negotiation", title: "Seller negotiation", text: "Your agent trades offers with eligible vendors over A2A and compares the terms.", art: <Negotiation /> },
  { id: "checks", title: "Contract checks", text: "The contract refuses any payment outside your mandate, whoever approved it.", art: <Checks /> },
  { id: "approvals", title: "Your approval", text: "Quotes above your automatic limit wait for you before anything moves forward.", art: <Approvals /> },
  { id: "clients", title: "Slack and dashboard", text: "Start a task in either one. Both show the same thread, offers and verdict.", art: <Clients /> },
];

export function Bento() {
  return (
    <section className="bento" aria-labelledby="bento-title">
      <h2 id="bento-title">
        What your agents can do{" "}
        <br />
        inside your <span>mandate.</span>
      </h2>
      <ul>
        {cells.map(({ id, title, text, art }) => (
          <li key={id} id={id}>
            <h3>{title}</h3>
            <p>{text}</p>
            {art}
          </li>
        ))}
      </ul>
    </section>
  );
}
