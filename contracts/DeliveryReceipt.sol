// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

interface IMandatePayments {
    function paymentInfo(uint256 paymentId)
        external
        view
        returns (address vendor, address buyer, uint256 amount, uint64 paidAt);
}

interface IVendorReviews {
    function applyReview(address vendor, bool positive) external;
}

contract DeliveryReceipt is ERC721 {
    IMandatePayments public immutable mandate;
    IVendorReviews public immutable registry;
    uint64 public immutable negativeDelay;

    mapping(uint256 => bytes32) public proofOf;
    mapping(uint256 => bool) public reviewed;

    event ReceiptMinted(uint256 indexed paymentId, address indexed vendor, address indexed buyer, bytes32 proofHash);
    event Reviewed(uint256 indexed paymentId, address indexed vendor, bool positive);

    error NoSuchPayment();
    error NotVendor();
    error NotBuyer();
    error AlreadyReviewed();
    error ReceiptMissing();
    error TooEarly();
    error ZeroAddress();

    constructor(IMandatePayments mandate_, IVendorReviews registry_, uint64 negativeDelay_)
        ERC721("Sentinel Delivery Receipt", "SDR")
    {
        if (address(mandate_) == address(0) || address(registry_) == address(0)) revert ZeroAddress();
        mandate = mandate_;
        registry = registry_;
        negativeDelay = negativeDelay_;
    }

    function mintReceipt(uint256 paymentId, bytes32 proofHash) external {
        (address vendor, address buyer,,) = mandate.paymentInfo(paymentId);
        if (vendor == address(0)) revert NoSuchPayment();
        if (msg.sender != vendor) revert NotVendor();
        proofOf[paymentId] = proofHash;
        _mint(buyer, paymentId);
        emit ReceiptMinted(paymentId, vendor, buyer, proofHash);
    }

    function review(uint256 paymentId, bool positive) external {
        (address vendor, address buyer,, uint64 paidAt) = mandate.paymentInfo(paymentId);
        if (vendor == address(0)) revert NoSuchPayment();
        if (msg.sender != buyer) revert NotBuyer();
        if (reviewed[paymentId]) revert AlreadyReviewed();
        if (positive) {
            if (_ownerOf(paymentId) != buyer) revert ReceiptMissing();
        } else if (block.timestamp < uint256(paidAt) + negativeDelay) {
            revert TooEarly();
        }
        reviewed[paymentId] = true;
        emit Reviewed(paymentId, vendor, positive);
        registry.applyReview(vendor, positive);
    }

    function tokenURI(uint256 paymentId) public view override returns (string memory) {
        _requireOwned(paymentId);
        (address vendor,, uint256 amount, uint64 paidAt) = mandate.paymentInfo(paymentId);
        bytes memory json = abi.encodePacked(
            '{"name":"Sentinel Delivery Receipt #',
            Strings.toString(paymentId),
            '","description":"Vendor-confirmed delivery for a Sentinel payment.","attributes":[',
            '{"trait_type":"Vendor","value":"',
            Strings.toHexString(vendor),
            '"},{"trait_type":"Amount (USDC units)","value":"',
            Strings.toString(amount),
            '"},{"trait_type":"Paid at","value":"',
            Strings.toString(paidAt),
            '"},{"trait_type":"Proof","value":"',
            Strings.toHexString(uint256(proofOf[paymentId]), 32),
            '"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(json));
    }
}