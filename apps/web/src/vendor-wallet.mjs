import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const chainId = Number(process.env.SENTINEL_CHAIN_ID ?? 84532);
const message = (name, wallet) => `Sentinel vendor "${name}" receives payments at ${wallet} on chain ${chainId}`;
const [command, ...args] = process.argv.slice(2);

if (command === "gen" && args.length) {
  const keys = existsSync(".vendor-keys.json") ? JSON.parse(readFileSync(".vendor-keys.json", "utf8")) : {};
  const cards = {};
  for (const name of args) {
    keys[name] ??= generatePrivateKey();
    const account = privateKeyToAccount(keys[name]);
    const text = message(name, account.address);
    cards[name] = { wallet: account.address, message: text, signature: await account.signMessage({ message: text }) };
  }
  writeFileSync(".vendor-keys.json", JSON.stringify(keys, null, 2), { mode: 0o600 });
  writeFileSync("vendor-cards.json", JSON.stringify(cards, null, 2));
  console.log("Wrote .vendor-keys.json (SECRET, never commit) and vendor-cards.json (public)");
  for (const [name, card] of Object.entries(cards)) console.log(name.padEnd(24), card.wallet);
} else if (command === "check") {
  const cards = JSON.parse(readFileSync(args[0] ?? "vendor-cards.json", "utf8"));
  let failed = false;
  for (const [name, card] of Object.entries(cards)) {
    const ok =
      card.message === message(name, card.wallet) &&
      (await verifyMessage({ address: card.wallet, message: card.message, signature: card.signature }).catch(() => false));
    failed ||= !ok;
    console.log(ok ? "VALID  " : "INVALID", name.padEnd(24), card.wallet);
  }
  process.exit(failed ? 1 : 0);
} else {
  console.log('Usage:\n  node scripts/vendor-wallets.mjs gen "Pixel Supply" "Circuit Depot" ...\n  node scripts/vendor-wallets.mjs check [vendor-cards.json]');
  process.exit(1);
}