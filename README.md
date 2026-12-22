<h1 align="center">
  <img src="docs/sentinel-banner.png" width="1676" alt="Sentinel with Planner, Scout, Negotiator, Guardian, and Verifier">
</h1>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-App_Router-000000?style=for-the-badge&logo=nextdotjs" alt="Next.js App Router">
  <img src="https://img.shields.io/badge/Slack-Chat_SDK-4A154B?style=for-the-badge&logo=slack" alt="Slack Chat SDK">
  <img src="https://img.shields.io/badge/Google-Gemini-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Google Gemini">
  <img src="https://img.shields.io/badge/USDC-Simulation-2775CA?style=for-the-badge&logo=usdcoin&logoColor=white" alt="USDC simulation">
</p>

<p align="center">Plan purchases in Slack, review vendor quotes, and test them against a spending mandate.</p>

[Run locally](#run-locally) · [Connect a wallet](#connect-a-wallet) · [Record the demo](#record-the-demo) · [Pitch deck](docs/Ash_Sentinel.pdf)

Sentinel is a ChainShift hackathon project. Give it a purchasing task and set how much trust you require from vendors, the budgets, cap, payment count and expiry. The six buyer roles plan the purchase, negotiate with selected demo sellers, and check the agreed offer. The owner reviews offers above the automatic limit.

An eligible offer in this demo calls the existing mandate contract in simulation mode. Each receipt records the result and **0 USDC moved**. A simulated payment consumes zero payment slots.

## What you can do

- Create, edit and search tasks in the dashboard. In Slack, use the Sentinel Home tab to set up tasks and revisit recent threads.
- See the four demo vendors and their trust tiers on the **Vendors** page. You can demote a vendor there or from a task. Reviews move vendors up or down, as a stand-in until the scoring algorithm (built separately) is connected.
- Get an NFT receipt for each approved order, in the task chat and on the **Receipts** page. Mint it, flip it and leave a star review. Minting is simulated; `apps/web/src/server/mint.ts` is where the real mint plugs in.
- Review one conversation per task. Dashboard messages are mirrored into its Slack thread, and Slack replies to Sentinel appear in the dashboard.
- Open **Task details → Crew** to see all six roles. Expand **Consulted** under a plan or quote to read the specialists' individual notes.
- Approve or reject the same proposal from the dashboard or the owner's private Slack DM. The first decision wins. Proposals expire within 30 minutes or when the task expires, whichever comes first.
- Inspect the quote amount, vendor, receiving wallet and spending limits on the payment card. After approval, see the contract result or the reason Sentinel stopped before the call.
- Open **Wallet setup** to connect a browser wallet and view its public address.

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
    Owner -->|Reject or expire| Receipt["Receipt in web and Slack"]
    Limits -->|Within task limits| Contract["SentinelMandate.pay via eth_call"]
    Limits -->|Outside task limits| Verifier
    Contract --> Verifier["Verifier"]
    Verifier --> Receipt
```

The dashboard and Slack share a task ID built from the Slack thread. The automatic catalog flow uses deterministic buyer and seller rules. The AI SDK runs Gemini for the existing conversational workflow. The Workflow SDK holds the approval open, and the [contract](contracts/SentinelMandate.sol) enforces the allowed sender and payees, budget, cap, count and expiry on simulated calls. Model output is advisory. The model receives no wallet key or approval hook.

| Agent | What to look for |
| --- | --- |
| Sentinel | The cloud avatar and the reply to a natural-language plan request. Explicit `quote` commands go straight to quote review. |
| Planner | A purchasing plan that uses the task's limits. |
| Scout | A note based on the owner-approved vendor list, read through an AI SDK tool. |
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

Open [localhost:3000](http://localhost:3000). If another app owns port 3000, use `npm run dev --workspace @sentinel/web -- --hostname 127.0.0.1 --port 3100` and open [127.0.0.1:3100](http://127.0.0.1:3100). Use `npm run build` to check the production build. The wallet page opens without a passcode. To sign in to the dashboard, set `SENTINEL_DASHBOARD_PASSWORD` in `apps/web/.env` and restart the app.

### Set up Slack, Redis and Gemini

1. Start Redis. For local development, `docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine` works with `REDIS_URL=redis://127.0.0.1:6379`.
2. Give the app a public HTTPS URL through a tunnel or deployment. Set `SENTINEL_PUBLIC_URL` to that base URL. Replace both webhook placeholders in the [Slack app manifest](docs/slack-app.yaml) with the public `/api/webhooks/slack` URL.
3. In [Slack app settings](https://api.slack.com/apps), create an app from the manifest. If Slack requires webhook verification before installation, omit `event_subscriptions` and `interactivity` during creation. Enable them after the app is running and subscribe to `app_mention` and `app_home_opened`.
4. Install the app. Set `SLACK_BOT_TOKEN` from **OAuth & Permissions** and `SLACK_SIGNING_SECRET` from **Basic Information**. Set `SLACK_OWNER_USER_ID` to the demo owner's Slack member ID and `SLACK_CHANNEL_ID` to the demo channel ID. Invite the bot with `/invite @Sentinel`.
5. In the Slack app's **Basic Information → Display Information**, upload [the same cloud logo](apps/web/public/sentinel-cloud.png) as the app icon.
6. Add `GOOGLE_GENERATIVE_AI_API_KEY` from [Google AI Studio](https://aistudio.google.com/apikey). `GEMINI_SYSTEM_1_MODEL` and `GEMINI_SYSTEM_2_MODEL` override the defaults for routing and specialist responses. Restart or redeploy after setting the variables.

### Connect a wallet

Open [Wallet setup](http://localhost:3000/wallet) from the sign-in page or the dashboard sidebar. In a browser with an Ethereum extension such as MetaMask, select **Connect wallet**, choose the account in your extension and approve access. Sentinel displays the public address. The browser prompt grants address access only.

For the **agent's testnet identity**, get the deployed contract address, existing mandate ID, and authorized agent's public address from the contract deployer. Use an RPC URL for that deployment's network, for example Base Sepolia, and set these server variables:

| Variable | Value |
| --- | --- |
| `SENTINEL_RPC_URL` | RPC endpoint for the contract's testnet |
| `SENTINEL_MANDATE_ADDRESS` | Deployed `SentinelMandate` address |
| `SENTINEL_MANDATE_ID` | Default existing mandate ID. A task may override it. |
| `SENTINEL_AGENT_ADDRESS` | Public address recorded as the agent on that mandate |

The contract owner sets the authorized agent when creating a mandate. The server uses that address as the sender for `eth_call`, which requires no key. Task setup stores the task's settings in Slack-backed state. Creating or updating a blockchain mandate is done separately by the contract owner.

### Find the testnet mandate ID

1. Ask the mandate owner for the successful transaction hash from `createMandate` or `createMandateWithPermit`. If you only have the contract address, open it in the explorer on the deployment's network, then find the successful creation call from the mandate owner's wallet.
2. For Base Sepolia, open the transaction on [Base Sepolia BaseScan](https://sepolia.basescan.org/). Select **Logs** and find the `MandateCreated` event emitted by your `SentinelMandate` contract.
3. Copy the event's `id` in decimal. In a raw log, `id` is `topics[1]`. For example, run `node -p 'BigInt(process.argv[1]).toString()' 0x07` to convert a topic ending in `07` to `7`.
4. Set `SENTINEL_MANDATE_ADDRESS` to the event's emitting contract and `SENTINEL_AGENT_ADDRESS` to the mandate's current agent. If the contract is verified in the explorer, use **Contract → Read Contract → getMandate** with that ID to confirm the current agent, expiry and limits. Use `getPayees` to confirm the vendor address.
5. Set `SENTINEL_RPC_URL` for that testnet, then put the decimal ID in the dashboard's **Testnet mandate ID** field or set `SENTINEL_MANDATE_ID` as the server default. Restart Sentinel after changing environment variables.

The ID is assigned only when the mandate creation transaction succeeds and is scoped to its contract deployment. If there's no successful creation transaction for your mandate yet, the contract owner needs to create it with the deployment's test token first.

## Record the A2A purchasing demo

Run the app with Slack, Redis, and the dashboard passcode configured. For contract verdicts, configure a funded demo mandate on Base Sepolia using only test funds. Use an 80 USDC on-chain cap, a budget of at least 100 USDC, at least one remaining payment, and the dummy seller wallets listed below. Leave the redirected wallet ending in `4444` off the mandate. An isolated local EVM on chain ID 31337 also works. Set `SENTINEL_A2A_URL` to the app origin if the workflow cannot reach the app at `127.0.0.1:$PORT`.

### Vendor tiers

| Tier | Meaning | Orders |
| --- | --- | --- |
| 2 | Trusted | Spends the task's Tier 2 budget and is preferred over Tier 1 |
| 1 | Unproven, every vendor's starting tier | Spends the Tier 1 budget, if the task allows Tier 1 |
| 0 | Malicious | Never receives an order |

Tiers are checked again when a payment executes, so demoting a vendor blocks a pending approval. The app enforces tiers and tier budgets. The mandate contract still enforces payees, cap, count and expiry.

On the dashboard choose **New task**, enter `Buy 10 wireless mice. You can spend up to 80 USDC automatically.`, and keep **Also buy from Tier 1 vendors** ticked, with the Tier 2 budget at **100**, the Tier 1 budget at **80** and the max per payment at **100 USDC**. The automatic limit comes from the request or the **Automatic simulation limit** field. Add an optional delivery deadline as `by Friday` or `by YYYY-MM-DD`. Saving the task starts negotiation with every eligible vendor.

| Vendor | Demo payee | Offer for 10 mice |
| --- | --- | --- |
| Vendor 1 | `0x1111111111111111111111111111111111111111` | 76 USDC |
| Vendor 2 | `0x2222222222222222222222222222222222222222` | 86 USDC. Over the 80 USDC Tier 1 budget, so it needs Tier 2 (from good reviews) to see the contract cap refuse it. |
| Vendor 3 | `0x3333333333333333333333333333333333333333` | 60 USDC with an out-of-mandate payout address. Guardian flags it. |
| Vendor 4 | `0x5555555555555555555555555555555555555555` | 82 USDC |

Add all four vendor wallets to the demo mandate.

Open **A2A conversation** on the offer for the exchanged messages. **Task details → Vendors** links to each Agent Card. The [A2A directory](http://localhost:3000/api/a2a) links to all ten cards. The dashboard and Slack thread show the same outcome. Each Slack run has one activity reply containing the seller negotiation and the crew assessments, with a mascot beside each speaker. Slack loads the mascots from the public HTTPS origin in `SENTINEL_PUBLIC_URL`. Above the automatic limit, the owner can answer in either the dashboard or the private Slack approval message.

The app uses `eth_call` and reports 0 USDC moved in every simulation. A passing simulation leaves order confirmation and delivery pending. With no demo RPC or mandate configured the contract verdict reads **Simulation unavailable**.

[Slide-ready incident copy](docs/incident.md) accompanies the existing PDF pitch. The cloud and specialist avatars come from [Bloub](https://bloub.vercel.app/).
