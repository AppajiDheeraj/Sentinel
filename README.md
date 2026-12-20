# Sentinel
ChainShift Hackathon - In progress

[Project overview and pitch deck](docs/README.md)

## Local development

Use Node.js 24 and npm 12. Run these commands from the repository root.

```sh
npm ci
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). Run `npm run build` to verify a production build.

## Agent backend and Slack

Following the pitch deck, the owner brings a purchasing task to Slack. System 1 classifies ordinary messages through a Gemini-backed decision function and routes status queries to the latest run in that thread. A purchase starts a durable Workflow SDK run. System 2 produces a plan, scouting suggestions, negotiation advice, and a Guardian assessment from the supplied material.

For an explicit quote, Sentinel independently calls the deployed mandate contract's read-only `checkPayment` function and reports its verdict alongside the assessment. Seller text can influence the assessment, while the payee and amount checked come from the owner's explicit quote line. The workflow edits its original Slack reply with the result. Seller outreach, Slack approvals, transaction submission, delivery verification, and video production are later stages.

1. Copy missing variables from `apps/web/.env.example` into `apps/web/.env`. Set `GOOGLE_GENERATIVE_AI_API_KEY` to your Gemini API key. The AI SDK uses Google's provider directly. The two model IDs can be overridden separately.
2. Create a single-workspace Slack app with the `app_mentions:read`, `chat:write`, and `users:read` bot scopes. Install the app and invite it to your chosen channel. Set `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_OWNER_USER_ID`, and `SLACK_CHANNEL_ID` to the corresponding values.
3. Set `REDIS_URL` for Chat SDK deduplication and thread state. Use a public HTTPS tunnel to your local app or a deployment URL and subscribe to the Slack bot event `app_mention` at `https://<host>/api/webhooks/slack`.
4. For quote checks, set `SENTINEL_RPC_URL`, `SENTINEL_MANDATE_ADDRESS`, and `SENTINEL_MANDATE_ID` for the deployed testnet mandate. Enter amounts as integer token base units. On Vercel, set the same variables in the Production environment and point Slack to the deployed endpoint.

Try `@Sentinel Find vendors for a test NFT purchase`. To test a quote, send `@Sentinel quote <payee address> <base units>` on the first line and any seller context on the following lines. Use an allowed payee and then an unlisted payee to see the difference. Reply `@Sentinel status` in the same thread to see the latest run state.
