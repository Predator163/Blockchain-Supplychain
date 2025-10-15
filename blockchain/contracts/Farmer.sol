// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import "./SupplyChain.sol";

contract Farmer {
    SupplyChain private supplyChain;
    uint256 private farmerIdCounter; // Counter for generating unique farmer IDs
    mapping(string => bool) private usedAadhaarNumbers; // Track used Aadhaar numbers
    mapping(uint256 => string) private farmerIdToAadhaar; // Map farmerId to Aadhaar

    struct FarmerInfo {
        uint256 farmerId; // Auto-generated unique ID
        string name;
        string phoneNumber;
        string aadhaarNumber; // 12-digit Indian Aadhaar number
        string farmName; // Optional
        string farmAddress;
        string city;
        string state;
        string postalCode;
        bool agreedToTerms; // Checkbox
        bool agreedToPrivacy; // Checkbox
        bool registered;
    }

    mapping(uint256 => FarmerInfo) public farmers; // Keyed by farmerId
    mapping(address => uint256) public addressToFarmerId; // Map user address to farmerId

    event FarmerRegistered(
        uint256 indexed farmerId,
        string aadhaarNumber,
        string name,
        string farmName,
        string farmAddress
    );

    constructor(address _supplyChainAddress) {
        supplyChain = SupplyChain(_supplyChainAddress);
        farmerIdCounter = 1; // Start IDs from 1
    }

    // Validate Aadhaar number (12 digits, numeric only)
    function isValidAadhaar(string memory aadhaarNumber) private pure returns (bool) {
        bytes memory aadhaarBytes = bytes(aadhaarNumber);
        if (aadhaarBytes.length != 12) {
            return false;
        }
        for (uint256 i = 0; i < aadhaarBytes.length; i++) {
            if (aadhaarBytes[i] < '0' || aadhaarBytes[i] > '9') {
                return false;
            }
        }
        return true;
    }

    function registerFarmer(
        string memory name,
        string memory phoneNumber,
        string memory aadhaarNumber,
        string memory farmName,
        string memory farmAddress,
        string memory city,
        string memory state,
        string memory postalCode,
        bool agreedToTerms,
        bool agreedToPrivacy
    ) public {
        require(bytes(name).length > 0, "Name is required");
        require(bytes(phoneNumber).length > 0, "Phone number is required");
        require(isValidAadhaar(aadhaarNumber), "Invalid Aadhaar number: must be 12 digits");
        require(!usedAadhaarNumbers[aadhaarNumber], "Aadhaar already registered");
        require(bytes(farmAddress).length > 0, "Farm address is required");
        require(bytes(city).length > 0, "City is required");
        require(bytes(state).length > 0, "State is required");
        require(bytes(postalCode).length > 0, "Postal code is required");
        require(agreedToTerms, "Must agree to Terms & Conditions");
        require(agreedToPrivacy, "Must agree to Data Privacy & Blockchain Consent");
        require(addressToFarmerId[msg.sender] == 0, "Address already registered");

        uint256 newFarmerId = farmerIdCounter;
        farmers[newFarmerId] = FarmerInfo(
            newFarmerId,
            name,
            phoneNumber,
            aadhaarNumber,
            farmName,
            farmAddress,
            city,
            state,
            postalCode,
            agreedToTerms,
            agreedToPrivacy,
            true
        );
        addressToFarmerId[msg.sender] = newFarmerId;
        usedAadhaarNumbers[aadhaarNumber] = true;
        farmerIdToAadhaar[newFarmerId] = aadhaarNumber;
        farmerIdCounter++;

        emit FarmerRegistered(
            newFarmerId,
            aadhaarNumber,
            name,
            farmName,
            farmAddress
        );
    }

    function getFarmerInfo(uint256 farmerId) public view returns (
        uint256 _farmerId,
        string memory name,
        string memory phoneNumber,
        string memory aadhaarNumber,
        string memory farmName,
        string memory farmAddress,
        string memory city,
        string memory state,
        string memory postalCode,
        bool agreedToTerms,
        bool agreedToPrivacy,
        bool registered
    ) {
        FarmerInfo memory farmer = farmers[farmerId];
        require(farmer.registered, "Farmer not registered");
        return (
            farmer.farmerId,
            farmer.name,
            farmer.phoneNumber,
            farmer.aadhaarNumber,
            farmer.farmName,
            farmer.farmAddress,
            farmer.city,
            farmer.state,
            farmer.postalCode,
            farmer.agreedToTerms,
            farmer.agreedToPrivacy,
            farmer.registered
        );
    }

    // Helper function to get farmer ID by address
    function getFarmerIdByAddress(address user) public view returns (uint256) {
        uint256 farmerId = addressToFarmerId[user];
        require(farmerId != 0, "Address not registered");
        return farmerId;
    }

    // Helper function to get farmer ID by Aadhaar number
    function getFarmerIdByAadhaar(string memory aadhaarNumber) public view returns (uint256) {
        require(usedAadhaarNumbers[aadhaarNumber], "Aadhaar not registered");
        for (uint256 i = 1; i < farmerIdCounter; i++) {
            if (keccak256(bytes(farmerIdToAadhaar[i])) == keccak256(bytes(aadhaarNumber))) {
                return i;
            }
        }
        revert("Farmer ID not found for Aadhaar");
    }
}