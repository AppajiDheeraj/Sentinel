import { WalletConnection } from "./wallet-connection";

export default function Home() {
  const channel = process.env.SLACK_CHANNEL_ID;
  const slack = channel ? `https://slack.com/app_redirect?channel=${encodeURIComponent(channel)}` : "https://app.slack.com/client";

  return (
    <>
      <header className="site-header">
        <span className="wordmark"><img src="/sentinel-cloud.png" alt="" width={32} height={32} /> Sentinel</span>
        <nav className="site-nav"><a href="/">Dashboard</a> <a href={slack}>Open Slack <span aria-hidden="true">↗</span></a></nav>
      </header>
      <main>
        <h1>Wallet setup</h1>
        <p className="intro">Connect an Ethereum wallet to review the account you plan to use with Sentinel.</p>
        <WalletConnection />
        <p className="note">This page reads your public address. Set up tasks, manage vendors, and review payment proposals in the dashboard or in Slack.</p>
      </main>
    </>
  );
}
