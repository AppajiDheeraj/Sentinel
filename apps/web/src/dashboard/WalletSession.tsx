"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { onAccountSwitch, type WalletOption } from "../wallets";

type Owner = WalletOption & { account: string };
const Session = createContext<[Owner | undefined, (owner: Owner | undefined) => void] | null>(null);

export function WalletSession({ children }: { children: ReactNode }) {
  const state = useState<Owner>();
  const [owner, setOwner] = state;
  useEffect(() => {
    if (!owner) return;
    return onAccountSwitch(owner.provider, owner.account, () => {
      setOwner(undefined);
      void api.signOut().then(() => window.location.reload()).catch(console.error);
    });
  }, [owner, setOwner]);
  return <Session.Provider value={state}>{children}</Session.Provider>;
}

export function useWalletSession() {
  const session = useContext(Session);
  if (!session) throw new Error("Wallet session missing.");
  return session;
}
