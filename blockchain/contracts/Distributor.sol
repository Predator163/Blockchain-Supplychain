// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./SupplyChain.sol";

contract Distributor {
    SupplyChain private supplyChain;
    mapping(string => bool) private usedTaxIds;

    // Counter for unique distributor IDs
    uint256 private distributorCounter;

    struct DistributorInfo {
        uint256 distributorId;
        string companyLegalName;
        string primaryContactName;
        string primaryContactTitle;
        string companyPhoneNumber;
        bool refrigeratedColdChain;
        bool dryGoods;
        bool bulkTransport;
        bool lastMileDelivery;
        bool storageWarehousing;
        bool longHaulTransportation;
        bool localDistribution;
        bool crossBorderLogistics;
        string companyHeadquartersAddress;
        string warehouseLocations;
        string geographicalAreasServiced;
        bool trackingCapabilities;
        string taxId;
        string motorCarrierNumber;
        bool registered;
    }

    mapping(uint256 => DistributorInfo) private distributors;

    event DistributorRegistered(
        uint256 indexed distributorId,
        string companyLegalName,
        string primaryContactName,
        string companyHeadquartersAddress,
        string taxId
    );

    constructor(address _supplyChainAddress) {
        supplyChain = SupplyChain(_supplyChainAddress);
        distributorCounter = 0;
    }

    // Validate Tax ID (non-empty, not already used)
    function isValidTaxId(string memory taxId) private view returns (bool) {
        return bytes(taxId).length > 0 && !usedTaxIds[taxId];
    }

    function registerDistributor(
        string memory companyLegalName,
        string memory primaryContactName,
        string memory primaryContactTitle,
        string memory companyPhoneNumber,
        bool refrigeratedColdChain,
        bool dryGoods,
        bool bulkTransport,
        bool lastMileDelivery,
        bool storageWarehousing,
        bool longHaulTransportation,
        bool localDistribution,
        bool crossBorderLogistics,
        string memory companyHeadquartersAddress,
        string memory warehouseLocations,
        string memory geographicalAreasServiced,
        bool trackingCapabilities,
        string memory taxId,
        string memory motorCarrierNumber
    ) public returns (uint256) {
        require(bytes(companyLegalName).length > 0, "Company legal name is required");
        require(bytes(primaryContactName).length > 0, "Primary contact name is required");
        require(bytes(primaryContactTitle).length > 0, "Primary contact title is required");
        require(bytes(companyPhoneNumber).length > 0, "Company phone number is required");
        require(
            refrigeratedColdChain || dryGoods || bulkTransport || lastMileDelivery,
            "At least one distributor type must be selected"
        );
        require(
            storageWarehousing || longHaulTransportation || localDistribution || crossBorderLogistics,
            "At least one service must be selected"
        );
        require(bytes(companyHeadquartersAddress).length > 0, "Company headquarters address is required");
        require(bytes(geographicalAreasServiced).length > 0, "Geographical areas serviced is required");
        require(isValidTaxId(taxId), "Invalid or already used Tax ID");

        // Auto-generate distributor ID
        distributorCounter++;
        uint256 newDistributorId = distributorCounter;

        distributors[newDistributorId] = DistributorInfo(
            newDistributorId,
            companyLegalName,
            primaryContactName,
            primaryContactTitle,
            companyPhoneNumber,
            refrigeratedColdChain,
            dryGoods,
            bulkTransport,
            lastMileDelivery,
            storageWarehousing,
            longHaulTransportation,
            localDistribution,
            crossBorderLogistics,
            companyHeadquartersAddress,
            warehouseLocations,
            geographicalAreasServiced,
            trackingCapabilities,
            taxId,
            motorCarrierNumber,
            true
        );

        usedTaxIds[taxId] = true;

        emit DistributorRegistered(
            newDistributorId,
            companyLegalName,
            primaryContactName,
            companyHeadquartersAddress,
            taxId
        );

        return newDistributorId;
    }

    function getDistributorInfo(uint256 distributorId) public view returns (DistributorInfo memory) {
        DistributorInfo memory distributor = distributors[distributorId];
        require(distributor.registered, "Distributor not registered");
        return distributor;
    }

    // Helper function to check if a distributor ID is registered
    function isRegisteredDistributor(uint256 distributorId) public view returns (bool) {
        return distributors[distributorId].registered;
    }
}
