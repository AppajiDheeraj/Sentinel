import cards from "../../../vendor-cards.json" with { type: "json" };

/** Demo vendors whose agents this app hosts. Any other vendor in the registry runs its own agent. */
export const sellers = cards.map((card, index) => ({ id: `vendor-${index + 1}`, name: card.name, wallet: card.wallet.toLowerCase() as `0x${string}` }));

/** A hosted vendor keeps its short ID. Everyone else is identified by wallet, which is unique in the registry. */
export type SellerId = string;
export const hostedSeller = (id: SellerId) => sellers.find(seller => seller.id === id);
export const sellerIdOf = (wallet: string): SellerId => sellers.find(seller => seller.wallet === wallet.toLowerCase())?.id ?? wallet.toLowerCase();

/** What a vendor signs to tie its name to the wallet that receives payments. */
export const proofMessage = (name: string, wallet: string) => `Sentinel vendor "${name}" receives payments at ${wallet} on chain 84532`;

export type Offer = {
  id: string;
  sellerId: SellerId;
  /** Offers saved before vendors could register have no names. Read them with `sellerName` and `productName`. */
  sellerName?: string;
  product: string;
  productName?: string;
  quantity: number;
  amount: string;
  asset: "USDC";
  payee: `0x${string}`;
  deliveryHours: number;
  expiresAt: number;
};
export const sellerName = (offer: Pick<Offer, "sellerId" | "sellerName">) => offer.sellerName ?? hostedSeller(offer.sellerId)?.name ?? offer.sellerId;
export const productName = (offer: Pick<Offer, "product" | "productName">) => offer.productName ?? offer.product.replaceAll("-", " ");
export const deliveryText = (offer: Pick<Offer, "deliveryHours">) => offer.deliveryHours ? `about ${offer.deliveryHours} hours` : "on payment";
export type Exchange = { id: string; from: string; to: string; reason: string; amount?: string };
