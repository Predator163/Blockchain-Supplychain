require("dotenv").config();
const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const { ethers, parseUnits, Interface } = require("ethers");
const Razorpay = require("razorpay");
const crypto = require("crypto");

const { init, db } = require("./db");
const { getContract, getProvider } = require("./contract");
const { uploadBuffer } = require("./ipfs");

const upload = multer(); // memory storage
const PORT = process.env.PORT || 5000;

// Initialize Razorpay
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

init();
const app = express();
app.use(cors());
app.use(bodyParser.json());

// Helper: Convert BigInt to string recursively
function bigIntToString(obj) {
  if (typeof obj === "bigint") return obj.toString();
  if (Array.isArray(obj)) return obj.map(bigIntToString);
  if (typeof obj === "object" && obj !== null) {
    return Object.fromEntries(
      Object.entries(obj).map(([k, v]) => [k, bigIntToString(v)])
    );
  }
  return obj;
}

// Helper: Calculate string byte length
function bytesLength(str) {
  return Buffer.from(str).length;
}

// Helper: Validate retailer type
function isValidRetailerType(retailerType) {
  const validTypes = [
    "Supermarket",
    "Hypermarket",
    "Grocery Store",
    "Farmers Market Stall",
    "Specialty Food Store",
    "Restaurant",
    "Cafe",
    "Others"
  ];
  return retailerType ? validTypes.includes(retailerType) : true;
}

