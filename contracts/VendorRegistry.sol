// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract VendorRegistry {
    struct Vendor {
        string name;
        string agentCard;
        uint8 tier;
        uint16 positives;
        uint16 negatives;
        bool listed;
    }

    uint8 public constant DEFAULT_TIER = 1;
    uint8 public constant MAX_TIER = 2;

    address public curator;
    address public reviewer;
    uint16 public demotionThreshold = 1;

    address[] private _list;
    mapping(address => Vendor) private _vendors;
    mapping(address => uint256) private _index;

    event VendorAdded(address indexed vendor, string name, string agentCard);
    event VendorUpdated(address indexed vendor, string name, string agentCard);
    event VendorRemoved(address indexed vendor);
    event TierChanged(address indexed vendor, uint8 oldTier, uint8 newTier);
    event ReviewApplied(address indexed vendor, bool positive, uint16 positives, uint16 negatives);
    event CuratorChanged(address indexed oldCurator, address indexed newCurator);
    event ReviewerChanged(address indexed reviewer);
    event DemotionThresholdChanged(uint16 threshold);

    error NotCurator();
    error NotReviewer();
    error ZeroAddress();
    error AlreadyListed();
    error NotListed();
    error BadVendorInfo();
    error BadTier();
    error BadThreshold();

    modifier onlyCurator() {
        if (msg.sender != curator) revert NotCurator();
        _;
    }

    constructor(address curator_) {
        if (curator_ == address(0)) revert ZeroAddress();
        curator = curator_;
    }

    function addVendor(address vendor, string calldata name, string calldata agentCard) external onlyCurator {
        _add(vendor, name, agentCard, DEFAULT_TIER);
    }

    function addVendorWithTier(address vendor, string calldata name, string calldata agentCard, uint8 tier)
        external
        onlyCurator
    {
        if (tier > MAX_TIER) revert BadTier();
        _add(vendor, name, agentCard, tier);
    }

    function updateVendor(address vendor, string calldata name, string calldata agentCard) external onlyCurator {
        if (!_vendors[vendor].listed) revert NotListed();
        _checkInfo(name, agentCard);
        _vendors[vendor].name = name;
        _vendors[vendor].agentCard = agentCard;
        emit VendorUpdated(vendor, name, agentCard);
    }

    function removeVendor(address vendor) external onlyCurator {
        Vendor storage v = _vendors[vendor];
        if (!v.listed) revert NotListed();
        _setTier(vendor, v, 0);
        uint256 i = _index[vendor] - 1;
        address last = _list[_list.length - 1];
        _list[i] = last;
        _index[last] = i + 1;
        _list.pop();
        delete _index[vendor];
        delete _vendors[vendor];
        emit VendorRemoved(vendor);
    }

    function _add(address vendor, string calldata name, string calldata agentCard, uint8 tier) internal {
        if (vendor == address(0)) revert ZeroAddress();
        _checkInfo(name, agentCard);
        if (_vendors[vendor].listed) revert AlreadyListed();
        _vendors[vendor] = Vendor(name, agentCard, tier, 0, 0, true);
        _list.push(vendor);
        _index[vendor] = _list.length;
        emit VendorAdded(vendor, name, agentCard);
        emit TierChanged(vendor, 0, tier);
    }

    function _checkInfo(string calldata name, string calldata agentCard) internal pure {
        if (bytes(name).length == 0 || bytes(name).length > 80 || bytes(agentCard).length > 200) revert BadVendorInfo();
    }

    function setTier(address vendor, uint8 tier) external onlyCurator {
        if (tier > MAX_TIER) revert BadTier();
        Vendor storage v = _vendors[vendor];
        if (!v.listed) revert NotListed();
        if (v.tier == 0 && tier > 0) v.negatives = 0;
        _setTier(vendor, v, tier);
    }

    function setReviewer(address newReviewer) external onlyCurator {
        if (newReviewer == address(0)) revert ZeroAddress();
        reviewer = newReviewer;
        emit ReviewerChanged(newReviewer);
    }

    function setDemotionThreshold(uint16 threshold) external onlyCurator {
        if (threshold == 0) revert BadThreshold();
        demotionThreshold = threshold;
        emit DemotionThresholdChanged(threshold);
    }

    function setCurator(address newCurator) external onlyCurator {
        if (newCurator == address(0)) revert ZeroAddress();
        emit CuratorChanged(curator, newCurator);
        curator = newCurator;
    }

    function applyReview(address vendor, bool positive) external {
        if (msg.sender != reviewer) revert NotReviewer();
        Vendor storage v = _vendors[vendor];
        if (!v.listed) return;
        if (positive) {
            if (v.positives < type(uint16).max) v.positives++;
            if (v.tier == DEFAULT_TIER) _setTier(vendor, v, MAX_TIER);
        } else {
            if (v.negatives < type(uint16).max) v.negatives++;
            if (v.tier > 0 && v.negatives >= demotionThreshold) _setTier(vendor, v, 0);
        }
        emit ReviewApplied(vendor, positive, v.positives, v.negatives);
    }

    function _setTier(address vendor, Vendor storage v, uint8 tier) internal {
        uint8 old = v.tier;
        if (old == tier) return;
        v.tier = tier;
        emit TierChanged(vendor, old, tier);
    }

    function tierOf(address vendor) external view returns (uint8) {
        return _vendors[vendor].tier;
    }

    function getVendor(address vendor) external view returns (Vendor memory) {
        return _vendors[vendor];
    }

    function vendorCount() external view returns (uint256) {
        return _list.length;
    }

    function activeVendors()
        external
        view
        returns (address[] memory wallets, string[] memory names, uint8[] memory tiers)
    {
        return _collect(true);
    }

    function allVendors()
        external
        view
        returns (address[] memory wallets, string[] memory names, uint8[] memory tiers)
    {
        return _collect(false);
    }

    function _collect(bool onlyActive)
        internal
        view
        returns (address[] memory wallets, string[] memory names, uint8[] memory tiers)
    {
        uint256 n;
        for (uint256 i = 0; i < _list.length; i++) {
            if (!onlyActive || _vendors[_list[i]].tier > 0) n++;
        }
        wallets = new address[](n);
        names = new string[](n);
        tiers = new uint8[](n);
        uint256 k;
        for (uint256 i = 0; i < _list.length; i++) {
            address a = _list[i];
            Vendor storage v = _vendors[a];
            if (!onlyActive || v.tier > 0) {
                wallets[k] = a;
                names[k] = v.name;
                tiers[k] = v.tier;
                k++;
            }
        }
    }
}