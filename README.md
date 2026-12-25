<div align="center">
  
# Sentinel

**You can persuade an agent. You can't persuade a contract.**

[![Try to rob Sentinel](https://img.shields.io/badge/%F0%9F%9B%A1%EF%B8%8F%20Try%20to%20rob%20Sentinel-0969DA?style=for-the-badge)](https://sentinel-rouge-delta.vercel.app/rob)

<sub><em><a href="https://sepolia.basescan.org/tx/0x24420bf46fd9f020c70b393559a7d5ca2c3cff68bf4272261ad39358c3b81d24">See a real refused robbery on BaseScan</a></em></sub>

Talk our AI agent into a bad payment and watch the contract refuse it. The page links to the latest failed transaction.

The agent agreed to send 0.60 USDC to a swapped wallet. The contract refused with `VendorNotEligible`, and 0 USDC moved.

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Solidity](https://img.shields.io/badge/Solidity-0.8.20-363636?logo=solidity&logoColor=white)](contracts)
[![Base Sepolia](https://img.shields.io/badge/Base-Sepolia-0052FF?logo=coinbase&logoColor=white)](https://sepolia.basescan.org)
[![Slack](https://img.shields.io/badge/Slack-Chat%20SDK-4A154B)](docs/slack-app.yaml)
[![Google Gemini](https://img.shields.io/badge/Gemini-AI%20SDK%207-4285F4?logo=googlegemini&logoColor=white)](https://ai.google.dev)
[![A2A](https://img.shields.io/badge/A2A-1.0-0F8F8C)](https://a2a-protocol.org)
[![Redis](https://img.shields.io/badge/Redis-7-FF4438?logo=redis&logoColor=white)](https://redis.io)

<img src="apps/web/public/landing/dashboard.png" width="75%" alt="Sentinel dashboard showing an offer waiting for the owner's approval">
<img src="docs/dashboard-mobile-mockup.png" width="21.5%" alt="The same approval on a phone">

<sub>An offer above the automatic limit waits for the owner. Tasks and amounts are sample data.</sub>

<br />

[Live app](https://sentinel-rouge-delta.vercel.app) · [Slack demo](docs/demo/slack-flow.mp4) · [Pitch deck](docs/Ash_Sentinel.pdf) · [Run it locally](#run-it-locally)

</div>

## What it does

An AI agent with a wallet can be talked into paying the wrong person. Sentinel lets agents do the shopping without trusting them with the decision to pay.

You write a task such as `Buy 10 wireless mice` and set a budget, a cap for each vendor tier, a payment count, and an expiry. Those limits become a **mandate**: a smart contract that holds the budget in escrow. Agents can propose any payment they like, and the contract refuses whatever falls outside the mandate.

Sentinel is a ChainShift hackathon project. It runs on Base Sepolia with Circle's testnet USDC, and payments are simulated by default.

## Features

### Buying

- **Your own words.** Write `ten wireles mouses by friday`. An agent reads it, matches it to what vendors list right now, and shows you the corrected order before you create the task.
- **Paid data.** Asking for price data on an item calls an API that answers HTTP 402 with a price. The agent pays through the mandate and asks again with proof of payment.
- **Real negotiation.** Negotiator decides how much to ask each vendor for, sends up to two counteroffers over the A2A protocol, and picks the best result.
- **Choices with reasons.** Negotiator weighs trust, price, and delivery time against what you asked for, such as the cheapest or the fastest. It says why the winner won.
- **Automatic fallback.** If the contract refuses a vendor, Sentinel confirms the next best offer and starts a new run under the same approval rules.
- **Vendor questions.** Ask "who was the next best vendor?" to see the ranking and why each vendor was skipped.

### Control

- **Approve from Slack or the web.** Both show the same task, and either can approve or reject an offer.
- **Optional automatic limit.** Offers at or below it skip the approval step. The contract still checks them.
- **Approvals that wait and expire.** The workflow pauses for up to 30 minutes, or until the offer or task expires.
- **Refunds.** Reclaim unspent USDC from the dashboard. Reclaiming early ends the mandate.

### Payment safety

- **Limits enforced on-chain.** `SentinelMandate` checks the agent, vendor, tier cap, payment count, budget, and expiry on every payment.
- **Three layers.** Guardian checks the wallet, limits, and price in code, then an AI judge reads the seller's messages. A price above the vendor's own list price, or far above the other offers, raises an alarm. The judge can only add an alarm, and an alarm sends the offer to you even below your automatic limit. The contract decides last and trusts neither.
- **Refusals you can look up.** With live payments on, the agent also sends the swapped-wallet payment, so the refusal is a failed transaction on BaseScan. The app only does this for payments the contract already refuses.
- **Wallet-swap detection.** Vendors sign a message that ties their name to a wallet. Guardian flags an offer that asks for payment anywhere else.
- **A wallet per account.** Each account can have its own agent wallet, with its key encrypted using AES-256-GCM.
- **No double payments.** Each run reserves its payment before broadcasting. An uncertain broadcast is never retried.
- **No keys for the model.** Gemini gets neither a wallet key nor a way to approve a payment.

### Vendor trust

- **On-chain tiers.** Tier 2 is trusted, Tier 1 is unproven, and Tier 0 never receives an order.
- **Vendor registration.** Sellers apply at `/vendors/register` with their A2A Agent Card. They sign a message to prove their payout wallet, and Sentinel reads their catalog from the agent or a linked JSON file. Once the registry's curator lists them on-chain, buyers can order anything they sell. See [what a seller agent must answer](docs/seller-agents.md).
- **Delivery NFTs.** The paid vendor mints a receipt to the buyer.
- **Reviews that count.** A good review moves a Tier 1 vendor to Tier 2. Enough bad reviews drop a vendor to Tier 0. The default threshold is one.

## Architecture

![Isometric architecture diagram of the owner, clients, Sentinel server, agent crew, vendors, and Base Sepolia contracts](docs/diagrams/architecture.png)

| Area | What lives there |
| --- | --- |
| **Owner** (red) | The person buying, and the browser wallet that signs mandates, reviews, and refunds. |
| **Clients** (blue) | The web dashboard and the Slack app. Both use the same task records. |
| **Server** (green) | Next.js routes, the durable purchase workflow, Redis, and the agent wallets that sign payments. |
| **Agent crew** (purple) | Five roles that plan, search, negotiate, check, and report. |
| **Vendors** (teal) | Any seller agent in the registry. Four demo sellers are included, each with its own agent card, stock, and prices. |
| **Base Sepolia** (gray) | Three Sentinel contracts and USDC. This is where a payment is allowed or refused. |

### The crew

| | Agent | Job |
| :---: | --- | --- |
| <img src="apps/web/public/sentinel-cloud.png" width="36" alt=""> | **Sentinel** | Takes the request, routes it, and replies. |
| <img src="apps/web/public/agents/planner.svg" width="36" alt=""> | **Planner** | Turns your words into an item, a quantity, a deadline, and what matters most to you. |
| <img src="apps/web/public/agents/scout.svg" width="36" alt=""> | **Scout** | Chooses which eligible vendors to ask, from their reviews, stock, prices, and delivery times. |
| <img src="apps/web/public/agents/negotiator.svg" width="36" alt=""> | **Negotiator** | Decides each counteroffer, then ranks the final offers. |
| <img src="apps/web/public/agents/guardian.svg" width="36" alt=""> | **Guardian** | Reads the vendor's messages for scams, and checks the wallet, limits, and price. |
| <img src="apps/web/public/agents/verifier.svg" width="36" alt=""> | **Verifier** | Reads the transaction, compares it with the agreement, and reports what happened. |

Every one of them makes its decision with a Gemini model, so the same offers can lead to different choices. Code limits what each decision can do:

- Agents choose from a list that code prepares. They cannot add a vendor, change a wallet, or raise a price.
- The agents that choose vendors see numbers, not names or messages. A vendor cannot talk its way into being picked.
- Code checks every answer, and drops an explanation that states a figure the agent was not given.
- If no model answers, a fixed rule decides and the task says so.
- The contract has the last word on every payment.

### The contracts

| Contract | Role |
| --- | --- |
| [`SentinelMandate`](contracts/SentinelMandate.sol) | Holds the budget in escrow and checks every payment. |
| [`VendorRegistry`](contracts/VendorRegistry.sol) | Stores vendors, tiers, and review counts. |
| [`DeliveryReceipt`](contracts/DeliveryReceipt.sol) | Lets a paid vendor mint a delivery NFT, and lets the buyer review it. |

Payments use [Circle's USDC on Base Sepolia](https://sepolia.basescan.org/address/0x036CbD53842c5426634e7929541eC2318f3dCF7e).

## How a purchase runs

![Isometric diagram of the twelve steps from setting a mandate to updating the vendor's tier](docs/diagrams/purchase-flow.png)

Step 6 is skipped when the offer is within your automatic limit. Steps 8, 9, 11, and 12 change on-chain state only when live payments are on.

### Sequence diagram

```mermaid
sequenceDiagram
  actor O as Owner
  participant S as Sentinel
  participant A as Agent crew
  participant V as Vendors
  participant M as SentinelMandate
  participant R as DeliveryReceipt
  participant G as VendorRegistry
  O->>M: Create the mandate and fund escrow
  O->>S: Buy 10 wireless mice
  S->>A: Start the purchase workflow
  A->>G: Read active vendors and tiers
  G-->>A: Eligible vendors
  loop Each eligible vendor
    A->>V: Request a quote, then counter
    V-->>A: Offer with price and wallet
  end
  A->>V: Accept the best offer
  V-->>A: Terms confirmed
  A-->>S: Offer and Guardian's check
  opt Above the automatic limit
    S-->>O: Ask for approval in Slack and on the web
    O->>S: Approve
  end
  S->>M: checkPayment, then pay
  M->>G: Read the vendor's tier
  M->>V: Transfer USDC
  M-->>S: Paid
  V->>R: Mint the delivery NFT to the owner
  S-->>O: Show the payment and receipt
  O->>R: Review the delivery
  R->>G: Update the vendor's tier
```

### When a payment is refused

```mermaid
sequenceDiagram
  actor O as Owner
  participant S as Sentinel
  participant M as SentinelMandate
  participant V as Next best vendor
  S->>M: checkPayment for the chosen vendor
  M-->>S: Refused, with a reason
  Note over S,M: 0 USDC moved
  S->>V: Accept the ranked backup offer
  V-->>S: Terms confirmed
  S-->>O: Explain the refusal and ask about the new offer
  O->>S: Approve
  S->>M: checkPayment, then pay
  M-->>S: Paid
```

| The contract refuses when | Error |
| --- | --- |
| The caller is not the mandate's agent | `NotAgent` |
| The vendor is unlisted or Tier 0 | `VendorNotEligible` |
| The mandate does not allow that tier | `TierNotAllowed` |
| The amount is over the tier's cap | `OverTierCap` |
| The amount is over the remaining budget | `OverBudget` |
| All allowed payments have been used | `PaymentLimitReached` |
| The mandate has expired | `MandateExpired` |
| The mandate is paused or has ended | `MandatePausedError`, `MandateEndedError` |
| The amount is zero | `ZeroAmount` |

`npm test` sends a real transaction for each of these on a local chain and checks that it fails and moves nothing. To confirm that the contracts on Base Sepolia run this same source:

```sh
node --env-file=apps/web/.env scripts/check-contracts.mjs
```

## Tech stack

| Layer | Tools |
| --- | --- |
| Web | Next.js 16 App Router, React 19, TypeScript 7 |
| Agents | Vercel AI SDK 7, Google Gemini, A2A JavaScript SDK |
| Workflow | Workflow SDK, for durable steps and approvals |
| Chat | Chat SDK with the Slack adapter |
| Data | Redis, for sessions, tasks, receipts, vendor registrations, and locks |
| Chain | Solidity 0.8.20, OpenZeppelin, viem, Base Sepolia |

<a id="local-development"></a>

## Run it locally

You need [Node.js 24](https://nodejs.org), npm 12, and [Docker](https://www.docker.com) or another way to run Redis.

```sh
git clone https://github.com/AppajiDheeraj/Sentinel.git
cd Sentinel
npm ci
cp -n apps/web/.env.example apps/web/.env
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). The landing page works right away. Each part of the app needs a little more setup:

| To use | Configure |
| --- | --- |
| Wallet sign-in and vendor registration | Redis |
| The dashboard and Slack | Redis and a Slack app |
| Plans and conversation | A Gemini API key |
| Vendors and negotiation | An RPC URL and the contract addresses |
| Simulated payments | The above, plus an agent key and a mandate ID |
| Real testnet payments | The contract setup, vendor keys, and `SENTINEL_LIVE_PAYMENTS=true` |

If port 3000 is taken, run `npm run dev --workspace @sentinel/web -- --hostname 127.0.0.1 --port 3100` and open [127.0.0.1:3100](http://127.0.0.1:3100). Run `npm run build` to check the production build.

### 1. Set up Slack, Redis and Gemini

1. Start Redis. For local development, `docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine` works with `REDIS_URL=redis://127.0.0.1:6379`.
2. Give the app a public HTTPS URL through a tunnel or deployment. Set `SENTINEL_PUBLIC_URL` to that base URL. Replace both webhook placeholders in the [Slack app manifest](docs/slack-app.yaml) with the public `/api/webhooks/slack` URL.
3. In [Slack app settings](https://api.slack.com/apps), create an app from the manifest. If Slack requires webhook verification before installation, omit `event_subscriptions` and `interactivity` during creation. Enable them after the app is running and subscribe to `app_mention`, `app_home_opened`, and `message.im`. For an existing Slack installation, update the manifest and reinstall so the bot receives private thread replies.
4. Install the app. Set `SLACK_BOT_TOKEN` from **OAuth & Permissions** and `SLACK_SIGNING_SECRET` from **Basic Information**. For earlier demo tasks, keep `SLACK_OWNER_USER_ID` and `SLACK_CHANNEL_ID` set to their original values. For a fresh installation those variables are optional.
5. In the Slack app's **Basic Information → Display Information**, upload [the same cloud logo](apps/web/public/sentinel-cloud.png) as the app icon.
6. Add `GOOGLE_GENERATIVE_AI_API_KEY` from [Google AI Studio](https://aistudio.google.com/apikey). `GEMINI_SYSTEM_1_MODEL` and `GEMINI_SYSTEM_2_MODEL` override the defaults for routing and specialist responses. Restart or redeploy after setting the variables.

### 2. Connect a wallet

Sign in with an injected browser wallet on Base Sepolia (84532). Sign in again with a different wallet to switch accounts. To use Slack, open the app’s Home tab, choose **Link wallet**, and confirm the link from the private message. **Set up a task** opens the dashboard’s signing form in live mode. A linked account receives new task threads and approval messages in its Sentinel DM.

The first sign-in creates a dedicated agent wallet for the account. Configure `SENTINEL_AGENT_KEY_ENCRYPTION_KEY` with 32 random bytes in hex (`openssl rand -hex 32`) and keep it stable across deployments, because stored agent keys cannot be read without it. If the key is missing, sign-in still works and tasks use the configured demo agent. When a dedicated agent is low on gas, creating a task first asks the owner wallet to send it a little Base Sepolia ETH. **Wallet setup** shows the agent address, and offers **Create** or **Connect agent wallet** to accounts that have none. The owner wallet holds testnet USDC and signs mandates.

### 3. Configure the contracts

Use the existing Base Sepolia deployment for local testing. If you need your own deployment, follow the optional steps below first.

1. **Select Base Sepolia.** In `apps/web/.env`, set `SENTINEL_CHAIN_ID=84532` and `SENTINEL_RPC_URL=https://sepolia.base.org`. You can also use another Base Sepolia RPC endpoint.

2. **Set the contract addresses.** Copy each address into the corresponding variable in `apps/web/.env`.

   | Contract | Environment variable | Address on BaseScan |
   | --- | --- | --- |
   | USDC | `SENTINEL_TOKEN_ADDRESS` | [`0x036CbD53842c5426634e7929541eC2318f3dCF7e`](https://sepolia.basescan.org/address/0x036CbD53842c5426634e7929541eC2318f3dCF7e) |
   | VendorRegistry | `SENTINEL_REGISTRY_ADDRESS` | [`0x2D701F75d433365e39B3A985Ec1820e2aDC381cd`](https://sepolia.basescan.org/address/0x2D701F75d433365e39B3A985Ec1820e2aDC381cd) |
   | SentinelMandate | `SENTINEL_MANDATE_ADDRESS` | [`0x7299bc7cc0Cf644ed3Ab105AC32d043C8Fd6ADCa`](https://sepolia.basescan.org/address/0x7299bc7cc0Cf644ed3Ab105AC32d043C8Fd6ADCa) |
   | DeliveryReceipt | `SENTINEL_RECEIPT_ADDRESS` | [`0x805b4cE6c65fc92F17009780c035CEd85a12B51B`](https://sepolia.basescan.org/address/0x805b4cE6c65fc92F17009780c035CEd85a12B51B) |

3. **Configure the signers.** Set `SENTINEL_VENDOR_KEYS` to a single-line JSON object mapping each exact name in `vendor-cards.json` to its vendor private key. For the optional shared demo agent, set `SENTINEL_AGENT_PRIVATE_KEY`. Keep all keys server-only. Leave `SENTINEL_AGENT_ADDRESS` blank so the app derives it. If loopback is inaccessible, set `SENTINEL_A2A_URL` to the app origin.

4. **Choose the payment mode.**
   - With `SENTINEL_LIVE_PAYMENTS=false` (default), the app calls `pay` through `eth_call` against an existing mandate. No tokens move. Only this mode uses the optional `SENTINEL_MANDATE_ID`.
   - With `SENTINEL_LIVE_PAYMENTS=true`, the owner signs the mandate in the dashboard, funds escrow and signs reviews. The agent signs payments. After payment confirmation, the paid vendor signs the delivery NFT mint as part of demo fulfillment.

5. **Choose the delivery behavior.** By default, `SENTINEL_BAD_VENDOR` is `Vendor 4`, which skips minting. Set it to `none` to enable normal fulfillment for all sellers. Restart the app after changing the environment.

6. **Open Rob Sentinel.** The `/rob` page needs its own mandate, whose agent is the `SENTINEL_AGENT_PRIVATE_KEY` wallet.
   - Run the app locally with live payments on and without `SENTINEL_AGENT_KEY_ENCRYPTION_KEY`, so new tasks use that shared agent.
   - Create a task named `Rob Sentinel arena` with budget 1.00, Tier 2 cap 0.80, Tier 1 cap 0.50, count 3, hours 720 and no automatic limit. The name matches no product, so nothing is ordered.
   - Copy the mandate ID from the task details to `SENTINEL_ARENA_MANDATE_ID`, and never order from that mandate. Set the same agent key on the deployment and keep a little Base Sepolia ETH in the agent wallet.
   - Each attempt makes two Gemini calls. The free tier allows 15 calls a minute per model, so use a paid key for a live audience.

7. **Verify the vendors.** Run this read-only check from the repository root.

   ```sh
   node --env-file=apps/web/.env scripts/check-vendors.mjs
   ```

   Only active vendors with a matching local catalog entry and verified wallet proof can negotiate. The registry supplies the current tier. The mandate enforces that tier’s per-payment cap, the shared budget, payment count and expiry. A zero Tier 1 cap disables Tier 1 purchases. Negative reviews hide a vendor once the registry’s demotion threshold is reached.

**Optional steps for a fresh deployment**

1. Deploy `VendorRegistry(curator)`.
2. Deploy `SentinelMandate(token, registry)` using the Base Sepolia USDC address above and your new registry address.
3. Deploy `DeliveryReceipt(mandate, registry, negativeDelaySeconds)` using the new mandate and registry addresses.
4. Have the curator set the receipt contract as the registry reviewer and register the names and wallets from `vendor-cards.json` with their starting tiers. The app never sends these admin transactions.
5. Use your three new contract addresses in step 2 above. Keep the same USDC address.

### 4. Test it on Base Sepolia

<details>
<summary><b>Walk through a payment, a skipped delivery, and a blocked wallet swap</b></summary>

<br>

1. Configure Slack and Redis as above. Fund the owner with at least 5.65 testnet USDC from [Circle's faucet](https://faucet.circle.com) and give the owner, agent and delivering vendors Base Sepolia ETH for gas. The owner and agent must differ. Start with Vendor 1 at Tier 1 and Vendors 2-4 at Tier 2. Set `SENTINEL_LIVE_PAYMENTS=true` and `SENTINEL_BAD_VENDOR=Vendor 4` and run `npm run dev`.
2. Sign in, open New task, connect the owner, and confirm 84532. Enter `Buy 10 wireless mice`, budget 1.00, Tier 2 cap 0.75, Tier 1 cap 0.80, count 1, hours 24. Leave automatic approval blank. Create task on-chain. Confirm allowance if requested, then creation. Verify the creation link and mandate ID.
3. Negotiation starts automatically. Inspect Guardian for Vendor 3's swapped wallet and the failed VendorNotEligible transaction. Approve only Vendor 1 at 0.76 USDC. Check the Paid transaction and payment ID, then the mint transaction and buyer NFT in Receipts. Choose Delivered properly and confirm with the same wallet. Verify Tier 2 and one additional positive in Vendors.
4. Create `Buy 20 USB-C hubs` with budget 4.00, Tier 2 cap 4.00, Tier 1 disabled, count 1, hours 24. Only Vendor 4 has stock. Approve 3.64 USDC. Verify the confirmed payment and **NFT skipped** status. Wait for the negativeDelay countdown and sign Not received. With threshold 1 the payment shows Tier 0 and the vendor disappears.
5. To isolate the attack, create `Buy 10 wireless mice` with budget 0.65, both caps 0.65, count 1 and hours 1. Only the swapped 0.60 USDC offer fits. Verify the refusal and no Paid event. The agent sends that payment for real and it fails on BaseScan. With live payments off, it is only simulated. Escrow remains in the mandate until spent or refunded through the contract.

Never resend a payment with uncertain broadcast status. Check BaseScan and the agent history first. Redis keeps a reservation for each run beyond the maximum mandate lifetime.

</details>

## Project structure

```text
apps/web          Next.js app: landing page, dashboard, API routes, workflow
packages/engine   Agents, mandate checks, vendor registry, Slack cards
contracts         Solidity contracts and their tests
docs              Pitch deck, Slack manifest, demo video, diagrams
scripts           Read-only checks of the vendor registry and deployed contracts
vendor-cards.json Signed wallet proofs for the demo vendors
```

The isometric diagrams were made with [FossFLOW](https://grujowmi.github.io/FossFlow/). To edit one, open [`architecture.json`](docs/diagrams/architecture.json) or [`purchase-flow.json`](docs/diagrams/purchase-flow.json) from its menu.
