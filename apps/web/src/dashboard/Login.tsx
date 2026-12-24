"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { AsciiBackdrop } from "../landing/AsciiBackdrop";
import { useWalletSession } from "./WalletSession";
import { WalletSignIn } from "./WalletSignIn";
import "./login.css";

export function Login() {
  const router = useRouter();
  const [, setOwner] = useWalletSession();

  return (
    <main className="login">
      <AsciiBackdrop />
      <div className="login-stack">
        <a className="login-brand" href="/" aria-label="Sentinel home">
          <Image src="/sentinel-cloud.png" alt="" width={56} height={56} /> Sentinel
        </a>
        <h1>Sign in to Sentinel</h1>
        <p>Connect your Base Sepolia wallet to create tasks, review approvals, and see your receipts.</p>
        <WalletSignIn className="btn primary login-submit" onSignedIn={owner => {
          setOwner(owner);
          router.refresh();
        }} />
        <p className="login-note">Sign-in uses a message signature. Your wallet prompts separately for transactions.</p>
      </div>
    </main>
  );
}
