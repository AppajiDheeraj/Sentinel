import Image from "next/image";
import { WalletConnection } from "./wallet-connection";

export default function Home() {
  const channel = process.env.SLACK_CHANNEL_ID;
  const slack = channel ? `https://slack.com/app_redirect?channel=${encodeURIComponent(channel)}` : "https://app.slack.com/client";

  return (
    <>
      <header className="site-header">
        <span className="wordmark"><Image src="/sentinel-cloud.png" alt="" width={32} height={32} unoptimized /> Sentinel</span>
        <nav className="site-nav"><a href="/">Dashboard</a> <a href={slack}>Open Slack <span aria-hidden="true">↗</span></a></nav>
      </header>
      <main>
        <h1>Wallet setup</h1>
        <p className="intro">Connect a browser wallet to display its Ethereum public address.</p>
        <WalletConnection />
        <p className="note">Sentinel uses the agent address configured on the server for simulations. Connecting here simply displays your address. Set up tasks and review proposals in the dashboard or Slack.</p>
      </main>
    </>
  );
}
