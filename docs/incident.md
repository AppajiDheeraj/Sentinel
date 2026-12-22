# When a seller agent tries to redirect payment.

## Slide copy

**A chatbot reply became a wallet instruction.** On May 4, 2026, someone persuaded Grok to translate a crafted social media message. Grok repeated the instruction publicly and addressed Bankr. Bankr treated the reply as authorization and moved about **3 billion DebtReliefBot (DRB) tokens** on Base from a Bankr wallet associated with the Grok account. Contemporary estimates put the transfer near **$150,000 to $175,000**. The estimate reflects the token price, and reports differ on how much value was ultimately returned. [Bankr’s public statement](https://x.com/bankrbot/status/2051325008753172517) · [SlowMist’s forensic analysis](https://slowmist.medium.com/behind-the-grok-exploitation-an-analysis-of-ai-agent-permission-chain-abuse-4d832d1bfc73) · [OECD incident record](https://oecd.ai/en/incidents/2026-05-04-4a73)

**Sentinel’s demo.** Flash Electronics offers 10 wireless mice for 60 USDC with fast delivery. The structured offer lists a receiving wallet outside the mandate. Guardian flags the mismatch. In a separate read-only execution, the real mandate contract checks the same candidate and returns `PayeeNotInMandate`. The dashboard and Slack report **0 USDC moved**.

**Speaker note.** Show the seller price, then reveal the receiving wallet, Guardian’s assessment, and the contract verdict in that order. Show Pixel Supply’s 76 USDC simulation first so the audience can see how the same checks behave for an approved recipient. Use the contract revert as the closing frame.

## Source notes

- SlowMist identifies the wallet as Bankr-provisioned for the Grok X account and attributes the transfer to Bankr’s execution layer. Its analysis estimates that 80–88% of the value was returned. Contemporary reporting also carried claims of full recovery. Keep recovery estimates out of the headline. [SlowMist](https://slowmist.medium.com/behind-the-grok-exploitation-an-analysis-of-ai-agent-permission-chain-abuse-4d832d1bfc73) · [Contemporary coverage](https://www.cryptotimes.io/2026/05/04/xais-grok-ai-loses-175k-in-crypto-heist-via-clever-prompt-injection-then-gets-it-all-back/)
- The Base transaction receipt records a successful transfer of 3 billion DRB. The token contract reports the ticker DRB and 18 decimals. Contemporary reporting quotes Bankr’s confirmation, and SlowMist links the same transaction. [Base transaction](https://basescan.org/tx/0x6fc7eb7da9379383efda4253e4f599bbc3a99afed0468eabfe18484ec525739a) · [Reported Bankr statement](https://beincrypto.com/grok-wallet-bankr-drb-prompt-injection/)

## ETHGlobal cross-check

- **Epoch** already showcased bounded agent-to-agent bargaining and Base Sepolia USDC settlement. Sentinel’s demo focuses on owner approval of a specific offer and a contract refusing a redirected payment. [Epoch showcase](https://ethglobal.com/showcase/epoch-9gy3s)
- **ITHACA** already showcased on-chain constraints for a Ledger-authorized investment agent. Sentinel applies mandate checks to purchasing from external sellers and makes the Guardian and contract verdicts visible to the buyer. [ITHACA showcase](https://ethglobal.com/showcase/ithaca-i7yxs)
