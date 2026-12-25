import { parseAbi } from "viem";

export const mandateAbi = parseAbi([
  "function revoke(uint256 id)",
  "function closeExpired(uint256 id)",
  "event MandateEnded(uint256 indexed id, uint8 status, uint256 refunded)",
  "error NotOwner()", "error NotExpired()", "error WrongState()",
  "function createMandate(bytes32 channelId, address agent, uint256 budget, uint256 tier1Cap, uint256 tier2Cap, uint16 maxPayments, uint64 duration) returns (uint256 id)",
  "function pay(uint256 id, address to, uint256 amount, bytes32 reasonHash) returns (uint256 paymentId)",
  "function checkPayment(uint256 id, address to, uint256 amount) view returns (bool ok, uint8 reason)",
  "function getMandate(uint256 id) view returns ((address owner, address agent, bytes32 channelId, uint256 budget, uint256 tier1Cap, uint256 tier2Cap, uint256 spent, uint64 expiresAt, uint16 maxPayments, uint16 paymentsMade, uint8 status))",
  "function capFor(uint256 id, address vendor) view returns (uint256)",
  "function remaining(uint256 id) view returns (uint256)",
  "function paymentsLeft(uint256 id) view returns (uint256)",
  "function timeLeft(uint256 id) view returns (uint256)",
  "function paymentInfo(uint256 paymentId) view returns (address vendor, address buyer, uint256 amount, uint64 paidAt)",
  "event MandateCreated(uint256 indexed id, address indexed owner, address indexed agent, bytes32 channelId, uint256 budget, uint256 tier1Cap, uint256 tier2Cap, uint16 maxPayments, uint64 expiresAt)",
  "event Paid(uint256 indexed id, uint256 indexed paymentId, address indexed vendor, uint256 amount, uint16 paymentNumber, uint8 tier, bytes32 reasonHash)",
  "error NoSuchMandate()",
  "error MandatePausedError()",
  "error MandateEndedError()",
  "error MandateExpired()",
  "error VendorNotEligible()",
  "error TierNotAllowed()",
  "error ZeroAmount()",
  "error OverTierCap()",
  "error PaymentLimitReached()",
  "error OverBudget()",
  "error NotAgent()",
  "error BadLimits()", "error InvalidAgent()", "error BadDuration()",
  "function token() view returns (address)", "function registry() view returns (address)",
]);

export const registryAbi = parseAbi([
  "function curator() view returns (address)",
  "function addVendor(address vendor, string name, string agentCard)",
  "error AlreadyListed()",
  "error NotCurator()",
  "function activeVendors() view returns (address[] wallets, string[] names, uint8[] tiers)",
  "function tierOf(address vendor) view returns (uint8)",
  "function getVendor(address vendor) view returns ((string name, string agentCard, uint8 tier, uint16 positives, uint16 negatives, bool listed))",
]);

export const receiptAbi = parseAbi([
  "function mintReceipt(uint256 paymentId, bytes32 proofHash)",
  "function review(uint256 paymentId, bool positive)",
  "function negativeDelay() view returns (uint64)",
  "function reviewed(uint256) view returns (bool)",
  "function proofOf(uint256) view returns (bytes32)",
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)",
  "error NotBuyer()", "error AlreadyReviewed()", "error ReceiptMissing()", "error TooEarly()", "error NoSuchPayment()",
]);
