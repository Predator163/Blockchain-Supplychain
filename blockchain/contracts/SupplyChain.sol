// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./ValidationLibrary.sol";

contract SupplyChain {
    using ValidationLibrary for *;

    address public deployer;

    constructor() {
        deployer = msg.sender;
    }

    // Farmer
    struct Farmer {
        uint32 id;
        string name;
        bytes32 aadhaarHash;
        string ipfsData; // Stores name, phone, farmName, farmAddress, city, state, postalCode on IPFS
        uint8 flags; // Bitmask: agreedTerms (bit 0), agreedPrivacy (bit 1), registered (bit 2)
    }

    mapping(address => Farmer) private farmers;
    mapping(bytes32 => bool) private usedAadhaar;
    mapping(uint32 => bytes32) private farmerIdToAadhaar;
    uint32 private farmerIdCounter;

    event FarmerRegistered(address indexed owner, uint32 indexed id, string ipfsData);

    // Distributor
    struct Distributor {
        uint32 id;
        string name;
        string location; // New field for on-chain storage
        string ipfsData; // Stores companyLegalName, contactName, title, phone, headquarters, warehouses, areasServiced
        uint8 services; // Bitmask: refrigeratedColdChain, dryGoods, bulkTransport, lastMileDelivery, storage, longHaul, local, crossBorder
        string taxId;
        string license;
        string motorCarrier;
        bool tracking;
        bool registered;
    }

    mapping(uint32 => Distributor) private distributors;
    mapping(address => uint32[]) private ownerToDistIds;
    mapping(string => bool) public usedTaxIds; // Changed to public
    mapping(string => bool) public usedLicenses; // Changed to public
    uint32 private distIdCounter;

    event DistributorRegistered(address indexed owner, uint32 indexed id, string name, string location, string ipfsData);

    // Wholesaler
    struct Wholesaler {
        uint32 id;
        string ipfsData; // Stores companyLegalName, contactName, title, phone, address, city, state, postalCode
        uint8 types; // Bitmask: foodService, cashAndCarry, importExport, regional
        uint8 products; // Bitmask: freshProduce, dairyAndEggs, meat, dryGoods
        string taxId;
        bytes32 aadhaarHash;
        bool registered;
    }

    mapping(uint32 => Wholesaler) private wholesalers;
    mapping(address => uint32[]) private ownerToWholeIds;
    mapping(string => bool) private usedWholeTaxIds;
    mapping(bytes32 => bool) private usedWholeAadhaar;
    uint32 private wholeIdCounter;

    event WholesalerRegistered(address indexed owner, uint32 indexed id, string ipfsData);

    // Retailer
    struct Retailer {
        uint32 id;
        string storeChainLegalName;
        string storeNumber; // Optional, for chain stores
        string primaryContactName;
        string storePhoneNumber;
        string retailerType; // Enum-like: Supermarket, Hypermarket, etc.
        string storeDescription; // Optional
        string physicalStoreAddress;
        string city;
        string stateProvince;
        string postalCode;
        string businessLicenseTaxId; // Optional
        string aadhaarHash;
        string email;
        bool registered;
    }

    mapping(uint32 => Retailer) private retailers;
    mapping(address => uint32[]) private ownerToRetailIds;
    mapping(string => bool) private usedRetailTaxIds;
    mapping(string => bool) private usedRetailAadhaar;
    mapping(string => bool) private usedRetailEmails;
    uint32 private retailIdCounter;

    event RetailerRegistered(
        uint32 indexed id,
        address indexed owner,
        string storeChainLegalName,
        string primaryContactName,
        string physicalStoreAddress,
        string businessLicenseTaxId,
        string aadhaarHash,
        string email
    );

    // Lot
    struct Lot {
        bytes32 id; // Unique Lot ID
        string crop;
        string variety;
        uint32 farmerId; // Links back to Farmer
        bytes32 aadhaarHash;
        string farmerName;
        string farmAddress; // Store real farm address
        string ipfsLocation; // Stores farmLocation, certification, qualityDoc, ipfsHash
        uint64 harvestDate;
        uint64 weight;
        string unit;
        bool closed;
    }

    mapping(bytes32 => Lot) private lots;
    mapping(bytes32 => uint32) private lotToDistId;

    event LotCreated(
        bytes32 indexed id,
        uint32 indexed farmerId,
        string crop,
        string farmAddress
    );
    event TransferRecorded(bytes32 indexed id, string fromFarm, string toFarm, uint64 pricePerKg);
    event QualityAttached(bytes32 indexed id, string ipfsHash, string grade);
    event LotClosed(bytes32 indexed id, string retailerFarm, string customerId);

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
        return bytes(email).length > 0 && !usedRetailEmails[email];
    }

    // Farmer Functions
    function registerFarmer(string memory name, string memory aadhaar, string memory ipfsData) public {
        require((farmers[msg.sender].flags & 0x04) == 0); // Not registered
        require(bytes(name).length > 0);
        require(aadhaar.isValidAadhaar());
        bytes32 hash = keccak256(abi.encodePacked(aadhaar));
        require(!usedAadhaar[hash]);
        require(bytes(ipfsData).length > 0);

        uint32 id = ++farmerIdCounter;
        farmers[msg.sender] = Farmer(id, name, hash, ipfsData, 0x07); // terms, privacy, registered
        usedAadhaar[hash] = true;
        farmerIdToAadhaar[id] = hash;
        emit FarmerRegistered(msg.sender, id, ipfsData);
    }

    function getFarmer(address addr) public view returns (Farmer memory) {
        require((farmers[addr].flags & 0x04) != 0);
        return farmers[addr];
    }

    function getFarmerIdByAadhaar(string memory a) public view returns (uint32) {
        bytes32 hash = keccak256(abi.encodePacked(a));
        for (uint32 i = 1; i <= farmerIdCounter; ++i) {
            if (farmerIdToAadhaar[i] == hash) return i;
        }
        revert();
    }

    // Distributor Functions
    function registerDistributor(
        string memory name,
        string memory location,
        string memory ipfsData,
        uint8 services,
        string memory taxId,
        string memory license,
        string memory motorCarrier,
        bool tracking
    ) public returns (uint32) {
        require(bytes(name).length > 0);
        require(bytes(location).length > 0);
        require(bytes(ipfsData).length > 0);
        require(services > 0);
        require(taxId.isValidTaxId(usedTaxIds));
        require(license.isValidLicense(usedLicenses));

        uint32 id = ++distIdCounter;
        distributors[id] = Distributor(id, name, location, ipfsData, services, taxId, license, motorCarrier, tracking, true);
        ownerToDistIds[msg.sender].push(id);
        usedTaxIds[taxId] = true;
        usedLicenses[license] = true;
        emit DistributorRegistered(msg.sender, id, name, location, ipfsData);
        return id;
    }

    function getDistributor(uint32 id) public view returns (Distributor memory) {
        require(distributors[id].registered);
        return distributors[id];
    }

    function getDistributorsByOwner(address owner) public view returns (uint32[] memory) {
        return ownerToDistIds[owner];
    }

    // Wholesaler Functions
    function registerWholesaler(
        string memory ipfsData,
        uint8 types,
        uint8 products,
        string memory taxId,
        string memory aadhaar
    ) public returns (uint32) {
        require(bytes(ipfsData).length > 0);
        require(types > 0);
        require(products > 0);
        require(taxId.isValidTaxId(usedWholeTaxIds));
        require(aadhaar.isValidAadhaar());
        bytes32 hash = keccak256(abi.encodePacked(aadhaar));
        require(!usedWholeAadhaar[hash]);

        uint32 id = ++wholeIdCounter;
        wholesalers[id] = Wholesaler(id, ipfsData, types, products, taxId, hash, true);
        ownerToWholeIds[msg.sender].push(id);
        usedWholeTaxIds[taxId] = true;
        usedWholeAadhaar[hash] = true;
        emit WholesalerRegistered(msg.sender, id, ipfsData);
        return id;
    }

    function getWholesaler(uint32 id) public view returns (Wholesaler memory) {
        require(wholesalers[id].registered);
        return wholesalers[id];
    }

    function getWholesalerIdsByOwner(address owner) public view returns (uint32[] memory) {
        return ownerToWholeIds[owner];
    }

    // Retailer Functions
    function registerRetailer(
        string memory storeChainLegalName,
        string memory storeNumber,
        string memory primaryContactName,
        string memory storePhoneNumber,
        string memory retailerType,
        string memory storeDescription,
        string memory physicalStoreAddress,
        string memory city,
        string memory stateProvince,
        string memory postalCode,
        string memory businessLicenseTaxId,
        string memory aadhaarHash,
        string memory email
    ) public returns (uint32) {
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
            businessLicenseTaxId.isValidOptionalTaxId(usedRetailTaxIds),
            "Invalid or already used Business License/Tax ID"
        );
        require(
            aadhaarHash.isValidAadhaarHash(usedRetailAadhaar),
            "Invalid or already used Aadhaar hash"
        );
        require(isValidEmail(email), "Invalid or already used email");

        uint32 id = ++retailIdCounter;
        retailers[id] = Retailer(
            id,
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
        ownerToRetailIds[msg.sender].push(id);
        if (bytes(businessLicenseTaxId).length > 0) usedRetailTaxIds[businessLicenseTaxId] = true;
        usedRetailAadhaar[aadhaarHash] = true;
        usedRetailEmails[email] = true;

        emit RetailerRegistered(
            id,
            msg.sender,
            storeChainLegalName,
            primaryContactName,
            physicalStoreAddress,
            businessLicenseTaxId,
            aadhaarHash,
            email
        );
        return id;
    }

    function getRetailer(uint32 id) public view returns (Retailer memory) {
        require(retailers[id].registered, "Retailer not registered");
        return retailers[id];
    }

    function getRetailerIdsByOwner(address owner) public view returns (uint32[] memory) {
        return ownerToRetailIds[owner];
    }

    // Lot Functions
    function registerLot(
        string memory crop,
        string memory variety,
        uint64 harvestDate,
        uint64 weight,
        string memory unit,
        string memory ipfsLocation,
        string memory farmAddress
    ) public returns (bytes32) {
        require((farmers[msg.sender].flags & 0x04) != 0, "Farmer not registered");
        require(bytes(crop).length > 0, "Crop required");
        require(bytes(variety).length > 0, "Variety required");
        require(harvestDate > 0, "Invalid harvest date");
        require(weight > 0, "Invalid weight");
        require(bytes(unit).length > 0, "Unit required");
        require(bytes(farmAddress).length > 0, "Farm address required");

        bytes32 id = keccak256(abi.encodePacked(msg.sender, block.timestamp, crop));
        Farmer memory f = farmers[msg.sender];
        lots[id] = Lot(
            id,
            crop,
            variety,
            f.id,
            f.aadhaarHash,
            f.name,
            farmAddress,
            ipfsLocation,
            harvestDate,
            weight,
            unit,
            false
        );
        emit LotCreated(id, f.id, crop, farmAddress);
        return id;
    }

    function getLot(bytes32 id) public view returns (Lot memory) {
        require(lots[id].id != 0, "Lot not found");
        return lots[id];
    }

    function recordTransfer(
        bytes32 id,
        string memory toFarmAddress,
        uint64 pricePerKg,
        uint64 weight
    ) public {
        require(lots[id].id != 0, "Lot not found");
        require(!lots[id].closed, "Lot is closed");
        require(weight <= lots[id].weight, "Insufficient lot weight");
        string memory fromFarm = lots[id].farmAddress;
        lots[id].farmAddress = toFarmAddress; // update farm location
        lots[id].weight -= weight;
        emit TransferRecorded(id, fromFarm, toFarmAddress, pricePerKg);
    }

    function attachQuality(bytes32 id, string memory ipfs, string memory grade) public {
        require(lots[id].id != 0, "Lot not found");
        require(!lots[id].closed, "Lot closed");
        require(bytes(ipfs).length > 0, "IPFS required");
        require(bytes(grade).length > 0, "Grade required");
        emit QualityAttached(id, ipfs, grade);
    }

    function closeLot(bytes32 id, string memory customerId) public {
        require(lots[id].id != 0, "Lot not found");
        require(!lots[id].closed, "Lot already closed");
        require(bytes(customerId).length > 0, "Customer ID required");
        lots[id].closed = true;
        emit LotClosed(id, lots[id].farmAddress, customerId);
    }
}