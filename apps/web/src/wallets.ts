import type { EIP1193Provider } from "viem";

type Injected = EIP1193Provider & {
  providers?: Injected[];
  isPhantom?: boolean;
  isCoinbaseWallet?: boolean;
  isMetaMask?: boolean;
  isRabby?: boolean;
};

export type WalletOption = { name: string; provider: EIP1193Provider };

export function discoverWallets(browser: Window & { ethereum?: Injected }, update: (list: WalletOption[]) => void) {
  const announced = new Map<string, WalletOption>();
  function refresh() {
    const list = [...announced.values()];
    const injected = browser.ethereum;
    const legacy = injected?.providers?.length ? injected.providers : injected ? [injected] : [];
    for (const provider of legacy) {
      if (!provider?.request || list.some(w => w.provider === provider)) continue;
      const name = provider.isPhantom ? "Phantom" : provider.isCoinbaseWallet ? "Coinbase Wallet"
        : provider.isRabby ? "Rabby" : provider.isMetaMask ? "MetaMask" : undefined;
      if (name && list.some(w => w.name === name)) continue;
      if (!name && announced.size && !injected?.providers?.length) continue;
      list.push({ name: name ?? "Browser wallet " + (list.length + 1), provider });
    }
    update(list);
  }
  function announce(event: Event) {
    const { info, provider } = (event as CustomEvent).detail ?? {};
    if (!info?.uuid || typeof info.name !== "string" || !info.name.trim() || typeof provider?.request !== "function") return;
    if (announced.has(info.uuid) || [...announced.values()].some(w => w.provider === provider)) return;
    announced.set(info.uuid, { name: info.name, provider });
    refresh();
  }
  browser.addEventListener("eip6963:announceProvider", announce);
  browser.dispatchEvent(new Event("eip6963:requestProvider"));
  refresh();
  return () => browser.removeEventListener("eip6963:announceProvider", announce);
}

/**
 * Report a move to a different account. Wallets also send `disconnect` and an empty account list while changing
 * network, losing a connection, or locking. Those keep the session, which ends on sign-out or expiry.
 */
export function onAccountSwitch(provider: EIP1193Provider, account: string, switched: () => void) {
  const changed = (accounts: readonly string[]) => {
    if (accounts[0] && accounts[0].toLowerCase() !== account.toLowerCase()) switched();
  };
  provider.on?.("accountsChanged", changed);
  return () => provider.removeListener?.("accountsChanged", changed);
}
