// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IVendorTiers {
    function tierOf(address vendor) external view returns (uint8);
}

contract SentinelMandate is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Active,
        Paused,
        Revoked,
        Closed
    }

    enum Reason {
        Ok,
        NoSuchMandate,
        Paused,
        Ended,
        Expired,
        VendorNotEligible,
        TierNotAllowed,
        ZeroAmount,
        OverTierCap,
        PaymentLimitReached,
        OverBudget
    }

    struct Mandate {
        address owner;
        address agent;
        bytes32 channelId;
        uint256 budget;
        uint256 tier1Cap;
        uint256 tier2Cap;
        uint256 spent;
        uint64 expiresAt;
        uint16 maxPayments;
        uint16 paymentsMade;
        Status status;
    }

    struct Payment {
        uint256 mandateId;
        address vendor;
        address buyer;
        uint256 amount;
        uint64 paidAt;
        uint8 tier;
    }

    struct Terms {
        bytes32 channelId;
        address agent;
        uint256 budget;
        uint256 tier1Cap;
        uint256 tier2Cap;
        uint16 maxPayments;
        uint64 duration;
    }

    uint64 public constant MIN_DURATION = 1 hours;
    uint64 public constant MAX_DURATION = 30 days;

    IERC20 public immutable token;
    IVendorTiers public immutable registry;

    uint256 public nextId = 1;
    uint256 public nextPaymentId = 1;

    mapping(uint256 => Mandate) private _mandates;
    mapping(uint256 => Payment) private _payments;

    event MandateCreated(
        uint256 indexed id,
        address indexed owner,
        address indexed agent,
        bytes32 channelId,
        uint256 budget,
        uint256 tier1Cap,
        uint256 tier2Cap,
        uint16 maxPayments,
        uint64 expiresAt
    );
    event Paid(
        uint256 indexed id,
        uint256 indexed paymentId,
        address indexed vendor,
        uint256 amount,
        uint16 paymentNumber,
        uint8 tier,
        bytes32 reasonHash
    );
    event MandatePaused(uint256 indexed id);
    event MandateResumed(uint256 indexed id);
    event AgentChanged(uint256 indexed id, address indexed oldAgent, address indexed newAgent);
    event MandateEnded(uint256 indexed id, Status status, uint256 refunded);

    error ZeroAddress();
    error InvalidAgent();
    error BadLimits();
    error BadDuration();
    error NotOwner();
    error NotAgent();
    error NotExpired();
    error WrongState();
    error UnexpectedReceivedAmount();
    error NoSuchMandate();
    error MandatePausedError();
    error MandateEndedError();
    error MandateExpired();
    error VendorNotEligible();
    error TierNotAllowed();
    error ZeroAmount();
    error OverTierCap();
    error PaymentLimitReached();
    error OverBudget();

    constructor(IERC20 token_, IVendorTiers registry_) {
        if (address(token_) == address(0) || address(registry_) == address(0)) revert ZeroAddress();
        token = token_;
        registry = registry_;
    }

    function createMandate(
        bytes32 channelId,
        address agent,
        uint256 budget,
        uint256 tier1Cap,
        uint256 tier2Cap,
        uint16 maxPayments,
        uint64 duration
    ) external nonReentrant returns (uint256 id) {
        id = _create(Terms(channelId, agent, budget, tier1Cap, tier2Cap, maxPayments, duration));
    }

    function createMandateWithPermit(
        Terms calldata t,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant returns (uint256 id) {
        try IERC20Permit(address(token)).permit(msg.sender, address(this), t.budget, deadline, v, r, s) {} catch {}
        id = _create(t);
    }

    function _create(Terms memory t) internal returns (uint256 id) {
        if (t.agent == address(0) || t.agent == msg.sender || t.agent == address(this)) revert InvalidAgent();
        if (registry.tierOf(t.agent) != 0) revert InvalidAgent();
        if (
            t.budget == 0 || t.maxPayments == 0 || (t.tier1Cap == 0 && t.tier2Cap == 0) || t.tier1Cap > t.budget
                || t.tier2Cap > t.budget
        ) revert BadLimits();
        if (t.duration < MIN_DURATION || t.duration > MAX_DURATION) revert BadDuration();

        id = nextId++;
        uint64 expiresAt = uint64(block.timestamp) + t.duration;

        _mandates[id] = Mandate({
            owner: msg.sender,
            agent: t.agent,
            channelId: t.channelId,
            budget: t.budget,
            tier1Cap: t.tier1Cap,
            tier2Cap: t.tier2Cap,
            spent: 0,
            expiresAt: expiresAt,
            maxPayments: t.maxPayments,
            paymentsMade: 0,
            status: Status.Active
        });

        emit MandateCreated(
            id, msg.sender, t.agent, t.channelId, t.budget, t.tier1Cap, t.tier2Cap, t.maxPayments, expiresAt
        );

        uint256 balBefore = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), t.budget);
        if (token.balanceOf(address(this)) - balBefore != t.budget) revert UnexpectedReceivedAmount();
    }

    function pay(uint256 id, address to, uint256 amount, bytes32 reasonHash)
        external
        nonReentrant
        returns (uint256 paymentId)
    {
        Mandate storage m = _mandates[id];
        if (msg.sender != m.agent) revert NotAgent();

        (Reason r, uint8 tier) = _validate(m, to, amount);
        if (r != Reason.Ok) _revertFor(r);

        m.spent += amount;
        m.paymentsMade += 1;
        paymentId = nextPaymentId++;
        _payments[paymentId] = Payment(id, to, m.owner, amount, uint64(block.timestamp), tier);
        emit Paid(id, paymentId, to, amount, m.paymentsMade, tier, reasonHash);

        token.safeTransfer(to, amount);
    }

    function checkPayment(uint256 id, address to, uint256 amount) external view returns (bool ok, Reason reason) {
        (reason,) = _validate(_mandates[id], to, amount);
        ok = reason == Reason.Ok;
    }

    function _validate(Mandate storage m, address to, uint256 amount) internal view returns (Reason, uint8) {
        Status s = m.status;
        if (s == Status.None) return (Reason.NoSuchMandate, 0);
        if (s == Status.Paused) return (Reason.Paused, 0);
        if (s != Status.Active) return (Reason.Ended, 0);
        if (block.timestamp >= m.expiresAt) return (Reason.Expired, 0);
        if (to == m.agent || to == m.owner || to == address(this)) return (Reason.VendorNotEligible, 0);
        uint8 tier = registry.tierOf(to);
        if (tier == 0) return (Reason.VendorNotEligible, 0);
        uint256 cap = tier == 1 ? m.tier1Cap : m.tier2Cap;
        if (cap == 0) return (Reason.TierNotAllowed, tier);
        if (amount == 0) return (Reason.ZeroAmount, tier);
        if (amount > cap) return (Reason.OverTierCap, tier);
        if (m.paymentsMade >= m.maxPayments) return (Reason.PaymentLimitReached, tier);
        if (m.spent + amount > m.budget) return (Reason.OverBudget, tier);
        return (Reason.Ok, tier);
    }

    function _revertFor(Reason r) internal pure {
        if (r == Reason.NoSuchMandate) revert NoSuchMandate();
        if (r == Reason.Paused) revert MandatePausedError();
        if (r == Reason.Ended) revert MandateEndedError();
        if (r == Reason.Expired) revert MandateExpired();
        if (r == Reason.VendorNotEligible) revert VendorNotEligible();
        if (r == Reason.TierNotAllowed) revert TierNotAllowed();
        if (r == Reason.ZeroAmount) revert ZeroAmount();
        if (r == Reason.OverTierCap) revert OverTierCap();
        if (r == Reason.PaymentLimitReached) revert PaymentLimitReached();
        revert OverBudget();
    }

    function pause(uint256 id) external {
        Mandate storage m = _ownedBy(id);
        if (m.status != Status.Active) revert WrongState();
        m.status = Status.Paused;
        emit MandatePaused(id);
    }

    function resume(uint256 id) external {
        Mandate storage m = _ownedBy(id);
        if (m.status != Status.Paused) revert WrongState();
        m.status = Status.Active;
        emit MandateResumed(id);
    }

    function revoke(uint256 id) external nonReentrant {
        Mandate storage m = _ownedBy(id);
        if (m.status != Status.Active && m.status != Status.Paused) revert WrongState();
        _end(id, m, Status.Revoked);
    }

    function closeExpired(uint256 id) external nonReentrant {
        Mandate storage m = _mandates[id];
        if (m.status != Status.Active && m.status != Status.Paused) revert WrongState();
        if (block.timestamp < m.expiresAt) revert NotExpired();
        _end(id, m, Status.Closed);
    }

    function setAgent(uint256 id, address newAgent) external {
        Mandate storage m = _ownedBy(id);
        if (m.status != Status.Active && m.status != Status.Paused) revert WrongState();
        if (
            newAgent == address(0) || newAgent == m.owner || newAgent == address(this)
                || registry.tierOf(newAgent) != 0
        ) revert InvalidAgent();
        emit AgentChanged(id, m.agent, newAgent);
        m.agent = newAgent;
    }

    function _ownedBy(uint256 id) internal view returns (Mandate storage m) {
        m = _mandates[id];
        if (m.status == Status.None) revert NoSuchMandate();
        if (msg.sender != m.owner) revert NotOwner();
    }

    function _end(uint256 id, Mandate storage m, Status newStatus) internal {
        uint256 refund = m.budget - m.spent;
        m.status = newStatus;
        emit MandateEnded(id, newStatus, refund);
        if (refund > 0) token.safeTransfer(m.owner, refund);
    }

    function getMandate(uint256 id) external view returns (Mandate memory) {
        return _mandates[id];
    }

    function getPayment(uint256 paymentId) external view returns (Payment memory) {
        return _payments[paymentId];
    }

    function paymentInfo(uint256 paymentId)
        external
        view
        returns (address vendor, address buyer, uint256 amount, uint64 paidAt)
    {
        Payment storage p = _payments[paymentId];
        return (p.vendor, p.buyer, p.amount, p.paidAt);
    }

    function capFor(uint256 id, address vendor) external view returns (uint256) {
        uint8 tier = registry.tierOf(vendor);
        if (tier == 0) return 0;
        return tier == 1 ? _mandates[id].tier1Cap : _mandates[id].tier2Cap;
    }

    function remaining(uint256 id) public view returns (uint256) {
        Mandate storage m = _mandates[id];
        if (m.status != Status.Active && m.status != Status.Paused) return 0;
        return m.budget - m.spent;
    }

    function paymentsLeft(uint256 id) external view returns (uint256) {
        Mandate storage m = _mandates[id];
        if (m.status != Status.Active && m.status != Status.Paused) return 0;
        return m.maxPayments - m.paymentsMade;
    }

    function timeLeft(uint256 id) external view returns (uint256) {
        Mandate storage m = _mandates[id];
        if (m.status != Status.Active && m.status != Status.Paused) return 0;
        return block.timestamp >= m.expiresAt ? 0 : m.expiresAt - block.timestamp;
    }
}