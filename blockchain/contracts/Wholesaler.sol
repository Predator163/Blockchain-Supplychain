// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./SupplyChain.sol";

contract Wholesaler {
    SupplyChain private supplyChain;

    // Track used Tax IDs to prevent duplicates
    mapping(string => bool) private usedTaxIds;

    // Track used Aadhaar hashes to prevent duplicates
    mapping(string => bool) private usedAadhaarHashes;

    // Counter for unique wholesaler IDs
    uint256 private wholesalerCounter;

    // ---------------- STRUCT ----------------
    struct WholesalerInfo {
        uint256 wholesalerId;
        string companyLegalName;
        string primaryContactName;
        string primaryContactTitle;
        string companyPhoneNumber;

        // Types of Wholesaler (Checkboxes)
        bool foodServiceDistributor;
        bool cashAndCarry;
        bool importExportSpecialist;
        bool regionalDistributor;

        // Categories of Products Typically Bought (Checkboxes)
        bool freshProduce;
        bool dairyAndEggs;
        bool meatAndPoultry;
        bool dryGoodsAndStaples;

        // Address Details
        string businessAddress;
        string city;
        string stateProvince;
        string postalCode;

        // Tax ID / Business License
        string taxId;

        // Aadhaar (Hashed off-chain for privacy)
        string aadhaarHash;

        bool registered;
    }

    // Mapping wholesalerId → WholesalerInfo
    mapping(uint256 => WholesalerInfo) private wholesalers;

    // ---------------- EVENTS ----------------
    event WholesalerRegistered(
        uint256 indexed wholesalerId,
        string companyLegalName,
        string primaryContactName,
        string businessAddress,
        string taxId,
        string aadhaarHash
    );

    // ---------------- CONSTRUCTOR ----------------
    constructor(address _supplyChainAddress) {
        supplyChain = SupplyChain(_supplyChainAddress);
        wholesalerCounter = 0;
    }

    // ---------------- VALIDATION HELPERS ----------------
    function isValidTaxId(string memory taxId) private view returns (bool) {
        return bytes(taxId).length > 0 && !usedTaxIds[taxId];
    }

    function isValidAadhaar(string memory aadhaarHash) private view returns (bool) {
        return bytes(aadhaarHash).length > 0 && !usedAadhaarHashes[aadhaarHash];
    }

    // ---------------- REGISTER WHOLESALER ----------------
    function registerWholesaler(
        string memory companyLegalName,
        string memory primaryContactName,
        string memory primaryContactTitle,
        string memory companyPhoneNumber,
        bool foodServiceDistributor,
        bool cashAndCarry,
        bool importExportSpecialist,
        bool regionalDistributor,
        bool freshProduce,
        bool dairyAndEggs,
        bool meatAndPoultry,
        bool dryGoodsAndStaples,
        string memory businessAddress,
        string memory city,
        string memory stateProvince,
        string memory postalCode,
        string memory taxId,
        string memory aadhaarHash
    ) public returns (uint256) {
        require(bytes(companyLegalName).length > 0, "Company legal name required");
        require(bytes(primaryContactName).length > 0, "Primary contact name required");
        require(bytes(primaryContactTitle).length > 0, "Primary contact title required");
        require(bytes(companyPhoneNumber).length > 0, "Company phone number required");

        // At least one type of wholesaler must be selected
        require(
            foodServiceDistributor || cashAndCarry || importExportSpecialist || regionalDistributor,
            "At least one wholesaler type must be selected"
        );

        // At least one product category must be selected
        require(
            freshProduce || dairyAndEggs || meatAndPoultry || dryGoodsAndStaples,
            "At least one product category must be selected"
        );

        require(bytes(businessAddress).length > 0, "Business address required");
        require(bytes(city).length > 0, "City required");
        require(bytes(stateProvince).length > 0, "State/Province required");
        require(bytes(postalCode).length > 0, "Postal code required");

        require(isValidTaxId(taxId), "Invalid or already used Tax ID");
        require(isValidAadhaar(aadhaarHash), "Invalid or already used Aadhaar");

        // Auto-generate wholesaler ID
        wholesalerCounter++;
        uint256 newWholesalerId = wholesalerCounter;

        wholesalers[newWholesalerId] = WholesalerInfo(
            newWholesalerId,
            companyLegalName,
            primaryContactName,
            primaryContactTitle,
            companyPhoneNumber,
            foodServiceDistributor,
            cashAndCarry,
            importExportSpecialist,
            regionalDistributor,
            freshProduce,
            dairyAndEggs,
            meatAndPoultry,
            dryGoodsAndStaples,
            businessAddress,
            city,
            stateProvince,
            postalCode,
            taxId,
            aadhaarHash,
            true
        );

        usedTaxIds[taxId] = true;
        usedAadhaarHashes[aadhaarHash] = true;

        emit WholesalerRegistered(
            newWholesalerId,
            companyLegalName,
            primaryContactName,
            businessAddress,
            taxId,
            aadhaarHash
        );

        return newWholesalerId;
    }

    // ---------------- VIEW FUNCTIONS ----------------
    function getWholesalerInfo(uint256 wholesalerId) public view returns (WholesalerInfo memory) {
        WholesalerInfo memory wholesaler = wholesalers[wholesalerId];
        require(wholesaler.registered, "Wholesaler not registered");
        return wholesaler;
    }

    function isRegisteredWholesaler(uint256 wholesalerId) public view returns (bool) {
        return wholesalers[wholesalerId].registered;
    }

    function getTotalWholesalerCount() public view returns (uint256) {
        return wholesalerCounter;
    }
}
