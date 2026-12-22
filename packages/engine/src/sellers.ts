export const sellers = [
  { id: "pixel-supply", name: "Pixel Supply", wallet: "0x1111111111111111111111111111111111111111" },
  { id: "circuit-depot", name: "Circuit Depot", wallet: "0x2222222222222222222222222222222222222222" },
  { id: "flash-electronics", name: "Flash Electronics", wallet: "0x3333333333333333333333333333333333333333" },
] as const;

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
