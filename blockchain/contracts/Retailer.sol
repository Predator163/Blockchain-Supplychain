// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./SupplyChain.sol";
import "./ValidationLibrary.sol";

contract Retailer {
    SupplyChain private supplyChain;

    // Track used Business License Numbers/Tax IDs to prevent duplicates
    mapping(string => bool) private usedLicenseTaxIds;
    // Track used Aadhaar hashes to prevent duplicates
    mapping(string => bool) private usedAadhaarHashes;
    // Track used email addresses to prevent duplicates
    mapping(string => bool) private usedEmails;
    // Counter for unique retailer IDs
    uint256 private retailerCounter;

    // ---------------- STRUCT ----------------
    struct RetailerInfo {
        uint256 retailerId;
        string storeChainLegalName;
        string storeNumber; // Optional, for chain stores
        string primaryContactName;
        string storePhoneNumber;
        string retailerType; // Enum-like: Supermarket, Grocery Store, etc.
        string storeDescription; // Optional
        string physicalStoreAddress;
        string city;
        string stateProvince;
        string postalCode;
        string businessLicenseTaxId; // Optional
        string aadhaarHash; // Hashed off-chain for privacy
        string email;
        bool registered;
    }

    // Mapping retailerId → RetailerInfo
    mapping(uint256 => RetailerInfo) private retailers;

    // ---------------- EVENTS ----------------
    event RetailerRegistered(
        uint256 indexed retailerId,
        string storeChainLegalName,
        string primaryContactName,
        string physicalStoreAddress,
        string businessLicenseTaxId,
        string aadhaarHash,
        string email
    );

    // ---------------- CONSTRUCTOR ----------------
    constructor(address _supplyChainAddress) {
        supplyChain = SupplyChain(_supplyChainAddress);
        retailerCounter = 0;
    }

    // ---------------- VALIDATION HELPERS ----------------
    function isValidRetailerType(string memory retailerType) private pure returns (bool) {
        bytes memory rt = bytes(retailerType);
        return keccak256(rt) == keccak256(bytes("Supermarket")) ||
               keccak256(rt) == keccak256(bytes("Hypermarket")) ||
               keccak256(rt) == keccak256(bytes("Grocery Store")) ||
               keccak256(rt) == keccak256(bytes("Farmers Market Stall")) ||
               keccak256(rt) == keccak256(bytes("Specialty Food Store")) ||
               keccak256(rt) == keccak256(bytes("Restaurant")) ||
               keccak256(rt) == keccak256(bytes("Cafe")) ||
               keccak256(rt) == keccak256(bytes("Others"));
    }

    function isValidEmail(string memory email) private view returns (bool) {
        return bytes(email).length > 0 && !usedEmails[email];
    }

    // ---------------- REGISTER RETAILER ----------------
    function registerRetailer(
        string memory storeChainLegalName,
        string memory storeNumber, // Optional
        string memory primaryContactName,
        string memory storePhoneNumber,
        string memory retailerType, // Optional
        string memory storeDescription, // Optional
        string memory physicalStoreAddress,
        string memory city,
        string memory stateProvince,
        string memory postalCode,
        string memory businessLicenseTaxId, // Optional
        string memory aadhaarHash,
        string memory email
    ) public returns (uint256) {
        require(bytes(storeChainLegalName).length > 0, "Store/Chain legal name required");
        require(bytes(primaryContactName).length > 0, "Primary contact name required");
        require(bytes(storePhoneNumber).length > 0, "Store phone number required");
        // Validate retailer type if provided
        if (bytes(retailerType).length > 0) {
            require(isValidRetailerType(retailerType), "Invalid retailer type");
        }
        require(bytes(physicalStoreAddress).length > 0, "Physical store address required");
        require(bytes(city).length > 0, "City required");
        require(bytes(stateProvince).length > 0, "State/Province required");
        require(bytes(postalCode).length > 0, "Postal code required");
        require(
            ValidationLibrary.isValidOptionalTaxId(businessLicenseTaxId, usedLicenseTaxIds),
            "Invalid or already used Business License/Tax ID"
        );
        require(
            ValidationLibrary.isValidAadhaarHash(aadhaarHash, usedAadhaarHashes),
            "Invalid or already used Aadhaar hash"
        );
        require(isValidEmail(email), "Invalid or already used email");

        // Auto-generate retailer ID
        retailerCounter++;
        uint256 newRetailerId = retailerCounter;

        retailers[newRetailerId] = RetailerInfo(
            newRetailerId,
            storeChainLegalName,
            storeNumber,
            primaryContactName,
            storePhoneNumber,
            retailerType,
            storeDescription,
            physicalStoreAddress,
            city,
            stateProvince,
            postalCode,
            businessLicenseTaxId,
            aadhaarHash,
            email,
            true
        );

        // Mark Business License/Tax ID, Aadhaar hash, and email as used
        if (bytes(businessLicenseTaxId).length > 0) {
            usedLicenseTaxIds[businessLicenseTaxId] = true;
        }
        usedAadhaarHashes[aadhaarHash] = true;
        usedEmails[email] = true;

        emit RetailerRegistered(
            newRetailerId,
            storeChainLegalName,
            primaryContactName,
            physicalStoreAddress,
            businessLicenseTaxId,
            aadhaarHash,
            email
        );

        return newRetailerId;
    }

    // ---------------- VIEW FUNCTIONS ----------------
    function getRetailerInfo(uint256 retailerId) public view returns (RetailerInfo memory) {
        RetailerInfo memory retailer = retailers[retailerId];
        require(retailer.registered, "Retailer not registered");
        return retailer;
    }

    function isRegisteredRetailer(uint256 retailerId) public view returns (bool) {
        return retailers[retailerId].registered;
    }

    function getTotalRetailerCount() public view returns (uint256) {
        return retailerCounter;
    }
}