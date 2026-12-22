# Vendor trust tiers and NFT receipts

## Intent
Show that Sentinel can handle several vendors with different credibility. Scoring is owned by another team; minting by a teammate. This work is the UI and the rules around them.

## Scope
- Four fixed demo vendors (Vendor 1-4). No adding or editing.
- Tier 2 trusted, Tier 1 unproven (default), Tier 0 malicious (never ordered from).
- Per task: "Also buy from Tier 1 vendors" gives separate Tier 2 and Tier 1 budgets, otherwise one Tier 2 budget.
- A receipt per approved order, in the task chat, with simulated minting, a star review and demote. An order without a receipt offers demote.
- Out of scope: scoring algorithm, smart contract changes, real minting, landing page.

## Approaches
- Receipt card with simulated mint (chosen): matches the simulated payments.
- Real testnet mint: needs a contract that is not ready yet.

## Decisions
- Stand-in scoring: 4-5 stars move a vendor up a tier, 1-2 move it down. There is no manual promote.
- Tiers and tier budgets are app rules; the contract does not know about them.
- Approved orders reduce the task's budget for that tier.
- A Tier 2 offer is preferred over a cheaper Tier 1 offer.
- An approved order gets a receipt even when the contract check is unavailable, and says so.

## Connection points
- Scoring: replace the star rule and `demoteVendor` (`apps/web/src/server/trust.ts`).
- Minting: replace `mintReceipt` (`apps/web/src/server/mint.ts`).
