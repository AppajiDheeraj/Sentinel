import cards from "../../../vendor-cards.json" with { type: "json" };

// Four fixed demo vendors. The design allows many; these are provided automatically and cannot be edited.
export const sellers = [
  { id: "vendor-1", name: "Vendor 1", walletLabel: "Wallet 1", wallet: cards[0].wallet.toLowerCase() as `0x${string}` },
  { id: "vendor-2", name: "Vendor 2", walletLabel: "Wallet 2", wallet: cards[1].wallet.toLowerCase() as `0x${string}` },
  { id: "vendor-3", name: "Vendor 3", walletLabel: "Wallet 3", wallet: cards[2].wallet.toLowerCase() as `0x${string}` },
  { id: "vendor-4", name: "Vendor 4", walletLabel: "Wallet 4", wallet: cards[3].wallet.toLowerCase() as `0x${string}` },
] as const;

/** Every task uses all four vendors. Trust tiers decide which of them can receive an order. */
export const taskVendors = () => sellers.map(({ name, wallet }) => ({ name, wallet: wallet as `0x${string}` }));

export const products = {
  "wireless-mouse": "Wireless mouse",
  "usb-c-hub": "USB-C hub",
  "mechanical-keyboard": "Mechanical keyboard",
  "price-report": "Price report",
} as const;

export type Product = keyof typeof products;
/** Reports are sold by the paid data API. Everything else is negotiated over A2A. */
export type Goods = Exclude<Product, "price-report">;
export type SellerId = typeof sellers[number]["id"];
export type Purchase = { product: Goods; quantity: number; deliverBy?: number };
export type Offer = {
  id: string;
  sellerId: SellerId;
  product: Product;
  quantity: number;
  amount: string;
  asset: "USDC";
  payee: `0x${string}`;
  deliveryHours: number;
  expiresAt: number;
};
export const deliveryText = (offer: Pick<Offer, "deliveryHours">) => offer.deliveryHours ? `about ${offer.deliveryHours} hours` : "on payment";
export type Exchange = { id: string; from: string; to: string; reason: string; amount?: string };

export function approvedSellers(vendors: { wallet: string }[]) {
  return sellers.filter(seller => vendors.some(vendor => vendor.wallet.toLowerCase() === seller.wallet));
}
