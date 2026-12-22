// Four fixed demo vendors. The design allows many; these are provided automatically and cannot be edited.
export const sellers = [
  { id: "vendor-1", name: "Vendor 1", walletLabel: "Wallet 1", wallet: "0x1111111111111111111111111111111111111111" },
  { id: "vendor-2", name: "Vendor 2", walletLabel: "Wallet 2", wallet: "0x2222222222222222222222222222222222222222" },
  { id: "vendor-3", name: "Vendor 3", walletLabel: "Wallet 3", wallet: "0x3333333333333333333333333333333333333333" },
  { id: "vendor-4", name: "Vendor 4", walletLabel: "Wallet 4", wallet: "0x5555555555555555555555555555555555555555" },
] as const;

/** Every task uses all four vendors. Trust tiers decide which of them can receive an order. */
export const taskVendors = () => sellers.map(({ name, wallet }) => ({ name, wallet: wallet as `0x${string}` }));

export const products = {
  "wireless-mouse": "Wireless mouse",
  "usb-c-hub": "USB-C hub",
  "mechanical-keyboard": "Mechanical keyboard",
} as const;

export type Product = keyof typeof products;
export type SellerId = typeof sellers[number]["id"];
export type Purchase = { product: Product; quantity: number; deliverBy?: number };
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
export type Exchange = { id: string; from: string; to: string; reason: string; amount?: string };

export function approvedSellers(vendors: { wallet: string }[]) {
  return sellers.filter(seller => vendors.some(vendor => vendor.wallet.toLowerCase() === seller.wallet));
}
