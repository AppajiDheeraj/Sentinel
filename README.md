# Sentinel

Sentinel keeps purchasing tasks in Slack. Each task has a thread with its own confirmed vendor wallets, USDC budget, cap, payment count, and active duration. The browser page connects a wallet and displays its public address. It does not create mandates or sign transactions.

[Project overview and pitch deck](docs/README.md)

## Run locally

Use Node.js 24 and npm 12 from the repository root.

```sh
npm ci
cp -n apps/web/.env.example apps/web/.env
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). Use `npm run build` to verify the production build.

## Install Sentinel in one Slack workspace

1. Start Redis locally or use a Redis provider. For local development, `docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine` gives you `REDIS_URL=redis://127.0.0.1:6379`. Use your provider's Redis connection URL for a deployment.
2. Make the Next.js app reachable over HTTPS through a tunnel or deployment. Put its base URL in `SENTINEL_PUBLIC_URL` and replace both placeholder URLs in [the Slack manifest](docs/slack-app.yaml) with the public `/api/webhooks/slack` URL.
3. Open [Slack app settings](https://api.slack.com/apps), choose **Create New App → From an app manifest**, select your demo workspace, and paste the manifest. If Slack asks to verify the endpoint before you can install, temporarily create the app without the manifest's `event_subscriptions` and `interactivity` sections. Enable both after step 4 and subscribe to `app_mention` and `app_home_opened`.
4. Install the app in **OAuth & Permissions**. Copy its **Bot User OAuth Token** into `SLACK_BOT_TOKEN`. Copy the **Signing Secret** from **Basic Information** into `SLACK_SIGNING_SECRET`. Copy the demo owner's member ID from their Slack profile into `SLACK_OWNER_USER_ID`, and copy the channel ID from channel details into `SLACK_CHANNEL_ID`. Invite the app with `/invite @Sentinel`. Restart the local server after editing environment variables, or redeploy after editing Vercel variables.
5. Set `GOOGLE_GENERATIVE_AI_API_KEY` with a key from [Google AI Studio](https://aistudio.google.com/apikey). Both systems use the Google provider directly. The AI Gateway key is unnecessary. The optional `GEMINI_SYSTEM_1_MODEL` and `GEMINI_SYSTEM_2_MODEL` override the two default models.

For an on-chain verdict on Base Sepolia or your chosen testnet, obtain the RPC URL from your provider and the deployed contract address, mandate ID, and authorized agent's **public address** from Ashlesh. Set `SENTINEL_RPC_URL`, `SENTINEL_MANDATE_ADDRESS`, `SENTINEL_MANDATE_ID`, and `SENTINEL_AGENT_ADDRESS`. Each thread can specify a different existing mandate ID in its setup form. For the demo, pick mandates with matching task limits and vendor wallets. The setup form saves Slack task limits and does not create or modify a blockchain mandate.

## Judge walkthrough

1. As the configured owner, open **Apps → Sentinel → Home → Set up a task**. Enter the task and limits, add one `Vendor name | 0xWallet` per line, and confirm you checked each full receiving address. Each submission starts a separate channel thread.
2. Reply in the thread with `@Sentinel Plan this purchase` to see the Planner and Scout. Reply `@Sentinel status` to view the most recent run's state.
3. Send `@Sentinel quote <wallet> 160` in that thread to review a 160 USDC payment proposal. Add seller context on the following lines. The Negotiator and Guardian review the proposal, and Sentinel DMs the owner a private Approve or Decline card. Approval expires after at most 30 minutes and can never outlive the task.
4. Decline to stop before a contract call. Approve to simulate the existing contract's `pay` function. Test both an approved wallet and an unlisted wallet. An approval cannot override a contract revert or the thread's limits. The Verifier summarizes the recorded result, and the proposal message becomes the thread's attempt receipt. Simulations move zero USDC and consume zero payment slots.

## Agent responsibilities

System 1 is the Gemini decision router. System 2 has five separately prompted roles in [the engine](packages/engine/src/agents.ts).

| Agent | Responsibility |
| --- | --- |
| Planner | Break down the task using the owner's limits |
| Scout | Read the approved vendor list with an AI SDK tool and identify missing evidence |
| Negotiator | Assess a supplied quote and suggest a response |
| Guardian | Surface vendor, wallet, and spending risks before the owner decides |
| Verifier | Summarize the observed contract outcome |

The Workflow SDK pauses for Slack approval. Slack verifies the action signature, and Sentinel checks the owner ID before resuming. The AI roles never receive approval hooks, signing tools, or wallet keys.
