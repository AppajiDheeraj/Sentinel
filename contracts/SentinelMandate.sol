// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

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
        PayeeNotInMandate,
        ZeroAmount,
        OverPaymentCap,
        PaymentLimitReached,
        OverBudget
    }

    struct Mandate {
        address owner;
        address agent;
        bytes32 channelId;
        uint256 budget;
        uint256 perPaymentCap;
        uint256 spent;
        uint64 expiresAt;
        uint16 maxPayments;
        uint16 paymentsMade;
        Status status;
    }

    struct Terms {
        bytes32 channelId;
        address agent;
        address[] payees;
        uint256 budget;
        uint256 perPaymentCap;
        uint16 maxPayments;
        uint64 duration;
    }

    uint256 public constant MAX_PAYEES = 20;
    uint64 public constant MIN_DURATION = 1 hours;
    uint64 public constant MAX_DURATION = 30 days;

    IERC20 public immutable token;

    uint256 public nextId = 1;

    mapping(uint256 => Mandate) private _mandates;
    mapping(uint256 => address[]) private _payees;
    mapping(uint256 => mapping(address => bool)) private _isPayee;

    event MandateCreated(
        uint256 indexed id,
        address indexed owner,
        address indexed agent,
        bytes32 channelId,
        uint256 budget,
        uint256 perPaymentCap,
        uint16 maxPayments,
        uint64 expiresAt
    );
    event PayeeAllowed(uint256 indexed id, address indexed payee);

    event Paid(
        uint256 indexed id,
        address indexed payee,
        uint256 amount,
        uint16 paymentNumber,
        bytes32 reasonHash
    );
    event MandatePaused(uint256 indexed id);
    event MandateResumed(uint256 indexed id);
    event AgentChanged(uint256 indexed id, address indexed oldAgent, address indexed newAgent);
    event MandateEnded(uint256 indexed id, Status status, uint256 refunded);

    error ZeroAddress();
    error InvalidAgent();
    error BadPayeeList();
    error DuplicatePayee();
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
    error PayeeNotInMandate();
    error ZeroAmount();
    error OverPaymentCap();
    error PaymentLimitReached();
    error OverBudget();

    constructor(IERC20 token_) {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
    }

    function createMandate(
        bytes32 channelId,
        address agent,
        address[] calldata payees,
        uint256 budget,
        uint256 perPaymentCap,
        uint16 maxPayments,
        uint64 duration
    ) external nonReentrant returns (uint256 id) {
        id = _create(Terms(channelId, agent, payees, budget, perPaymentCap, maxPayments, duration));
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
        if (t.payees.length == 0 || t.payees.length > MAX_PAYEES) revert BadPayeeList();
        if (t.budget == 0 || t.perPaymentCap == 0 || t.perPaymentCap > t.budget || t.maxPayments == 0) {
            revert BadLimits();
        }
        if (t.duration < MIN_DURATION || t.duration > MAX_DURATION) revert BadDuration();

        id = nextId++;
        uint64 expiresAt = uint64(block.timestamp) + t.duration;

        _mandates[id] = Mandate({
            owner: msg.sender,
            agent: t.agent,
            channelId: t.channelId,
            budget: t.budget,
            perPaymentCap: t.perPaymentCap,
            spent: 0,
            expiresAt: expiresAt,
            maxPayments: t.maxPayments,
            paymentsMade: 0,
            status: Status.Active
        });

        for (uint256 i = 0; i < t.payees.length; i++) {
            address p = t.payees[i];
            if (p == address(0) || p == t.agent || p == address(this)) revert BadPayeeList();
            if (_isPayee[id][p]) revert DuplicatePayee();
            _isPayee[id][p] = true;
            _payees[id].push(p);
            emit PayeeAllowed(id, p);
        }

        emit MandateCreated(
            id, msg.sender, t.agent, t.channelId, t.budget, t.perPaymentCap, t.maxPayments, expiresAt
        );

        uint256 balBefore = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), t.budget);
        if (token.balanceOf(address(this)) - balBefore != t.budget) revert UnexpectedReceivedAmount();
    }

    function pay(uint256 id, address to, uint256 amount, bytes32 reasonHash) external nonReentrant {
        Mandate storage m = _mandates[id];
        if (msg.sender != m.agent) revert NotAgent();

        Reason r = _validate(m, id, to, amount);
        if (r != Reason.Ok) _revertFor(r);

        m.spent += amount;
        m.paymentsMade += 1;
        emit Paid(id, to, amount, m.paymentsMade, reasonHash);

        token.safeTransfer(to, amount);
    }

    function checkPayment(uint256 id, address to, uint256 amount) external view returns (bool ok, Reason reason) {
        reason = _validate(_mandates[id], id, to, amount);
        ok = reason == Reason.Ok;
    }

    function _validate(Mandate storage m, uint256 id, address to, uint256 amount)
        internal
        view
        returns (Reason)
    {
        Status s = m.status;
        if (s == Status.None) return Reason.NoSuchMandate;
        if (s == Status.Paused) return Reason.Paused;
        if (s != Status.Active) return Reason.Ended;
        if (block.timestamp >= m.expiresAt) return Reason.Expired;
        if (!_isPayee[id][to]) return Reason.PayeeNotInMandate;
        if (amount == 0) return Reason.ZeroAmount;
        if (amount > m.perPaymentCap) return Reason.OverPaymentCap;
        if (m.paymentsMade >= m.maxPayments) return Reason.PaymentLimitReached;
        if (m.spent + amount > m.budget) return Reason.OverBudget;
        return Reason.Ok;
    }

    function _revertFor(Reason r) internal pure {
        if (r == Reason.NoSuchMandate) revert NoSuchMandate();
        if (r == Reason.Paused) revert MandatePausedError();
        if (r == Reason.Ended) revert MandateEndedError();
        if (r == Reason.Expired) revert MandateExpired();
        if (r == Reason.PayeeNotInMandate) revert PayeeNotInMandate();
        if (r == Reason.ZeroAmount) revert ZeroAmount();
        if (r == Reason.OverPaymentCap) revert OverPaymentCap();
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
        if (newAgent == address(0) || newAgent == m.owner || newAgent == address(this) || _isPayee[id][newAgent]) {
            revert InvalidAgent();
        }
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

    function getPayees(uint256 id) external view returns (address[] memory) {
        return _payees[id];
    }

    function isPayee(uint256 id, address who) external view returns (bool) {
        return _isPayee[id][who];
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