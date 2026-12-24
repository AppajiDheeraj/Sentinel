<h1 align="center">
  <img src="docs/sentinel-banner.png" width="1676" alt="Sentinel with Planner, Scout, Negotiator, Guardian, and Verifier">
</h1>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-App_Router-000000?style=for-the-badge&logo=nextdotjs" alt="Next.js App Router">
  <img src="https://img.shields.io/badge/Slack-Chat_SDK-4A154B?style=for-the-badge&logo=slack" alt="Slack Chat SDK">
  <img src="https://img.shields.io/badge/Google-Gemini-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Google Gemini">
  <img src="https://img.shields.io/badge/MockUSDC-Base_Sepolia-2775CA?style=for-the-badge&logo=usdcoin&logoColor=white" alt="Base Sepolia MockUSDC">
</p>

<p align="center">Plan purchases in Slack, review vendor quotes, and test them against a spending mandate.</p>

[Run locally](#run-locally) · [Connect a wallet](#connect-a-wallet) · [Manual test](#manual-base-sepolia-test) · [Pitch deck](docs/Ash_Sentinel.pdf) · [Slack demo capture](docs/demo/slack-flow.mp4)

Sentinel is a ChainShift hackathon project. Give it a purchasing task and set how much trust you require from vendors, the budget, tier caps, payment count and expiry. The six buyer roles plan the purchase, negotiate with selected demo sellers, and check the agreed offer. The owner reviews offers above the automatic limit.

With live mode enabled the owner creates a funded mandate, the server agent pays eligible sellers, and vendors mint delivery NFTs for owner review. By default payments are simulated. Slack and the dashboard share task state through Redis.

## Architecture

```mermaid
flowchart LR
    Web["Next.js dashboard"] --> Requests["Shared task and request API"]
    Slack["Slack Home, threads and DMs"] --> Requests
    Requests <--> Redis["Redis task state"]
    Requests --> Router["Sentinel · Gemini router"]
    Router --> Workflow["Workflow SDK"]
    Requests -->|Explicit quote| Workflow
    Workflow --> Plan["Planner + Scout"]
    Plan --> Review["Negotiator + Guardian"]
    Review <-->|A2A| Sellers["Electronics sellers"]
    Review -->|Above automatic limit| Owner{"Owner decision"}
    Review -->|Within automatic limit| Limits["Recheck task limits"]
    Owner -->|Approve| Limits
    Owner -->|Reject or expire| Receipt["Payment result in web and Slack"]
    Limits -->|Within task limits| Contract["SentinelMandate.checkPayment and pay"]
    Limits -->|Outside task limits| Verifier
    Contract --> Verifier["Verifier"]
    Verifier --> Receipt
```

The dashboard and Slack read the same wallet-scoped task. When Slack is linked, the task opens in a private Sentinel conversation. The automatic catalog flow uses deterministic buyer and seller rules. The AI SDK runs Gemini for the existing conversational workflow. The Workflow SDK holds the approval open, and the [contract](contracts/SentinelMandate.sol) enforces agent identity, vendor eligibility, shared budget, tier caps, count and expiry. Model output is advisory. The model receives no wallet key or approval hook.

| Agent | What to look for |
| --- | --- |
| Sentinel | The cloud avatar and the reply to a natural-language plan request. Explicit `quote` commands go straight to quote review. |
| Planner | A purchasing plan that uses the task's limits. |
| Scout | A note based on the verified active registry vendors, read through an AI SDK tool. |
| Negotiator | An assessment of the supplied quote and a counteroffer if justified. |
| Guardian | Risks involving the receiving wallet, seller claims or limits. |
| Verifier | A summary of the observed result after approval, including a refusal or an unavailable simulation. |

## Run locally

From the repository root, use Node.js 24 and npm 12.

```sh
npm ci
cp -n apps/web/.env.example apps/web/.env
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). If another app owns port 3000, use `npm run dev --workspace @sentinel/web -- --hostname 127.0.0.1 --port 3100` and open [127.0.0.1:3100](http://127.0.0.1:3100). Use `npm run build` to check the production build. Choose **Connect wallet** on the landing page, switch to Base Sepolia, and sign the Sentinel sign-in message. Redis stores sign-in sessions and each wallet’s task history.

### Set up Slack, Redis and Gemini

1. Start Redis. For local development, `docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine` works with `REDIS_URL=redis://127.0.0.1:6379`.
2. Give the app a public HTTPS URL through a tunnel or deployment. Set `SENTINEL_PUBLIC_URL` to that base URL. Replace both webhook placeholders in the [Slack app manifest](docs/slack-app.yaml) with the public `/api/webhooks/slack` URL.
3. In [Slack app settings](https://api.slack.com/apps), create an app from the manifest. If Slack requires webhook verification before installation, omit `event_subscriptions` and `interactivity` during creation. Enable them after the app is running and subscribe to `app_mention`, `app_home_opened`, and `message.im`. For an existing Slack installation, update the manifest and reinstall so the bot receives private thread replies.
4. Install the app. Set `SLACK_BOT_TOKEN` from **OAuth & Permissions** and `SLACK_SIGNING_SECRET` from **Basic Information**. For earlier demo tasks, keep `SLACK_OWNER_USER_ID` and `SLACK_CHANNEL_ID` set to their original values. For a fresh installation those variables are optional.
5. In the Slack app's **Basic Information → Display Information**, upload [the same cloud logo](apps/web/public/sentinel-cloud.png) as the app icon.
6. Add `GOOGLE_GENERATIVE_AI_API_KEY` from [Google AI Studio](https://aistudio.google.com/apikey). `GEMINI_SYSTEM_1_MODEL` and `GEMINI_SYSTEM_2_MODEL` override the defaults for routing and specialist responses. Restart or redeploy after setting the variables.

### Connect a wallet

Sign in with an injected browser wallet on Base Sepolia (84532). Sign in again with a different wallet to switch accounts. To use Slack, open the app’s Home tab, choose **Link wallet**, and confirm the link from the private message. **Set up a task** opens the dashboard’s signing form in live mode. A linked account receives new task threads and approval messages in its Sentinel DM.

The first sign-in creates a dedicated agent wallet for the account. Configure `SENTINEL_AGENT_KEY_ENCRYPTION_KEY` with 32 random bytes in hex (`openssl rand -hex 32`) and keep it stable across deployments, because stored agent keys cannot be read without it. If the key is missing, sign-in still works and tasks use the configured demo agent. When a dedicated agent is low on gas, creating a task first asks the owner wallet to send it a little Base Sepolia ETH. **Wallet setup** shows the agent address, and offers **Create** or **Connect agent wallet** to accounts that have none. The owner wallet holds MockUSDC and signs mandates.

### Contracts and configuration

For a fresh deployment, deploy MockUSDC and VendorRegistry(curator), then SentinelMandate(token, registry), then DeliveryReceipt(mandate, registry, negativeDelaySeconds). The curator must set the receipt contract as the registry reviewer and register the vendor-card wallets and names with their starting tiers. This is external deployment setup. The app never sends admin transactions.

In apps/web/.env set SENTINEL_CHAIN_ID=84532, SENTINEL_RPC_URL=https://sepolia.base.org or another Base Sepolia RPC, and SENTINEL_TOKEN_ADDRESS, SENTINEL_REGISTRY_ADDRESS, SENTINEL_MANDATE_ADDRESS and SENTINEL_RECEIPT_ADDRESS to the respective deployments. For the optional shared demo agent, set SENTINEL_AGENT_PRIVATE_KEY. Set a single-line JSON object SENTINEL_VENDOR_KEYS keyed by the exact vendor names. Keep these server-only. The public agent address is derived. Only simulation uses an optional SENTINEL_MANDATE_ID. Leave SENTINEL_AGENT_ADDRESS blank. Use SENTINEL_A2A_URL for the app origin if loopback is inaccessible.

SENTINEL_LIVE_PAYMENTS=false is the default. Simulations call pay with eth_call against an existing mandate. No tokens move. Set it to true and restart only for testnet transactions. Live mandates are signed in the dashboard. The owner funds escrow at creation and signs reviews. The server agent signs payments. Delivery is a demo fulfillment step immediately after confirmation, signed by the paid vendor. SENTINEL_BAD_VENDOR defaults to Vendor 4, which skips minting. Set it to none for normal fulfillment by all sellers.

Run `node --env-file=apps/web/.env scripts/check-vendors.mjs` from the root for a read-only registry and proof check. Only active vendors matching a local catalog and verified proof can negotiate. The registry determines current tiers. The contract applies a per-payment cap for that tier, a shared total budget, count and expiry. Zero disables Tier 1. A negative review hides a vendor once the registry's demotion threshold is reached.

### Manual Base Sepolia test

1. Configure Slack and Redis as above. Fund the owner with at least 5.65 MockUSDC and give the owner, agent and delivering vendors Base Sepolia ETH for gas. The owner and agent must differ. Start with Vendor 1 at Tier 1 and Vendors 2-4 at Tier 2. Set `SENTINEL_LIVE_PAYMENTS=true` and `SENTINEL_BAD_VENDOR=Vendor 4` and run `npm run dev`.
2. Sign in, open New task, connect the owner, and confirm 84532. Enter `Buy 10 wireless mice`, budget 1.00, Tier 2 cap 0.75, Tier 1 cap 0.80, count 1, hours 24. Leave automatic approval blank. Create task on-chain. Confirm allowance if requested, then creation. Verify the creation link and mandate ID.
3. Negotiation starts automatically. Inspect Guardian for Vendor 3's swapped wallet and VendorNotEligible simulation. Approve only Vendor 1 at 0.76 USDC. Check the Paid transaction and payment ID, then the mint transaction and buyer NFT in Receipts. Choose Delivered properly and confirm with the same wallet. Verify Tier 2 and one additional positive in Vendors.
4. Create `Buy 20 USB-C hubs` with budget 4.00, Tier 2 cap 4.00, Tier 1 disabled, count 1, hours 24. Only Vendor 4 has stock. Approve 3.64 USDC. Verify the confirmed payment and **NFT skipped** status. Wait for the negativeDelay countdown and sign Not received. With threshold 1 the payment shows Tier 0 and the vendor disappears.
5. To isolate the attack, create `Buy 10 wireless mice` with budget 0.65, both caps 0.65, count 1 and hours 1. Only the swapped 0.60 USDC offer fits. Verify the refusal and no Paid event. The probe never broadcasts. Escrow remains in the mandate until spent or refunded through the contract.

Never resend a payment with uncertain broadcast status. Check BaseScan and the agent history first. Redis keeps a reservation for each run beyond the maximum mandate lifetime.
