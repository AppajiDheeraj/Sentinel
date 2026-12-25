import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import solc from "solc";
import { createTestClient, http, publicActions, walletActions } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

const require = createRequire(import.meta.url);
const files = ["MockUSDC", "VendorRegistry", "SentinelMandate", "DeliveryReceipt"];

/** Compile the current source with the settings of the Base Sepolia deployment. scripts/check-contracts.mjs compares the two. */
export function compile() {
  const source = path => readFileSync(path, "utf8");
  const output = JSON.parse(solc.compile(JSON.stringify({
    language: "Solidity",
    sources: Object.fromEntries(files.map(name => [`${name}.sol`, { content: source(new URL(`../${name}.sol`, import.meta.url)) }])),
    settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode"] } } },
  }), { import: path => ({ contents: source(require.resolve(path)) }) }));
  const failure = output.errors?.find(error => error.severity === "error");
  if (failure) throw new Error(failure.formattedMessage);
  return Object.fromEntries(files.map(name => [name, {
    abi: output.contracts[`${name}.sol`][name].abi,
    bytecode: `0x${output.contracts[`${name}.sol`][name].evm.bytecode.object}`,
    deployed: output.contracts[`${name}.sol`][name].evm.deployedBytecode,
  }]));
}

export const accounts = Array.from({ length: 9 }, (_, addressIndex) =>
  mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex }));

/** A throwaway local chain that reports Base Sepolia's ID, so the app's own chain guard accepts it. */
export async function startChain() {
  const child = spawn(process.execPath, [require.resolve("@foundry-rs/anvil/bin.mjs"), "--port", "0", "--chain-id", String(baseSepolia.id)], { stdio: ["ignore", "pipe", "inherit"] });
  const url = await new Promise((resolve, reject) => {
    let text = "";
    child.once("exit", code => reject(new Error(`anvil exited with ${code}`)));
    child.stdout.on("data", chunk => {
      const port = /Listening on 127\.0\.0\.1:(\d+)/.exec(text += chunk)?.[1];
      if (port) resolve(`http://127.0.0.1:${port}`);
    });
  });
  const client = createTestClient({ mode: "anvil", chain: baseSepolia, transport: http(url), pollingInterval: 50 }).extend(publicActions).extend(walletActions);
  return { url, client, stop: () => child.kill() };
}

/** Deploy every contract. Accounts: 0 curator, 1 owner, 2 agent, 3 Tier 1 vendor, 4 Tier 2 vendor, 5 unlisted wallet, 6 Tier 0 vendor. */
export async function deploy({ client }) {
  const contracts = compile();
  const [curator, owner, agent, tier1, tier2, , tier0] = accounts;
  const create = async (name, args = []) => {
    const hash = await client.deployContract({ account: curator, abi: contracts[name].abi, bytecode: contracts[name].bytecode, args });
    return { address: (await client.waitForTransactionReceipt({ hash })).contractAddress, abi: contracts[name].abi };
  };
  const send = async (account, contract, functionName, args = []) => {
    const hash = await client.writeContract({ account, ...contract, functionName, args });
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted`);
    return receipt;
  };
  const token = await create("MockUSDC");
  const registry = await create("VendorRegistry", [curator.address]);
  const mandate = await create("SentinelMandate", [token.address, registry.address]);
  const receipt = await create("DeliveryReceipt", [mandate.address, registry.address, 0n]);
  await send(curator, registry, "setReviewer", [receipt.address]);
  for (const [vendor, name, tier] of [[tier1, "Tier 1 vendor", 1], [tier2, "Tier 2 vendor", 2], [tier0, "Tier 0 vendor", 0]]) {
    await send(curator, registry, "addVendorWithTier", [vendor.address, name, "", tier]);
  }
  await send(owner, token, "faucet");
  await send(owner, token, "approve", [mandate.address, 2n ** 256n - 1n]);
  /** Create a funded mandate and return its ID. */
  const mandateWith = async ({ budget = 1_000_000n, tier1Cap = 500_000n, tier2Cap = 800_000n, count = 3, hours = 24, payer = agent.address } = {}) => {
    const id = await client.readContract({ ...mandate, functionName: "nextId" });
    await send(owner, mandate, "createMandate", [`0x${"0".repeat(64)}`, payer, budget, tier1Cap, tier2Cap, count, BigInt(hours * 3600)]);
    return id;
  };
  return { token, registry, mandate, receipt, send, mandateWith };
}
