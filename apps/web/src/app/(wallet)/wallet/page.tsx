import { redirect } from "next/navigation";
import { isOwner } from "../../../server/dashboard";
import Image from "next/image";
import { WalletConnection } from "./wallet-connection";

export default async function Home() {
  const wallet = await isOwner();
  if (!wallet) redirect("/dashboard");

  return (
    <>
      <header className="site-header">
        <span className="wordmark"><Image src="/sentinel-cloud.png" alt="" width={32} height={32} unoptimized /> Sentinel</span>
        <nav className="site-nav"><a href="/dashboard">Dashboard</a></nav>
      </header>
      <main>
        <h1>Wallet setup</h1>
        <p className="intro">Your owner wallet signs mandates. Your agent wallet submits payments within their limits.</p>
        <p className="owner-address">Signed in as <code>{wallet}</code></p>
        <WalletConnection />
      </main>
    </>
  );
}
