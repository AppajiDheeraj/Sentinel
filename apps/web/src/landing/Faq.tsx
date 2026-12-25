/* Two independent columns of native disclosures, after supaste.com/#faq. */
const columns: [question: string, answer: string][][] = [
  [
    ["What is Sentinel?", "A purchasing assistant run by AI agents. You give it a task, your spending limits and how much you trust vendors. The agents plan, negotiate and check the offer, and a smart-contract mandate decides whether it may be paid."],
    ["What is a mandate?", "Your spending rules, held by the contract: who can be paid, the total budget, the most per payment, how many payments and when it expires."],
    ["Can an agent spend past my limits?", "No. The contract checks the sender, payee, amount, budget, payment count and expiry, and reverts anything outside them. An agent's opinion cannot change that result."],
    ["Does Sentinel move real money?", "Simulation moves no funds. Live mode uses MockUSDC on Base Sepolia only."],
    ["When do I have to approve?", "When a quote is above your automatic limit. Approve or reject it in the dashboard or your private Slack message. The first decision wins, and a proposal expires within 30 minutes."],
    ["What happens with a suspicious seller?", "Guardian flags it. If the payout address is not eligible, the contract answers VendorNotEligible and nothing moves."],
  ],
  [
    ["Who are the agents?", "Six AI agents. Sentinel takes your request, Planner reads the order, Scout chooses which vendors to ask, Negotiator haggles and picks an offer, Guardian looks for scams and Verifier checks the payment. Code limits what each one can choose, and the contract has the last word."],
    ["Does the AI get my wallet key?", "No. The model receives no wallet key and no approval hook. It can choose between vendors your rules allow, but it cannot approve or send a payment."],
    ["What does connecting a wallet give Sentinel?", "Only your public address. The browser prompt grants address access and nothing else."],
    ["Do I need Slack?", "Yes. Slack and Redis back dashboard tasks, approvals and history."],
    ["Who creates the mandate on-chain?", "The contract owner does, separately from the app. You then point a task at that mandate's ID."],
    ["Which network is it built for?", "A testnet such as Base Sepolia, or a local chain, using test funds only."],
  ],
];

export function Faq() {
  return (
    <section className="faq" id="faq" aria-labelledby="faq-title">
      <h2 id="faq-title">Frequently asked questions</h2>
      <p>What the agents can do, what they can’t, and where your money stays while they work.</p>
      <div className="faq-columns">
        {columns.map((items) => (
          <div key={items[0][0]}>
            {items.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
