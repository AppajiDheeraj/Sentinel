import { dollars } from "@sentinel/engine/purchases";
import { sellers } from "@sentinel/engine/sellers";
import { getAddress, isAddress, zeroAddress } from "viem";
import { z } from "zod";
import { CREW } from "./dashboard/crew";

// The form and the API share these rules, so a vendor sees the same message in both places.

export const descriptionLimit = 240;
export const manualLimit = 50;

const bytes = (value: string) => new TextEncoder().encode(value).length;
const reserved = new Set([...Object.values(CREW).map(agent => agent.name), ...sellers.flatMap(seller => [seller.id, seller.name])].map(name => name.toLowerCase()));

const text = (missing: string, limit: number) => z.string(missing).trim().min(1, missing).max(limit, `Keep this within ${limit} characters.`);
/** Outside production, an agent on this machine is allowed too, so the whole flow can be tried locally. */
export const localUrl = (url: URL) => process.env.NODE_ENV !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
const secureUrl = (value: string) => {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return !!url && (url.protocol === "https:" || localUrl(url)) && !url.username && !url.password;
};
const whole = (min: number, max: number, message: string) => z.string(message).trim().regex(/^\d{1,9}$/, message).transform(Number).pipe(z.number().min(min, message).max(max, message));
const accepted = (message: string) => z.literal(true, message);

const price = z.string("Enter a price.").trim().refine(value => dollars(value), "Enter a USDC price above 0, with up to six decimals.").transform(value => String(dollars(value)));
export const agentCardUrl = z.string("Enter your Agent Card URL.").trim().refine(secureUrl, "Enter the full Agent Card URL. It must start with https://.")
  .refine(value => bytes(value) <= 200, "Use a URL of 200 characters or fewer. The registry cannot store a longer one.");
export const catalogUrl = z.string("Enter your catalog link.").trim().max(500, "Use a link of 500 characters or fewer.").refine(secureUrl, "Enter the full catalog link. It must start with https://.");

const manualItem = z.object({
  name: text("Enter a product name.", 120),
  price,
  stock: whole(1, 1_000_000, "Enter a whole number from 1 to 1,000,000."),
  deliveryHours: whole(1, 8_760, "Enter 1 to 8,760 hours."),
});

/** One product. Agents and linked catalogs may leave out what they only decide when quoting. Prices are USDC base units. */
export type CatalogItem = { name: string; sku?: string; price?: string; stock?: number; deliveryHours?: number };

const schema = z.object({
  // VendorRegistry stores the name in at most 80 bytes. Quotes would break the wallet proof, which wraps the name in them.
  name: text("Enter your vendor name.", 80)
    .refine(value => bytes(value) <= 80, "This name is too long to store on-chain. Shorten it.")
    .refine(value => !/["\\\p{C}]/u.test(value), "Remove quotes, backslashes and hidden characters.")
    .refine(value => !reserved.has(value.toLowerCase()), "This name is already in use on Sentinel."),
  description: text("Say what you sell.", descriptionLimit),
  website: z.string().trim().max(200, "Keep this within 200 characters.").refine(value => !value || secureUrl(value), "Enter a full address that starts with https://.").optional().transform(value => value || undefined),
  contactName: text("Enter a contact name.", 80),
  contactEmail: z.string("Enter a contact email.").trim().max(254, "This email is too long.").pipe(z.email("Enter an email address like name@company.com.")),
  agentCard: agentCardUrl,
  catalog: z.discriminatedUnion("source", [
    z.object({ source: z.literal("agent") }),
    z.object({ source: z.literal("link"), url: catalogUrl }),
    z.object({ source: z.literal("manual"), items: z.array(manualItem).min(1, "Add at least one product.").max(manualLimit, `List up to ${manualLimit} products here. Link a catalog for more.`) }),
  ], "Choose where your products come from."),
  wallet: z.string("Enter your payout wallet.").trim()
    .refine(value => isAddress(value) && value !== zeroAddress, "Enter a valid wallet address. Check it for a missing or mistyped character.")
    .refine(value => !sellers.some(seller => seller.wallet === value.toLowerCase()), "This wallet is already registered.")
    .transform(value => getAddress(value)),
  /** The wallet's signature over `proofMessage`. Left out when the Agent Card already carries the proof. */
  signature: z.string().regex(/^0x[0-9a-fA-F]{2,4096}$/, "Sign with your payout wallet again.").optional(),
  deliversReceipts: accepted("Agree to send delivery receipts to register."),
});

export type VendorInput = z.input<typeof schema>;
export type Vendor = z.output<typeof schema>;

/** Error keys are field paths, such as `wallet` or `catalog.items.0.price`. */
export function checkVendor(input: unknown): { vendor: Vendor; errors?: undefined } | { vendor?: undefined; errors: Record<string, string> } {
  const result = schema.safeParse(input);
  if (result.success) return { vendor: result.data };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) errors[issue.path.join(".") || "form"] ??= issue.message;
  return { errors };
}
