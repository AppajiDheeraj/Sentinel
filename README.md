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

Sentinel is a ChainShift hackathon project. Give it a purchasing task, add the vendors and receiving wallets you trust, and set the budget, cap, payment count and expiry. The six agents help you plan the purchase and evaluate the quote. You decide whether to approve it.

An approval in this demo calls the existing mandate contract in simulation mode. Each receipt records the result and **0 USDC moved**. A simulated payment consumes zero payment slots.

## What you can do

- Create, edit and search tasks in the dashboard. In Slack, use the Sentinel Home tab to set up tasks, manage vendors and revisit recent threads.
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
    Workflow -->|Plan| Plan["Planner + Scout"]
    Workflow -->|Quote| Review["Negotiator + Guardian"]
    Review --> Owner{"Owner decision"}
    Owner -->|Approve| Limits["Recheck task limits"]
    Owner -->|Reject or expire| Receipt["Receipt in web and Slack"]
    Limits -->|Within task limits| Contract["SentinelMandate.pay via eth_call"]
    Limits -->|Outside task limits| Verifier
    Contract --> Verifier["Verifier"]
    Verifier --> Receipt
```

The dashboard and Slack share a task ID built from the Slack thread. The AI SDK runs Gemini for routing and specialist responses. The Workflow SDK holds the approval open, and the [contract](contracts/SentinelMandate.sol) enforces the allowed sender and payees, budget, cap, count and expiry on simulated calls. Model output is advisory. The model receives no wallet key or approval hook.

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

## Record the demo

### 1. Sign in and create the task

1. Open the local dashboard. In **Owner passcode**, enter the value of `SENTINEL_DASHBOARD_PASSWORD` from `apps/web/.env`. Click **Sign in**.
2. Click **Set up a task** on the empty dashboard. If you already have tasks, click the square pencil icon (**New task**) at the top of the sidebar. On mobile, open **Task threads** first.
3. Fill in the form exactly as shown below. The sample wallet is only for the simulation walkthrough.

   | Field | Enter |
   | --- | --- |
   | Task | `Buy one USB-C hub for the demo laptop` |
   | Total budget (USDC) | `50` |
   | Max per payment | `15` |
   | Allowed payments | `3` |
   | Active for (hours) | `1` |
   | Testnet mandate ID | Leave blank for this walkthrough. |
   | Vendor name | `Demo Supply` |
   | Receiving wallet | `0x1111111111111111111111111111111111111111` |

4. Click **Create task**. The first vendor row is included when you submit. **Add vendor** opens another row if you need a second vendor.
5. Open **Task details** and confirm the budget is **50 USDC**, the per-payment cap is **15 USDC**, **Allowed payments** is **3**, and **Active until** is about one hour from now. Scroll down to **Crew** to see the six cards. Click **Open thread in Slack** to locate the matching task message.

### 2. Generate a plan

1. In **Message Sentinel**, enter `Plan this purchase using the approved vendors.` and press Enter.
2. Wait for the reply. Click **Consulted Planner and Scout** beneath it. Check that Planner addresses the 50 USDC budget and 15 USDC cap and that Scout mentions Demo Supply or the evidence still needed.
3. In Slack, look for the dashboard message and the **Plan ready** report in the new task thread.

### 3. Review and approve a quote

1. In the dashboard's **Message Sentinel** box, paste the following and press Enter. To send it from Slack instead, open the task's **thread**, select the `@Sentinel` mention from Slack's picker, then paste the same command after the mention.

   ```text
   quote 0x1111111111111111111111111111111111111111 10
   ```

2. In the dashboard, look for **Approve 10 USDC?** and **Approval needed**. Expand the breakdown if it is collapsed. Confirm **Demo Supply**, the receiving wallet ending in **1111**, the **15 USDC** cap and the **10 USDC** quote. Expand **Consulted** to read Guardian and Negotiator.
3. In Slack, open **Apps → Sentinel → Messages** or open the private approval from the task thread. Compare the vendor, wallet, and 10 USDC amount with the dashboard card.
4. Click **Approve 10 USDC** in the dashboard once. Wait for the receipt. With the current demo values and no configured mandate, expect **Unavailable** in the dashboard and **Simulation unavailable** in Slack. Expand **Consulted** again to see the Verifier's note. Capture the receipt showing **USDC moved: 0**.

### 4. Record both refusal paths

1. Send that same 10 USDC quote again. On the new proposal, click **Reject** in Slack if the public webhook is connected. With local-only setup, click **Reject** in the dashboard. Look for **You rejected it** in the dashboard and **Quote rejected** in Slack.
2. Send `quote 0x1111111111111111111111111111111111111111 20`. Confirm the quote is above the **15 USDC** cap, then click **Approve 20 USDC**. Look for **Outside task limits** and **USDC moved: 0**. This refusal happens before the contract call.

A public HTTPS webhook is required for Slack-originated mentions and approval buttons. With Slack credentials and Redis configured locally, dashboard-originated requests can still post task messages, approval DMs and updated receipts to Slack. See [Slack setup](#set-up-slack-redis-and-gemini) for the webhook URLs.

For **Contract accepted**, repeat the 10 USDC test with a real testnet mandate and use its allowed vendor's public address in both the task form and the quote. Enter that mandate ID in the form or configure it as the server default. For **Contract refused**, create a separate task with a wallet approved in the task but absent from that mandate's payee list, then approve a quote within the task limits. If any specialist shows **Assessment unavailable**, check Gemini access before recording that role.

The cloud and specialist avatars come from [Bloub](https://bloub.vercel.app/).
