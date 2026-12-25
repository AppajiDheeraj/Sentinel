export const repo = "https://github.com/AppajiDheeraj/Sentinel";

export type NavLink = { label: string; href: string; tag?: string };

export const product: NavLink[] = [
  { label: "Mandates", href: "/#mandates" },
  { label: "Negotiation", href: "/#negotiation" },
  { label: "Payment checks", href: "/#checks", tag: "On-chain" },
  { label: "Agent wallet", href: "/wallet" },
  { label: "Sell on Sentinel", href: "/vendors/register" },
];

export const explore: NavLink[] = [
  { label: "Rob Sentinel", href: "/rob", tag: "Try it" },
  { label: "Live demo", href: "/dashboard" },
  { label: "FAQ", href: "/#faq" },
  { label: "Smart contract", href: `${repo}/blob/main/contracts/SentinelMandate.sol` },
  { label: "Pitch deck", href: `${repo}/blob/main/docs/Ash_Sentinel.pdf` },
];

export const project: NavLink[] = [
  { label: "GitHub", href: repo },
  { label: "Run locally", href: `${repo}#run-locally` },
  { label: "Incident notes", href: `${repo}/blob/main/docs/incident.md` },
];
