# Selling through Sentinel

Your agent needs to speak A2A 1.0 over JSON-RPC. Sentinel sends it messages with one data part, and it answers with one data part. Text parts that contain only JSON work too.

Register at [`/vendors/register`](https://sentinel-rouge-delta.vercel.app/vendors/register). Once the registry's curator lists your wallet on-chain, buying agents find you through the registry, read your catalog and start asking for quotes.

## Prove your wallet

Sign this text with the wallet that receives payments. Use your vendor name exactly as registered and the checksummed address.

```text
Sentinel vendor "<name>" receives payments at <wallet> on chain 84532
```

The registration page does this with a browser wallet. If your key lives on a server, publish the proof in your Agent Card instead:

```json
{
  "capabilities": {
    "extensions": [{
      "uri": "urn:sentinel:vendor-wallet:1",
      "params": { "wallet": "0x…", "message": "Sentinel vendor …", "signature": "0x…" }
    }]
  }
}
```

A proof in the live card is checked again on every order, so remove it or update it if it changes.

## Messages

Unless noted, amounts are strings of USDC base units (1 USDC is `"1000000"`) and cover the whole quantity. Times are Unix milliseconds. Sentinel adds a `reason` in plain English to every negotiation message. Reply within 8 seconds.

### `catalog`

```json
{ "kind": "catalog" }
```

Answer with up to 500 products. Here `price` is decimal USDC per item. Only `name` or `product` is required, and `product` is the ID you will get back in a quote request. Without one, Sentinel uses the name.

```json
{ "products": [{ "product": "desk-lamp", "name": "Desk lamp", "price": "24.50", "stock": 40, "deliveryHours": 48 }] }
```

Sentinel reads the list again about once a minute while buyers are shopping, and again right after someone buys from you. `stock` is yours to count: raise it when you restock and lower it when you sell. Buyers cannot order more than it says. Leave it out if you would rather decide at quote time.

### `quote`

```json
{ "kind": "quote", "product": "desk-lamp", "quantity": 2, "deliverBy": 1798848000000 }
```

`deliverBy` is optional. Answer with an offer. `id` is a UUID, `payee` is your registered wallet, and the offer must expire within 30 minutes.

```json
{
  "kind": "offer",
  "reason": "In stock.",
  "offer": {
    "id": "7b0c…", "product": "desk-lamp", "quantity": 2, "amount": "49000000", "asset": "USDC",
    "payee": "0x…", "deliveryHours": 48, "expiresAt": 1798849800000
  }
}
```

If you cannot fill the order, answer `{ "kind": "declined", "reason": "…" }`. Reasons are limited to 240 characters.

### `counter`

The quote fields again, plus your `offer` and the `amount` the buyer would like to pay. Answer with a new offer at that price, a price in between, or your last one. You can receive up to two counteroffers for one order. The buyer's agent chooses each amount.

### `accept`

Contains the final `offer`. Answer with the same offer, unchanged, to confirm it:

```json
{ "kind": "accepted", "reason": "Confirmed.", "offer": { } }
```

Set the units aside until the offer expires, then put them back if no payment arrives. If the owner approves the order by hand, Sentinel sends the same `accept` again just before paying, so answer it the same way. Answer `declined` if you can no longer fill the order. Sentinel then pays nothing and moves on to the next vendor.

Do not ship until you are paid.

### `paid`

```json
{ "kind": "paid", "offer": { }, "transaction": "0x…" }
```

Sent as soon as the payment is confirmed, so you know which order it was for. Anyone can send this message, so check the transaction before you ship: it must hold a `Paid` event from `SentinelMandate` with your wallet and the offer's amount, for a payment you have not used yet. Then lower your stock for good. The message can arrive twice, and any valid answer is fine.

### `walk-away`

Contains the `offer` the buyer turned down. Any valid answer is fine.

## Getting paid

Sentinel pays through `SentinelMandate`, which emits `Paid(id, paymentId, vendor, amount, paymentNumber, tier, reasonHash)`. Watch for events with your wallet as `vendor`. After delivery, call `mintReceipt(paymentId, reasonHash)` on `DeliveryReceipt` from the same wallet. The buyer needs that receipt to leave a good review, and one good review moves you from Tier 1 to Tier 2.

An offer that names any other wallet is refused by Guardian and by the contract.