/* ================================
   FARMERS
================================ */
app.post("/api/farmers/register", async (req, res) => {
  try {
    const {
      name,
      email,
      phoneNumber,
      aadhaarNumber,
      farmName,
      farmAddress,
      city,
      state,
      postalCode,
      agreedToTerms,
      agreedToPrivacy
    } = req.body;

    // Check if email exists (user is authenticated)
    if (!email) {
      throw new Error("User not authenticated. Please login first.");
    }

    // Validate required fields
    if (!name || !aadhaarNumber || !farmAddress || !city || !state || !postalCode || !agreedToTerms || !agreedToPrivacy) {
      throw new Error("Missing required fields");
    }

    // Check if farmer already exists with this email
    const existingFarmer = db.prepare(
      "SELECT * FROM farmers WHERE email = ?"
    ).get(email);

    if (existingFarmer) {
      throw new Error(`A farmer is already registered with this email: ${email}`);
    }

    // Prepare IPFS data
    const ipfsData = JSON.stringify({
      phoneNumber,
      farmName: farmName || "",
      farmAddress,
      city,
      state,
      postalCode
    });
    const ipfsHash = await uploadBuffer(Buffer.from(ipfsData), "farmer_data.json");

    const contract = getContract(); // Updated

    const tx = await contract.registerFarmer(
      name,
      aadhaarNumber,
      ipfsHash
    );

    const receipt = await tx.wait();
    const iface = contract.interface;
    const farmerRegisteredLog = receipt.logs
      .map((log) => { try { return iface.parseLog(log); } catch { return null; } })
      .find((parsed) => parsed && parsed.name === "FarmerRegistered");

    if (!farmerRegisteredLog) throw new Error("FarmerRegistered event not found");
    const farmerId = farmerRegisteredLog.args.id.toString();

    const stmt = db.prepare(`
      INSERT OR REPLACE INTO farmers (
        farmer_id, name, email, phone_number, aadhaar_hash, farm_name, farm_address,
        city, state, postal_code, agreed_to_terms, agreed_to_privacy, registered, tx_hash, ipfs_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      farmerId,
      name,
      email,
      phoneNumber,
      ethers.keccak256(ethers.toUtf8Bytes(aadhaarNumber)),
      farmName || "",
      farmAddress,
      city,
      state,
      postalCode,
      agreedToTerms ? 1 : 0,
      agreedToPrivacy ? 1 : 0,
      1,
      tx.hash,
      ipfsHash
    );

    res.json({ ok: true, farmerId, txHash: tx.hash });
  } catch (err) {
    console.error("Register farmer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/farmers/:address", async (req, res) => {
  try {
    const { address } = req.params;
    const contract = getContract(); // Updated

    const farmerInfo = await contract.getFarmer(address);

    const row = db.prepare(
      "SELECT * FROM farmers WHERE farmer_id = ?"
    ).get(farmerInfo.id.toString());

    res.json({
      ok: true,
      farmer: bigIntToString({
        id: farmerInfo.id,
        name: farmerInfo.name,
        aadhaarHash: farmerInfo.aadhaarHash,
        ipfsData: farmerInfo.ipfsData,
        flags: farmerInfo.flags
      }),
      dbRecord: row || null
    });
  } catch (err) {
    console.error("Get farmer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/farmers/aadhaar/:aadhaarNumber", async (req, res) => {
  try {
    const { aadhaarNumber } = req.params;
    const contract = getContract(); // Updated

    const farmerId = await contract.getFarmerIdByAadhaar(aadhaarNumber);

    res.json({
      ok: true,
      farmerId: farmerId.toString()
    });
  } catch (err) {
    console.error("Get farmer ID by Aadhaar error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/farmers/check/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const row = db.prepare("SELECT * FROM farmers WHERE email = ?").get(email);
    if (row && row.registered) {
      res.json({
        ok: true,
        email,
        registered: true,
        farmer: {
          id:row.farmer_id,
          name: row.name,
          email: row.email,
          phoneNumber: row.phone_number,
          aadhaarHash: row.aadhaar_hash,
          farmName: row.farm_name,
          farmAddress: row.farm_address,
          city: row.city,
          state: row.state,
          postalCode: row.postal_code,
        },
      });
    } else {
      res.json({ ok: true, email, registered: false });
    }
  } catch (err) {
    console.error("Check farmer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   LOTS
================================ */
app.post("/api/lots", upload.single("doc"), async (req, res) => {
  let contract = null;
  try {
    console.log("Received req.body:", req.body);
    console.log("Received req.file:", req.file ? req.file.originalname : "No file");

    const {
      crop,
      variety,
      harvestDate,
      weight,
      email,
      unit = "kg",
      certification = "none",
      qualityDoc = "",
    } = req.body;

    // Validate required fields
    const missingFields = [];
    if (!crop || (typeof crop === "string" && crop.trim() === "")) missingFields.push("crop");
    if (!variety || (typeof variety === "string" && variety.trim() === "")) missingFields.push("variety");
    if (!harvestDate) missingFields.push("harvestDate");
    if (!weight) missingFields.push("weight");
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) missingFields.push("email");
    if (missingFields.length > 0) {
      return res.status(400).json({ ok: false, error: `Missing or invalid required fields: ${missingFields.join(", ")}` });
    }

    // Validate weight and harvestDate
    const weightNum = parseInt(weight);
    if (isNaN(weightNum) || weightNum <= 0) {
      return res.status(400).json({ ok: false, error: "Weight must be a positive number" });
    }
    const harvestDateUnix = Math.floor(new Date(harvestDate).getTime() / 1000);
    if (isNaN(harvestDateUnix)) {
      return res.status(400).json({ ok: false, error: "Invalid harvest date format" });
    }

    // Get farmer by email
    const stmtFarmer = db.prepare(`
      SELECT farmer_id, name, aadhaar_hash, farm_address, email
      FROM farmers
      WHERE email = ?
    `);
    const farmerRecord = stmtFarmer.get(email);
    if (!farmerRecord) {
      return res.status(404).json({ ok: false, error: "Farmer not found for provided email" });
    }

    const farmAddress = farmerRecord.farm_address;
    console.log("Farmer farm_address:", farmAddress);
    if (!farmAddress || typeof farmAddress !== "string" || farmAddress.trim() === "") {
      return res.status(400).json({ ok: false, error: "Invalid or missing farm address" });
    }

    // Initialize contract
    console.log("Initializing contract for lot creation...");
    contract = getContract();
    
    if (!contract) {
      throw new Error("Failed to initialize contract - returned null/undefined");
    }
    
    console.log("Contract successfully initialized, address:", contract.target);

    // Check if farmer is registered on blockchain
    console.log("Checking farmer registration on blockchain...");
    try {
      const farmerOnChain = await contract.getFarmer(contract.runner.address);
      console.log("Farmer on blockchain:", farmerOnChain);
      
      // Convert BigInt to Number for bitwise operations - FIXED
      const flags = Number(farmerOnChain.flags);
      const isRegistered = (flags & 0x04) !== 0;
      
      console.log("Farmer flags:", flags, "Is registered:", isRegistered);
      
      if (!isRegistered) {
        return res.status(400).json({
          ok: false,
          error: "Farmer is not registered on blockchain. Please complete farmer registration first.",
          code: "FARMER_NOT_REGISTERED_ON_BLOCKCHAIN"
        });
      }
      
      console.log("✅ Farmer is registered on blockchain, proceeding with lot creation...");
      
    } catch (err) {
      console.log("Error checking farmer on blockchain:", err.message);
      return res.status(400).json({
        ok: false,
        error: "Farmer is not registered on blockchain. Please complete farmer registration first.",
        code: "FARMER_NOT_FOUND_ON_BLOCKCHAIN"
      });
    }

    // Handle file upload to IPFS
    let ipfsHash = "";
    if (req.file) {
      if (req.file.size > 10 * 1024 * 1024) {
        return res.status(400).json({ ok: false, error: "File size exceeds 10MB limit" });
      }
      if (!["application/pdf", "image/jpeg"].includes(req.file.mimetype)) {
        return res.status(400).json({ ok: false, error: "Only PDF and JPEG files are allowed" });
      }
      ipfsHash = await uploadBuffer(req.file.buffer, req.file.originalname);
    }

    // Prepare IPFS metadata
    const ipfsData = JSON.stringify({
      farmLocation: farmAddress,
      certification,
      qualityDoc,
      ipfsHash,
    });
    const ipfsLocation = await uploadBuffer(Buffer.from(ipfsData), "lot_data.json");
    if (!ipfsLocation || typeof ipfsLocation !== "string" || ipfsLocation.trim() === "") {
      return res.status(400).json({ ok: false, error: "Invalid or missing IPFS location" });
    }

    // Register lot on blockchain
    console.log("registerLot arguments:", {
      crop,
      variety,
      harvestDateUnix,
      weightNum,
      unit,
      ipfsLocation,
      farmAddress
    });

    // Estimate gas first
    console.log("Estimating gas...");
    const gasEstimate = await contract.registerLot.estimateGas(
      crop,
      variety,
      harvestDateUnix,
      weightNum,
      unit,
      ipfsLocation,
      farmAddress
    ).catch(err => {
      console.error("Gas estimation error:", err);
      if (err.reason === "Farmer not registered") {
        return res.status(400).json({
          ok: false,
          error: "Farmer is not registered on blockchain. Please complete farmer registration first.",
          code: "FARMER_NOT_REGISTERED"
        });
      }
      throw new Error(`Gas estimation failed: ${err.message}`);
    });

    console.log("Gas estimate:", gasEstimate.toString());

    // Execute transaction
    console.log("Calling contract.registerLot...");
    const tx = await contract.registerLot(
      crop,
      variety,
      harvestDateUnix,
      weightNum,
      unit,
      ipfsLocation,
      farmAddress,
      { gasLimit: Math.floor(Number(gasEstimate) * 1.2) } // Convert BigInt to Number
    );

    console.log("Transaction sent, waiting for confirmation...");
    const receipt = await tx.wait();
    const iface = contract.interface;

    const lotCreatedLog = receipt.logs
      .map((log) => {
        try {
          return iface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((parsed) => parsed && parsed.name === "LotCreated");

    if (!lotCreatedLog) {
      return res.status(500).json({ ok: false, error: "LotCreated event not found" });
    }
    const lotId = lotCreatedLog.args.id;

    // Insert into database with transaction
    db.exec("BEGIN TRANSACTION");
    try {
      const stmt = db.prepare(`
        INSERT INTO lots (
          lot_id, crop, variety, farmer_id, farmer_address, aadhaar_hash, farmer_name,
          ipfs_hash, harvest_date, weight, unit, certification, quality_doc, tx_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        lotId,
        crop,
        variety,
        farmerRecord.farmer_id,
        farmAddress,
        farmerRecord.aadhaar_hash,
        farmerRecord.name,
        ipfsLocation,
        harvestDate,
        weightNum,
        unit,
        certification,
        qualityDoc,
        tx.hash
      );
      db.exec("COMMIT");
    } catch (dbErr) {
      db.exec("ROLLBACK");
      throw new Error(`Database insert failed: ${dbErr.message}`);
    }

    res.json({ ok: true, lotId, txHash: tx.hash });
  } catch (err) {
    console.error("Create lot error:", {
      message: err.message,
      stack: err.stack,
      body: req.body,
      file: req.file ? req.file.originalname : "No file",
      contractStatus: contract ? "initialized" : "not initialized"
    });
    
    // Handle specific farmer registration error
    if (err.reason === "Farmer not registered" || err.message.includes("Farmer not registered")) {
      return res.status(400).json({
        ok: false,
        error: "Farmer is not registered on blockchain. Please complete farmer registration first.",
        code: "FARMER_NOT_REGISTERED"
      });
    }
    
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/lots/:lotId", async (req, res) => {
  try {
    const { lotId } = req.params;

    // Fetch lot from database
    const lot = db.prepare("SELECT * FROM lots WHERE lot_id = ?").get(lotId);
    if (!lot) {
      return res.status(404).json({ ok: false, error: "Lot not found in database" });
    }

    // Fetch lot from blockchain
    const contract = getContract();
    let lotInfo;
    try {
      lotInfo = await contract.getLot(lotId);
      if (!lotInfo || !lotInfo[0]) {
        return res.status(404).json({ ok: false, error: "Lot not found on blockchain" });
      }
    } catch (contractError) {
      console.error("Contract error:", contractError);
      return res.status(500).json({ ok: false, error: "Failed to fetch lot from blockchain" });
    }

    // Fetch transfers and filter invalid ones
    const transfers = db
      .prepare(`
        SELECT t.*, d.name AS fromName, r.store_chain_legal_name AS toName
        FROM transfers t
        LEFT JOIN distributors d ON t.distributor_id = d.distributor_id
        LEFT JOIN retailers r ON t.retailer_id = r.retailer_id
        WHERE t.lot_id = ?
        ORDER BY t.timestamp ASC
      `)
      .all(lotId)
      .filter(t => t.from_address && t.to_address && t.price_per_kg && t.weight && t.timestamp)
      .map((t) => ({
        from: t.from_address,
        to: t.to_address,
        fromName: t.fromName || "Unknown",
        toName: t.toName || "Unknown",
        pricePerKg: t.price_per_kg,
        weight: t.weight,
        timestamp: new Date(t.timestamp).getTime() / 1000,
      }));

    // Fetch quality checks and filter invalid ones
    const qualities = db
      .prepare("SELECT ipfs_hash, grade, timestamp FROM quality_checks WHERE lot_id = ? ORDER BY timestamp ASC")
      .all(lotId)
      .filter(q => q.ipfs_hash && q.grade && q.timestamp)
      .map((q) => ({
        grade: q.grade,
        timestamp: new Date(q.timestamp).getTime() / 1000,
        ipfsHash: q.ipfs_hash,
      }));

    // Fetch sales
    const sales = db
      .prepare(`
        SELECT s.*, r.store_chain_legal_name AS retailerName
        FROM sales s
        LEFT JOIN retailers r ON s.retailer_address = r.retailer_id
        WHERE s.lot_id = ?
        ORDER BY s.timestamp ASC
      `)
      .all(lotId)
      .map((s) => ({
        retailerEmail: s.retailer_address,
        retailerName: s.retailerName || "Unknown Retailer",
        customerEmail: s.customer_email,
        timestamp: s.timestamp,
        paymentStatus: s.payment_status,
        txHash: s.tx_hash,
      }));

    const blockchainLot = {
      lotId: lotInfo[0].toString(),
      crop: lotInfo[1],
      variety: lotInfo[2],
      farmerId: lotInfo[3].toString(),
      aadhaarHash: lotInfo[4],
      farmerName: lotInfo[5],
      farmAddress: lotInfo[6],
      ipfsLocation: lotInfo[7],
      harvestDate: lotInfo[8].toString(),
      weight: lotInfo[9].toString(),
      unit: lotInfo[10],
      closed: lotInfo[11],
    };

    res.json({
      ok: true,
      lot: {
        lotId: lot.lot_id,
        crop: lot.crop,
        variety: lot.variety,
        farmerId: lot.farmer_id,
        farmerName: lot.farmer_name,
        farmerAddress: lot.farmer_address,
        harvestDate: lot.harvest_date,
        weight: lot.weight,
        unit: lot.unit,
        certification: lot.certification,
        closed: blockchainLot.closed,
        blockchain: blockchainLot,
      },
      dbRecord: lot,
      transfers,
      qualities,
      sales,
      created: [],
    });
  } catch (err) {
    console.error("Lot fetch error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   TRANSFERS
================================ */
app.post("/api/transfers", async (req, res) => {
  try {
    const { lotId, to, pricePerKg, weight, payerPhone, payerEmail, distributorId } = req.body;

    // Validate required fields
    if (!lotId || !to || !pricePerKg || !weight) {
      throw new Error("Missing required fields: lotId, to, pricePerKg, weight");
    }
    if (isNaN(pricePerKg) || pricePerKg <= 0) {
      throw new Error("Price per kg must be a positive number");
    }
    if (isNaN(weight) || weight <= 0) {
      throw new Error("Weight must be a positive number");
    }

    const contract = getContract();
    const lotInfo = await contract.getLot(lotId);
    if (!lotInfo.id) {
      throw new Error("Lot not found");
    }
    if (lotInfo.closed) {
      throw new Error("Lot is closed");
    }
    if (parseFloat(weight) > parseFloat(lotInfo.weight)) {
      throw new Error("Requested weight exceeds available lot weight");
    }

    // Create Razorpay order
    const totalAmount = pricePerKg * weight;
    const order = await razorpay.orders.create({
      amount: Math.round(totalAmount * 100),
      currency: "INR",
      receipt: `transfer_${lotId}`,
      notes: { lotId, to, distributorId }
    });

    // Store pending payment
    const stmt = db.prepare(`
      INSERT INTO transfers (
        lot_id, from_address, to_address, price_per_kg, weight, timestamp,
        payment_id, payment_method, payment_status, distributor_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      lotId,
      lotInfo.farmAddress,
      to,
      pricePerKg,
      weight,
      new Date().toISOString(),
      order.id,
      "UPI",
      "pending",
      distributorId || ""
    );

    res.json({
      ok: true,
      orderId: order.id,
      amount: totalAmount,
      currency: "INR",
      key: process.env.RAZORPAY_KEY_ID
    });
  } catch (err) {
    console.error("Transfer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/api/transfers/verify", async (req, res) => {
  try {
    const { order_id, payment_id, signature } = req.body;

    if (!order_id || !payment_id || !signature) {
      throw new Error("Missing required fields");
    }

    // Verify Razorpay signature
    const crypto = require("crypto");
    const generatedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${order_id}|${payment_id}`)
      .digest("hex");

    if (generatedSignature !== signature) {
      throw new Error("Invalid payment signature");
    }

    // Fetch payment details
    const payment = await razorpay.payments.fetch(payment_id);
    if (payment.status !== "captured") {
      throw new Error("Payment not captured");
    }

    // Find pending transfer
    const transfer = db.prepare(
      "SELECT * FROM transfers WHERE payment_id = ? AND payment_status = 'pending'"
    ).get(order_id);

    if (!transfer) {
      throw new Error("No pending transfer found for order");
    }

    // Record transfer on blockchain
    const contract = getContract(); // Updated
    const tx = await contract.recordTransfer(
      transfer.lot_id,
      transfer.to_address,
      parseUnits(transfer.price_per_kg.toString(), 0),
      parseUnits(transfer.weight.toString(), 0)
    );

    const receipt = await tx.wait();

    // Update transfer with blockchain tx_hash and payment status
    const stmt = db.prepare(`
      UPDATE transfers
      SET payment_status = 'success', tx_hash = ?
      WHERE payment_id = ?
    `);
    stmt.run(tx.hash, order_id);

    res.json({ ok: true, txHash: tx.hash });
  } catch (err) {
    console.error("Transfer verification error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   SALES - FIXED VERSION
================================ */
app.post("/api/sales", async (req, res) => {
  try {
    const { lotId, customerEmail, totalAmount, payerPhone, payerEmail } = req.body;

    // Validate required fields
    if (!lotId || !customerEmail || !totalAmount) {
      throw new Error("Missing required fields");
    }

    // Validate totalAmount
    if (isNaN(totalAmount) || totalAmount <= 0) {
      throw new Error("Total amount must be a positive number");
    }

    // Verify customer email exists in users table
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(customerEmail);
    if (!user) {
      throw new Error("Customer email not found");
    }

    const contract = getContract();

    // Fetch lot from blockchain
    let lotInfo;
    try {
      lotInfo = await contract.getLot(lotId);
      console.log("Lot Info:", lotInfo);
      if (!lotInfo || !lotInfo.id) {
        throw new Error("Lot not found");
      }
      if (lotInfo.closed) {
        throw new Error("Lot is already closed");
      }
    } catch (contractError) {
      console.error("Contract error:", contractError);
      throw new Error("Failed to fetch lot from blockchain");
    }

    // Get retailer information from the current user (msg.sender)
    // Since we don't have owner in the lot, we'll use the current user as the retailer
    const retailerAddress = contract.runner.address;
    
    // Verify that the current user is a registered retailer
    const retailerCheck = db.prepare("SELECT * FROM retailers WHERE email = ?").get(user.email);
    if (!retailerCheck) {
      // Try to get retailer info from blockchain using current user address
      const provider = getProvider();
      const accounts = await provider.listAccounts();
      let isRetailer = false;
      
      for (const account of accounts) {
        if (account.address.toLowerCase() === retailerAddress.toLowerCase()) {
          try {
            const retailerIds = await contract.getRetailerIdsByOwner(account.address);
            if (retailerIds && retailerIds.length > 0) {
              isRetailer = true;
              break;
            }
          } catch (err) {
            // Continue checking other accounts
          }
        }
      }
      
      if (!isRetailer) {
        throw new Error("Current user is not a registered retailer");
      }
    }

    // Simulate Razorpay order creation for testing
    const mockOrderId = `mock_order_${crypto.randomBytes(8).toString("hex")}`;
    console.log("Mock Razorpay order created:", {
      id: mockOrderId,
      amount: totalAmount,
      currency: "INR",
      receipt: `sale_${lotId}`,
      notes: { lotId, customerEmail },
    });

    // Store pending sale
    const stmt = db.prepare(`
      INSERT INTO sales (
        lot_id, retailer_address, customer_email, timestamp,
        payment_id, payment_method, payment_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      lotId,
      retailerAddress,
      customerEmail,
      new Date().toISOString(),
      mockOrderId,
      "UPI",
      "pending"
    );

    res.json({
      ok: true,
      orderId: mockOrderId,
      amount: totalAmount,
      currency: "INR",
      key: "mock_razorpay_key_id",
    });
  } catch (err) {
    console.error("Sale error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/api/sales/verify", async (req, res) => {
  try {
    const { order_id, payment_id, signature } = req.body;

    if (!order_id || !payment_id || !signature) {
      throw new Error("Missing required fields");
    }

    // Use hardcoded mock signature for testing
    if (signature !== "mock_signature_for_testing") {
      throw new Error("Invalid mock payment signature");
    }

    // Simulate payment status check
    const mockPaymentStatus = "captured"; // Mock successful payment
    if (mockPaymentStatus !== "captured") {
      throw new Error("Payment not captured");
    }

    // Find pending sale
    const sale = db.prepare(
      "SELECT * FROM sales WHERE payment_id = ? AND payment_status = 'pending'"
    ).get(order_id);

    if (!sale) {
      throw new Error("No pending sale found for order");
    }

    // Close lot on blockchain
    const contract = getContract();
    const tx = await contract.closeLot(sale.lot_id, sale.customer_email);

    const receipt = await tx.wait();

    // Update sale with blockchain tx_hash and payment status
    const stmt = db.prepare(`
      UPDATE sales
      SET payment_status = 'success', tx_hash = ?
      WHERE payment_id = ?
    `);
    stmt.run(tx.hash, order_id);

    res.json({ ok: true, txHash: tx.hash });
  } catch (err) {
    console.error("Sale verification error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   DISTRIBUTORS
================================ */
app.post("/api/distributors/register", async (req, res) => {
  try {
    const {
      name,
      email,
      location,
      licenseNumber,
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
      motorCarrierNumber
    } = req.body;

    // Validate required fields
    if (!email) {
      throw new Error("User not authenticated. Please login first.");
    }
    if (!name || !location || !companyLegalName || !primaryContactName || !primaryContactTitle || !companyPhoneNumber || !companyHeadquartersAddress || !geographicalAreasServiced || !taxId || !licenseNumber) {
      throw new Error("Missing required fields");
    }
    if (!refrigeratedColdChain && !dryGoods && !bulkTransport && !lastMileDelivery && !storageWarehousing && !longHaulTransportation && !localDistribution && !crossBorderLogistics) {
      throw new Error("At least one service must be selected");
    }
    if (bytesLength(name) === 0) throw new Error("Name cannot be empty");
    if (bytesLength(location) === 0) throw new Error("Location cannot be empty");
    if (bytesLength(taxId) === 0) throw new Error("Tax ID cannot be empty");
    if (bytesLength(licenseNumber) === 0) throw new Error("License cannot be empty");

    // Check if distributor already exists
    const existingDistributor = db.prepare(
      "SELECT * FROM distributors WHERE email = ?"
    ).get(email);
    if (existingDistributor) {
      throw new Error(`A distributor is already registered with this email: ${email}`);
    }

    // Prepare IPFS data
    const ipfsData = JSON.stringify({
      companyLegalName,
      primaryContactName,
      primaryContactTitle,
      companyPhoneNumber,
      companyHeadquartersAddress,
      warehouseLocations: warehouseLocations || "",
      geographicalAreasServiced
    });
    const ipfsHash = await uploadBuffer(Buffer.from(ipfsData), "distributor_data.json");
    if (bytesLength(ipfsHash) === 0) throw new Error("IPFS hash cannot be empty");

    // Encode services as bitmask
    let services = 0;
    if (refrigeratedColdChain) services |= 0x01;
    if (dryGoods) services |= 0x02;
    if (bulkTransport) services |= 0x04;
    if (lastMileDelivery) services |= 0x08;
    if (storageWarehousing) services |= 0x10;
    if (longHaulTransportation) services |= 0x20;
    if (localDistribution) services |= 0x40;
    if (crossBorderLogistics) services |= 0x80;

    const contract = getContract(); // Updated

    // Check for duplicate taxId or license
    const taxIdUsed = await contract.usedTaxIds(taxId);
    const licenseUsed = await contract.usedLicenses(licenseNumber);
    if (taxIdUsed) throw new Error(`Tax ID ${taxId} is already used`);
    if (licenseUsed) throw new Error(`License ${licenseNumber} is already used`);

    const tx = await contract.registerDistributor(
      name,
      location,
      ipfsHash,
      services,
      taxId,
      licenseNumber,
      motorCarrierNumber || "",
      trackingCapabilities
    );

    const receipt = await tx.wait();
    const iface = contract.interface;
    const log = receipt.logs
      .map((l) => { try { return iface.parseLog(l); } catch { return null; } })
      .find((parsed) => parsed && parsed.name === "DistributorRegistered");

    if (!log) throw new Error("DistributorRegistered event not found");

    const distributorId = log.args.id.toString();

    const stmt = db.prepare(`
      INSERT OR REPLACE INTO distributors (
        distributor_id, name, location, email, ipfs_hash, license_number, tax_id,
        motor_carrier_number, refrigerated_cold_chain, dry_goods, bulk_transport,
        last_mile_delivery, storage_warehousing, long_haul_transportation,
        local_distribution, cross_border_logistics, company_legal_name,
        primary_contact_name, primary_contact_title, company_phone_number,
        company_headquarters_address, warehouse_locations, geographical_areas_serviced,
        tracking_capabilities, registered, tx_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      distributorId,
      name,
      location,
      email,
      ipfsHash,
      licenseNumber,
      taxId,
      motorCarrierNumber || "",
      refrigeratedColdChain ? 1 : 0,
      dryGoods ? 1 : 0,
      bulkTransport ? 1 : 0,
      lastMileDelivery ? 1 : 0,
      storageWarehousing ? 1 : 0,
      longHaulTransportation ? 1 : 0,
      localDistribution ? 1 : 0,
      crossBorderLogistics ? 1 : 0,
      companyLegalName,
      primaryContactName,
      primaryContactTitle,
      companyPhoneNumber,
      companyHeadquartersAddress,
      warehouseLocations || "",
      geographicalAreasServiced,
      trackingCapabilities ? 1 : 0,
      1,
      tx.hash
    );

    res.json({ ok: true, distributorId, txHash: tx.hash });
  } catch (err) {
    console.error("Register distributor error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/distributors/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const contract = getContract(); // Updated

    const distributorInfo = await contract.getDistributor(parseInt(id));

    const row = db.prepare(
      "SELECT * FROM distributors WHERE distributor_id = ?"
    ).get(id);

    res.json({
      ok: true,
      distributor: bigIntToString({
        id: distributorInfo.id,
        name: distributorInfo.name,
        location: distributorInfo.location,
        ipfsData: distributorInfo.ipfsData,
        services: distributorInfo.services,
        taxId: distributorInfo.taxId,
        license: distributorInfo.license,
        motorCarrier: distributorInfo.motorCarrier,
        tracking: distributorInfo.tracking,
        registered: distributorInfo.registered
      }),
      dbRecord: row || null
    });
  } catch (err) {
    console.error("Get distributor error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/distributors/check/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const row = db.prepare("SELECT * FROM distributors WHERE email = ?").get(email);
    if (row && row.registered) {
      res.json({
        ok: true,
        email,
        registered: true,
        distributor: {
          id:row.distributor_id,
          name: row.name,
          email: row.email,
          location: row.location,
          companyLegalName: row.company_legal_name,
          primaryContactName: row.primary_contact_name,
          primaryContactTitle: row.primary_contact_title,
          companyPhoneNumber: row.company_phone_number,
          companyHeadquartersAddress: row.company_headquarters_address,
          warehouseLocations: row.warehouse_locations,
          geographicalAreasServiced: row.geographical_areas_serviced,
          licenseNumber: row.license_number,
          taxId: row.tax_id,
        },
      });
    } else {
      res.json({ ok: true, email, registered: false });
    }
  } catch (err) {
    console.error("Check distributor error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});



/* ================================
   WHOLESALERS
================================ */
app.post("/api/wholesalers/register", async (req, res) => {
  try {
    const {
      email,
      companyLegalName,
      primaryContactName,
      primaryContactTitle,
      companyPhoneNumber,
      foodServiceDistributor,
      cashAndCarry,
      importExportSpecialist,
      regionalDistributor,
      freshProduce,
      dairyEggs,
      meatPoultry,
      dryGoodsStaples,
      businessWarehouseAddress,
      city,
      stateProvince,
      postalCode,
      taxId,
      aadhaarNumber
    } = req.body;

    if (!email) throw new Error("User not authenticated. Email is required.");
    if (
      !companyLegalName ||
      !primaryContactName ||
      !primaryContactTitle ||
      !companyPhoneNumber ||
      !businessWarehouseAddress ||
      !city ||
      !stateProvince ||
      !postalCode ||
      !taxId ||
      !aadhaarNumber
    ) {
      throw new Error("Missing required fields");
    }

    if (!foodServiceDistributor && !cashAndCarry && !importExportSpecialist && !regionalDistributor) {
      throw new Error("At least one wholesaler type must be selected");
    }

    if (!freshProduce && !dairyEggs && !meatPoultry && !dryGoodsStaples) {
      throw new Error("At least one product category must be selected");
    }

    // Validate Aadhaar number format (12 digits)
    if (!/^[0-9]{12}$/.test(aadhaarNumber)) {
      throw new Error("Invalid Aadhaar number. Must be 12 digits.");
    }

    // Check if wholesaler already exists
    const existingWholesaler = db.prepare("SELECT * FROM wholesalers WHERE email = ?").get(email);
    if (existingWholesaler) {
      throw new Error(`A wholesaler is already registered with this email: ${email}`);
    }

    // Prepare IPFS data
    const ipfsData = JSON.stringify({
      companyLegalName,
      primaryContactName,
      primaryContactTitle,
      companyPhoneNumber,
      businessWarehouseAddress,
      city,
      stateProvince,
      postalCode
    });
    const ipfsHash = await uploadBuffer(Buffer.from(ipfsData), "wholesaler_data.json");

    // Encode types and products as bitmasks
    let types = 0;
    if (foodServiceDistributor) types |= 0x01;
    if (cashAndCarry) types |= 0x02;
    if (importExportSpecialist) types |= 0x04;
    if (regionalDistributor) types |= 0x08;

    let products = 0;
    if (freshProduce) products |= 0x01;
    if (dairyEggs) products |= 0x02;
    if (meatPoultry) products |= 0x04;
    if (dryGoodsStaples) products |= 0x08;

    const contract = getContract(); // Updated

    const tx = await contract.registerWholesaler(
      ipfsHash,
      types,
      products,
      taxId,
      aadhaarNumber
    );

    const receipt = await tx.wait();
    const iface = contract.interface;
    const log = receipt.logs
      .map((l) => { try { return iface.parseLog(l); } catch { return null; } })
      .find((parsed) => parsed && parsed.name === "WholesalerRegistered");

    if (!log) throw new Error("WholesalerRegistered event not found");
    const wholesalerId = log.args.id.toString();

    const stmt = db.prepare(`
      INSERT OR REPLACE INTO wholesalers (
        wholesaler_id, email, company_legal_name, primary_contact_name, primary_contact_title,
        company_phone_number, food_service_distributor, cash_and_carry,
        import_export_specialist, regional_distributor, fresh_produce,
        dairy_eggs, meat_poultry, dry_goods_staples,
        business_warehouse_address, city, state_province, postal_code,
        tax_id, aadhaar_number, aadhaar_hash, registered, tx_hash, ipfs_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      wholesalerId,
      email,
      companyLegalName,
      primaryContactName,
      primaryContactTitle,
      companyPhoneNumber,
      foodServiceDistributor ? 1 : 0,
      cashAndCarry ? 1 : 0,
      importExportSpecialist ? 1 : 0,
      regionalDistributor ? 1 : 0,
      freshProduce ? 1 : 0,
      dairyEggs ? 1 : 0,
      meatPoultry ? 1 : 0,
      dryGoodsStaples ? 1 : 0,
      businessWarehouseAddress,
      city,
      stateProvince,
      postalCode,
      taxId,
      aadhaarNumber,
      ethers.keccak256(ethers.toUtf8Bytes(aadhaarNumber)),
      1,
      tx.hash,
      ipfsHash
    );

    res.json({ ok: true, wholesalerId, txHash: tx.hash });
  } catch (err) {
    console.error("Register wholesaler error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/wholesalers/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const contract = getContract(); // Updated

    const wholesalerInfo = await contract.getWholesaler(parseInt(id));

    const row = db.prepare(
      "SELECT * FROM wholesalers WHERE wholesaler_id = ?"
    ).get(id);

    res.json({
      ok: true,
      wholesaler: bigIntToString({
        id: wholesalerInfo.id,
        ipfsData: wholesalerInfo.ipfsData,
        types: wholesalerInfo.types,
        products: wholesalerInfo.products,
        taxId: wholesalerInfo.taxId,
        aadhaarHash: wholesalerInfo.aadhaarHash,
        registered: wholesalerInfo.registered
      }),
      dbRecord: row || null
    });
  } catch (err) {
    console.error("Get wholesaler error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/wholesalers/check/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const row = db.prepare("SELECT * FROM wholesalers WHERE email = ?").get(email);
    if (row && row.registered) {
      res.json({
        ok: true,
        email,
        registered: true,
        wholesaler: {
          id:row.wholesaler_id,
          email: row.email,
          companyLegalName: row.company_legal_name,
          primaryContactName: row.primary_contact_name,
          primaryContactTitle: row.primary_contact_title,
          companyPhoneNumber: row.company_phone_number,
          businessWarehouseAddress: row.business_warehouse_address,
          city: row.city,
          stateProvince: row.state_province,
          postalCode: row.postal_code,
          taxId: row.tax_id,
          aadhaarHash: row.aadhaar_hash,
        },
      });
    } else {
      res.json({ ok: true, email, registered: false });
    }
  } catch (err) {
    console.error("Check wholesaler error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   WHOLESALER TRANSFER TO DISTRIBUTOR
================================ */
app.post("/api/wholesalers/transferToDistributor", async (req, res) => {
  try {
    const { lotId, distributorId, pricePerKg, weight } = req.body;

    // Validate inputs
    if (!lotId || !distributorId || !pricePerKg || !weight) {
      throw new Error("Missing required fields: lotId, distributorId, pricePerKg, weight");
    }
    const pricePerKgNum = parseFloat(pricePerKg);
    const weightNum = parseFloat(weight);
    if (isNaN(pricePerKgNum) || pricePerKgNum <= 0) {
      throw new Error("Price per kg must be a positive number");
    }
    if (isNaN(weightNum) || weightNum <= 0) {
      throw new Error("Weight must be a positive number");
    }

    console.log("Attempting transfer for distributorId:", distributorId, "lotId:", lotId);

    // Initialize contract
    const contract = getContract();
    if (!contract) {
      throw new Error("Failed to initialize contract");
    }

    // Check distributor registration
    let distributorInfo;
    try {
      distributorInfo = await contract.getDistributor(parseInt(distributorId));
      console.log("Distributor info:", bigIntToString(distributorInfo));
    } catch (err) {
      console.error("Error fetching distributor:", err);
      throw new Error(`Distributor with ID ${distributorId} not found or not registered: ${err.message}`);
    }

    if (!distributorInfo.registered) {
      throw new Error(`Distributor with ID ${distributorId} is not registered on blockchain`);
    }

    // Find distributor owner address
    const provider = getProvider();
    if (!provider) {
      throw new Error("Failed to initialize provider");
    }
    const accounts = await provider.listAccounts();
    console.log("Available accounts:", accounts.map(acc => acc.address));
    let distributorOwnerAddress = null;
    for (const account of accounts) {
      try {
        const distributorIds = await contract.getDistributorsByOwner(account.address);
        console.log(`Distributor IDs for account ${account.address}:`, distributorIds.map(id => id.toString()));
        if (distributorIds.some(id => id.toString() === distributorId.toString())) {
          distributorOwnerAddress = account.address;
          break;
        }
      } catch (err) {
        console.error(`Error checking account ${account.address}:`, err);
        continue;
      }
    }

    if (!distributorOwnerAddress) {
      throw new Error(`Could not find owner address for distributor ID ${distributorId}`);
    }

    console.log("Distributor owner address:", distributorOwnerAddress);

    // Validate lot
    let lotInfo;
    try {
      lotInfo = await contract.getLot(lotId);
      console.log("Lot info:", bigIntToString(lotInfo));
      if (lotInfo.closed) {
        throw new Error(`Lot ${lotId} is closed and cannot be transferred`);
      }
      // Check available weight
      const lotWeight = parseFloat(lotInfo[9]); // Weight is at index 9
      if (weightNum > lotWeight) {
        throw new Error(`Requested weight (${weightNum} kg) exceeds available lot weight (${lotWeight} kg)`);
      }
      // Note: Skipping ownership check because getLot does not return owner field.
      // TODO: Update smart contract to include owner in getLot or use getLotOwner if available.
    } catch (err) {
      console.error("Error fetching lot:", err);
      throw new Error(`Lot ${lotId} not found or invalid: ${err.message}`);
    }

    // Record transfer on blockchain
    try {
      const gasEstimate = await contract.recordTransfer.estimateGas(
        lotId,
        distributorOwnerAddress,
        parseUnits(pricePerKg.toString(), 0),
        parseUnits(weight.toString(), 0)
      );
      console.log("Gas estimate:", gasEstimate.toString());

      const tx = await contract.recordTransfer(
        lotId,
        distributorOwnerAddress,
        parseUnits(pricePerKg.toString(), 0),
        parseUnits(weight.toString(), 0),
        { gasLimit: Math.floor(Number(gasEstimate) * 1.2) }
      );

      console.log("Transfer transaction sent:", tx.hash);
      const receipt = await tx.wait();
      console.log("Transaction confirmed:", tx.hash);

      // Store transfer in database
      const stmt = db.prepare(`
        INSERT INTO transfers (
          lot_id, from_address, to_address, price_per_kg, weight, timestamp,
          payment_id, payment_method, payment_status, distributor_id, tx_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      try {
        stmt.run(
          lotId,
          contract.runner.address, // Use signer address as from_address
          distributorOwnerAddress,
          pricePerKgNum,
          weightNum,
          new Date().toISOString(),
          "direct_transfer",
          "none",
          "success",
          distributorId,
          tx.hash
        );
      } catch (dbErr) {
        console.error("Database insertion error:", dbErr);
        throw new Error(`Failed to insert transfer into database: ${dbErr.message}`);
      }

      res.json({ ok: true, txHash: tx.hash });
    } catch (err) {
      console.error("Blockchain transfer error:", err);
      throw new Error(`Failed to record transfer on blockchain: ${err.message}`);
    }
  } catch (err) {
    console.error("Wholesaler transfer to distributor error:", {
      message: err.message,
      stack: err.stack,
      input: { lotId, distributorId }
    });
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   RETAILERS
================================ */
app.post("/api/retailers/register", async (req, res) => {
  try {
    const {
      email,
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
      aadhaarNumber
    } = req.body;

    // Validate required fields
    if (!email) throw new Error("User not authenticated. Email is required.");
    if (
      !storeChainLegalName ||
      !primaryContactName ||
      !storePhoneNumber ||
      !physicalStoreAddress ||
      !city ||
      !stateProvince ||
      !postalCode ||
      !aadhaarNumber
    ) {
      throw new Error("Missing required fields");
    }

    // Validate retailer type
    if (retailerType && !isValidRetailerType(retailerType)) {
      throw new Error("Invalid retailer type. Must be one of: Supermarket, Hypermarket, Grocery Store, Farmers Market Stall, Specialty Food Store, Restaurant, Cafe, Others");
    }

    // Validate Aadhaar number format (12 digits)
    if (!/^[0-9]{12}$/.test(aadhaarNumber)) {
      throw new Error("Invalid Aadhaar number. Must be 12 digits.");
    }

    // Check if retailer already exists in database
    const existingRetailer = db.prepare("SELECT * FROM retailers WHERE email = ?").get(email);
    if (existingRetailer) {
      throw new Error(`A retailer is already registered with this email: ${email}`);
    }

    // Check for duplicate tax ID in database (if provided)
    if (businessLicenseTaxId) {
      const existingTaxId = db.prepare("SELECT * FROM retailers WHERE business_license_tax_id = ?").get(businessLicenseTaxId);
      if (existingTaxId) {
        throw new Error(`Business License/Tax ID ${businessLicenseTaxId} is already used`);
      }
    }

    // Check for duplicate Aadhaar hash in database
    const aadhaarHash = ethers.keccak256(ethers.toUtf8Bytes(aadhaarNumber)).toString();
    const existingAadhaar = db.prepare("SELECT * FROM retailers WHERE aadhaar_hash = ?").get(aadhaarHash);
    if (existingAadhaar) {
      throw new Error(`A retailer is already registered with this Aadhaar number`);
    }

    const contract = getContract(); // Updated

    // Optional: Check contract for email and tax ID if functions exist
    let emailUsed = false;
    let taxIdUsed = false;
    try {
      if (typeof contract.usedRetailEmails === "function") {
        emailUsed = await contract.usedRetailEmails(email);
      }
      if (businessLicenseTaxId && typeof contract.usedRetailTaxIds === "function") {
        taxIdUsed = await contract.usedRetailTaxIds(businessLicenseTaxId);
      }
    } catch (err) {
      console.warn("Contract functions usedRetailEmails or usedRetailTaxIds not available:", err.message);
    }

    if (emailUsed) throw new Error(`Email ${email} is already used`);
    if (taxIdUsed) throw new Error(`Business License/Tax ID ${businessLicenseTaxId} is already used`);

    const tx = await contract.registerRetailer(
      storeChainLegalName,
      storeNumber || "",
      primaryContactName,
      storePhoneNumber,
      retailerType || "",
      storeDescription || "",
      physicalStoreAddress,
      city,
      stateProvince,
      postalCode,
      businessLicenseTaxId || "",
      aadhaarHash,
      email
    );

    const receipt = await tx.wait();
    const iface = contract.interface;
    const event = receipt.logs
      .map((log) => { try { return iface.parseLog(log); } catch { return null; } })
      .find((parsed) => parsed && parsed.name === "RetailerRegistered");

    if (!event) throw new Error("RetailerRegistered event not found");
    const retailerId = event.args.id.toString();

    const stmt = db.prepare(`
      INSERT INTO retailers (
        retailer_id, email, store_chain_legal_name, store_number, primary_contact_name,
        store_phone_number, retailer_type, store_description, physical_store_address,
        city, state_province, postal_code, business_license_tax_id, aadhaar_hash,
        registered, tx_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      retailerId,
      email,
      storeChainLegalName,
      storeNumber || "",
      primaryContactName,
      storePhoneNumber,
      retailerType || "",
      storeDescription || "",
      physicalStoreAddress,
      city,
      stateProvince,
      postalCode,
      businessLicenseTaxId || "",
      aadhaarHash,
      1,
      tx.hash
    );

    res.json({ ok: true, retailerId, txHash: tx.hash });
  } catch (err) {
    console.error("Register retailer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/retailers/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const contract = getContract(); // Updated

    const retailerInfo = await contract.getRetailer(parseInt(id));

    const row = db.prepare("SELECT * FROM retailers WHERE retailer_id = ?").get(id);

    res.json({
      ok: true,
      retailer: bigIntToString({
        id: retailerInfo.id,
        storeChainLegalName: retailerInfo.storeChainLegalName,
        storeNumber: retailerInfo.storeNumber,
        primaryContactName: retailerInfo.primaryContactName,
        storePhoneNumber: retailerInfo.storePhoneNumber,
        retailerType: retailerInfo.retailerType,
        storeDescription: retailerInfo.storeDescription,
        physicalStoreAddress: retailerInfo.physicalStoreAddress,
        city: retailerInfo.city,
        stateProvince: retailerInfo.stateProvince,
        postalCode: retailerInfo.postalCode,
        businessLicenseTaxId: retailerInfo.businessLicenseTaxId,
        aadhaarHash: retailerInfo.aadhaarHash,
        email: retailerInfo.email,
        registered: retailerInfo.registered
      }),
      dbRecord: row || null
    });
  } catch (err) {
    console.error("Get retailer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get("/api/retailers/check/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const contract = getContract(); // Updated

    const row = db.prepare("SELECT * FROM retailers WHERE email = ?").get(email);

    res.json({
      ok: true,
      email,
      registered: !!row
    });
  } catch (err) {
    console.error("Check retailer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   WHOLESALER TRANSFER TO RETAILER
================================ */
app.post("/api/wholesalers/transferToRetailer", async (req, res) => {
  try {
    const { lotId, retailerId, pricePerKg, weight } = req.body;

    if (!lotId || !retailerId || !pricePerKg || !weight) {
      throw new Error("Missing required fields");
    }

    const contract = getContract();

    // CHECK LOT FIRST - before any gas estimation
    const lotInfo = await contract.getLot(lotId);
    const availableWeight = Number(lotInfo[9]);
    const requestedWeight = Number(weight);

    console.log(`Lot ${lotId}: Available=${availableWeight}kg, Requested=${requestedWeight}kg`);

    if (lotInfo[11]) {
      return res.status(400).json({
        ok: false,
        error: "Lot is already closed"
      });
    }

    if (requestedWeight > availableWeight) {
      return res.status(400).json({
        ok: false,
        error: `Cannot transfer ${requestedWeight} kg. Only ${availableWeight} kg available.`,
        availableWeight,
        requestedWeight
      });
    }

    const retailerInfo = await contract.getRetailer(parseInt(retailerId));
    if (!retailerInfo.registered) {
      throw new Error("Retailer not registered");
    }

    // Find retailer owner address
    const provider = getProvider();
    const accounts = await provider.listAccounts();
    let retailerOwnerAddress = null;
    for (const account of accounts) {
      try {
        const retailerIds = await contract.getRetailerIdsByOwner(account.address);
        if (retailerIds.some(id => id.toString() === retailerId.toString())) {
          retailerOwnerAddress = account.address;
          break;
        }
      } catch (err) {
        continue;
      }
    }

    if (!retailerOwnerAddress) {
      throw new Error("Could not find retailer owner address");
    }

    const fromAddress = contract.runner.address;

    // NOW do gas estimation (should not fail if checks above passed)
    let gasEstimate;
    try {
      gasEstimate = await contract.recordTransfer.estimateGas(
        lotId,
        retailerOwnerAddress,
        parseUnits(pricePerKg.toString(), 0),
        parseUnits(weight.toString(), 0)
      );
    } catch (gasError) {
      console.error("Gas estimation failed:", gasError.message);
      return res.status(400).json({
        ok: false,
        error: `Transaction would fail: ${gasError.reason || gasError.message}`
      });
    }

    // Only execute if gas estimation succeeded
    const tx = await contract.recordTransfer(
      lotId,
      retailerOwnerAddress,
      parseUnits(pricePerKg.toString(), 0),
      parseUnits(weight.toString(), 0),
      { gasLimit: Math.floor(Number(gasEstimate) * 1.2) }
    );

    const receipt = await tx.wait();

    const stmt = db.prepare(`
      INSERT INTO transfers (
        lot_id, from_address, to_address, price_per_kg, weight, timestamp,
        payment_id, payment_method, payment_status, retailer_id, tx_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      lotId,
      fromAddress,
      retailerOwnerAddress,
      pricePerKg,
      weight,
      new Date().toISOString(),
      "direct_transfer",
      "none",
      "success",
      retailerId,
      tx.hash
    );

    res.json({ ok: true, txHash: tx.hash });
  } catch (err) {
    console.error("Wholesaler transfer to retailer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/* ================================
   USER EMAIL STORE
================================ */
app.post("/api/user", (req, res) => {
  try {
    const { uid, email } = req.body;
    if (!uid || !email) throw new Error("UID and email are required");

    const stmt = db.prepare(`
      INSERT OR IGNORE INTO users (uid, email, created_at)
      VALUES (?, ?, datetime('now'))
    `);
    stmt.run(uid, email);

    console.log("User email saved:", email);
    res.json({ ok: true, uid, email });
  } catch (err) {
    console.error("Save email error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Get all lots for a farmer by email
app.get("/api/lots/by-farmer/:email", async (req, res) => {
  try {
    const { email } = req.params;

    // Validate email
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ ok: false, error: "Invalid email format" });
    }

    // Check if farmer exists in database
    const farmer = db.prepare("SELECT farmer_id FROM farmers WHERE email = ?").get(email);
    if (!farmer) {
      return res.status(404).json({ ok: false, error: "Farmer not found for provided email" });
    }

    // Fetch all lots for the farmer
    const lots = db
      .prepare(`
        SELECT 
          lot_id, crop, variety, farmer_id, farmer_address, aadhaar_hash, farmer_name,
          ipfs_hash, harvest_date, weight, unit, certification, quality_doc, tx_hash
        FROM lots 
        WHERE farmer_id = ?
        ORDER BY harvest_date DESC
      `)
      .all(farmer.farmer_id);

    // Fetch additional blockchain data for each lot
    const contract = getContract();
    const enrichedLots = await Promise.all(
      lots.map(async (lot) => {
        try {
          const lotInfo = await contract.getLot(lot.lot_id);
          return {
            ...lot,
            blockchain: {
              lotId: lotInfo[0].toString(),
              crop: lotInfo[1],
              variety: lotInfo[2],
              farmerId: lotInfo[3].toString(),
              aadhaarHash: lotInfo[4],
              farmerName: lotInfo[5],
              farmAddress: lotInfo[6],
              ipfsLocation: lotInfo[7],
              harvestDate: lotInfo[8].toString(),
              weight: lotInfo[9].toString(),
              unit: lotInfo[10],
              closed: lotInfo[11],
            },
            transfers: db
              .prepare(`
                SELECT t.*, d.name AS fromName, r.store_chain_legal_name AS toName
                FROM transfers t
                LEFT JOIN distributors d ON t.distributor_id = d.distributor_id
                LEFT JOIN retailers r ON t.retailer_id = r.retailer_id
                WHERE t.lot_id = ?
                ORDER BY t.timestamp ASC
              `)
              .all(lot.lot_id)
              .filter(t => t.from_address && t.to_address && t.price_per_kg && t.weight && t.timestamp)
              .map(t => ({
                from: t.from_address,
                to: t.to_address,
                fromName: t.fromName || "Unknown",
                toName: t.toName || "Unknown",
                pricePerKg: t.price_per_kg,
                weight: t.weight,
                timestamp: new Date(t.timestamp).getTime() / 1000,
              })),
            qualities: db
              .prepare("SELECT ipfs_hash, grade, timestamp FROM quality_checks WHERE lot_id = ? ORDER BY timestamp ASC")
              .all(lot.lot_id)
              .filter(q => q.ipfs_hash && q.grade && q.timestamp)
              .map(q => ({
                grade: q.grade,
                timestamp: new Date(q.timestamp).getTime() / 1000,
                ipfsHash: q.ipfs_hash,
              })),
            sales: db
              .prepare(`
                SELECT s.*, r.store_chain_legal_name AS retailerName
                FROM sales s
                LEFT JOIN retailers r ON s.retailer_address = r.retailer_id
                WHERE s.lot_id = ?
                ORDER BY s.timestamp ASC
              `)
              .all(lot.lot_id)
              .map(s => ({
                retailerEmail: s.retailer_address,
                retailerName: s.retailerName || "Unknown Retailer",
                customerEmail: s.customer_email,
                timestamp: s.timestamp,
                paymentStatus: s.payment_status,
                txHash: s.tx_hash,
              })),
          };
        } catch (err) {
          console.error(`Error fetching blockchain data for lot ${lot.lot_id}:`, err);
          return { ...lot, blockchain: null, transfers: [], qualities: [], sales: [] };
        }
      })
    );

    res.json({
      ok: true,
      lots: enrichedLots,
    });
  } catch (err) {
    console.error("Get lots by farmer error:", err);
    res.status(500).json({ ok: false, error: err.message });
  }
});



/* ================================
   SERVER START
================================ */
app.listen(PORT, () => {
  console.log(`🚀 Backend running on http://localhost:${PORT}`);
});