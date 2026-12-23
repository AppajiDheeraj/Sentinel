import { chainClient, contractAddress, ConfigError } from "@sentinel/engine/config";
import { registryAbi } from "@sentinel/engine/sentinel-abi";
import { verifiedSeller } from "@sentinel/engine/registry";

try {
  const client = await chainClient();
  const [wallets, names, tiers] = await client.readContract({
    address: contractAddress("REGISTRY"), abi: registryAbi, functionName: "activeVendors",
  });
  const rows = await Promise.all(wallets.map(async (wallet, i) => ({
    name: names[i], wallet, tier: tiers[i], verified: !!await verifiedSeller(names[i], wallet),
  })));
  console.table(rows);
  if (!rows.length || rows.some(row => !row.verified)) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : "Base Sepolia registry read failed.");
  process.exitCode = 1;
}
