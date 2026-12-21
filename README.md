# Sentinel

Sentinel keeps purchasing tasks in Slack. Each task has a thread with its own confirmed vendor wallets, USDC budget, cap, payment count, and active duration. The web dashboard at `/` is a second client for the same tasks. It lists every task thread, shows one Sentinel conversation per task, and lets the owner create or edit a task's limits and verified vendors, send requests, and approve or reject payment proposals. The wallet page at `/wallet` displays a connected wallet's public address. Neither page creates mandates or signs transactions.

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

## Web dashboard

Set `SENTINEL_DASHBOARD_PASSWORD` and open the app's base URL. The dashboard needs the same Slack and Redis settings as the Slack app, because each task's identity is its Slack thread:

- Tasks created on the dashboard are posted to the configured channel, and tasks created in Slack appear on the dashboard.
- Edits to a task's limits or vendors update the Slack task card and post a note in the thread.
- Dashboard messages are mirrored into the Slack thread and run through the same workflow as an `@Sentinel` mention.
- Approve and Reject resume the same approval as the private Slack DM. Whichever client acts first wins, and the other one sees the result.

The dashboard polls every 2.5 seconds while a run is active and every 10 seconds otherwise. Approval from either client only runs the contract simulation. The mandate contract still rejects disallowed payees, exceeded caps or counts, and expired mandates.

## Judge walkthrough

1. As the configured owner, open **Apps → Sentinel → Home → Set up a task**. Enter a one-line task and the spending limits. Choose **Next**, then enter each vendor name and full receiving wallet. Use **Add vendor** beneath the fields to save each vendor. Select **Next** to review the task and create it in the configured channel. Each task gets its own thread and appears under **Recent tasks** in Sentinel Home.
2. Reply in the thread with `@Sentinel Plan this purchase` to see the Planner and Scout. Reply `@Sentinel status` to view the most recent run's state.
3. Send `@Sentinel quote <wallet> 10` in that thread to review a 10 USDC payment proposal. Add seller context on the following lines. The Negotiator and Guardian review the proposal, and Sentinel DMs the owner a private Approve or Reject card. Approval expires after at most 30 minutes and can never outlive the task.
4. Reject to stop before a contract call. Approve to simulate the existing contract's `pay` function. Test both an approved wallet and an unlisted wallet. An approval cannot override a contract revert or the thread's limits. The Verifier summarizes the recorded result, and the proposal message becomes the thread's attempt receipt. Simulations move zero USDC and consume zero payment slots.

The cloud avatar was exported from [Bloub](https://bloub.vercel.app/).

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
