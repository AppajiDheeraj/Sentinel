// Read-only. Proves the contracts on Base Sepolia run the source in this repository, which is also what the tests run.
import { compile } from "../contracts/test/chain.mjs";
import { chainClient, contractAddress } from "@sentinel/engine/config";

const client = await chainClient();
const contracts = compile();
let failed = false;
for (const [key, name] of [["MANDATE", "SentinelMandate"], ["REGISTRY", "VendorRegistry"], ["RECEIPT", "DeliveryReceipt"]]) {
  const address = contractAddress(key);
  const { object, immutableReferences = {} } = contracts[name].deployed;
  // Constructor values are zero in compiled code and filled in at deployment, so blank them on both sides.
  const blank = hex => {
    const bytes = Buffer.from(hex.replace(/^0x/, ""), "hex");
    for (const { start, length } of Object.values(immutableReferences).flat()) bytes.fill(0, start, start + length);
    return bytes;
  };
  const matches = blank(await client.getCode({ address }) ?? "0x").equals(blank(object));
  failed ||= !matches;
  console.log(matches ? "MATCH   " : "MISMATCH", name.padEnd(16), address);
}
process.exit(failed ? 1 : 0);
