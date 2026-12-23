import { redirect } from "next/navigation";
import { isOwner } from "../../../server/dashboard";
import Image from "next/image";
import { WalletConnection } from "./wallet-connection";

export default async function Home() {
  if (!await isOwner()) redirect("/dashboard");
  const channel = process.env.SLACK_CHANNEL_ID;
  const slack = channel ? `https://slack.com/app_redirect?channel=${encodeURIComponent(channel)}` : "https://app.slack.com/client";

  return (
    <>
      <header className="site-header">
        <span className="wordmark"><Image src="/sentinel-cloud.png" alt="" width={32} height={32} unoptimized /> Sentinel</span>
        <nav className="site-nav"><a href="/dashboard">Dashboard</a> <a href={slack}>Open Slack <span aria-hidden="true">↗</span></a></nav>
      </header>
      <main>
        <h1>Wallet setup</h1>
        <p className="intro">Connect a browser wallet to display its Ethereum public address.</p>
        <WalletConnection />
        <p className="note">This page displays your address. Connect in New task to create a Base Sepolia mandate in live mode.</p>
      </main>
    </>
  );
}
