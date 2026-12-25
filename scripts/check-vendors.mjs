import { chainClient, contractAddress, ConfigError } from "@sentinel/engine/config";
import { registryAbi } from "@sentinel/engine/sentinel-abi";
import { activeSellers } from "@sentinel/engine/registry";

try {
  const client = await chainClient();
  const [wallets, names, tiers] = await client.readContract({
    address: contractAddress("REGISTRY"), abi: registryAbi, functionName: "activeVendors",
  });
  // The same check buying agents use: a signed wallet proof, bundled for our own vendors or saved at registration.
  const verified = new Set((await activeSellers(true)).map(vendor => vendor.wallet));
  const rows = wallets.map((wallet, i) => ({ name: names[i], wallet, tier: tiers[i], verified: verified.has(wallet) }));
  console.table(rows);
  if (!rows.length || rows.some(row => !row.verified)) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : "Base Sepolia registry read failed.");
  process.exitCode = 1;
}
