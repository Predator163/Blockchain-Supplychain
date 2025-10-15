require('dotenv').config({ debug: true });
const { ethers } = require('ethers');
const fs = require('fs');
const path = require('path');

const INFO_PATH = path.join(__dirname, '..', 'contract-info.json');

function getProvider() {
  const rpc = process.env.RPC_URL || 'http://127.0.0.1:8545';
  console.log("Provider RPC URL:", rpc);
  return new ethers.JsonRpcProvider(rpc);
}

function getSigner(provider) {
  const key = process.env.PRIVATE_KEY;
  if (!key) throw new Error('❌ PRIVATE_KEY missing in .env');
  console.log("Using private key (first 6 chars):", key.slice(0, 6));
  return new ethers.Wallet(key, provider);
}

function getContract() {
  try {
    console.log("Loading contract info from:", INFO_PATH);
    if (!fs.existsSync(INFO_PATH)) {
      throw new Error(`❌ contract-info.json not found at ${INFO_PATH}. Deploy the contract first.`);
    }

    const info = JSON.parse(fs.readFileSync(INFO_PATH, 'utf8'));
    console.log("Contract info:", {
      address: info.address,
      hasAbi: !!info.abi,
      abiLength: info.abi ? info.abi.length : 0
    });

    if (!info.address || !info.abi) {
      throw new Error('❌ contract-info.json is missing address or abi');
    }

    if (!ethers.isAddress(info.address)) {
      throw new Error(`❌ Invalid contract address: ${info.address}`);
    }

    const provider = getProvider();
    const signer = getSigner(provider);

    const contract = new ethers.Contract(info.address, info.abi, signer);
    console.log("Contract initialized with address:", contract.target);

    // Verify key contract methods exist
    if (typeof contract.registerLot !== 'function') {
      throw new Error('❌ Contract does not have registerLot method. Check ABI and deployed contract.');
    }
    if (typeof contract.registerFarmer !== 'function' || typeof contract.getLot !== 'function') {
      throw new Error('❌ Contract missing critical methods (registerFarmer or getLot). Check ABI and deployed contract.');
    }

    console.log("Contract methods verified successfully");
    return contract;

  } catch (error) {
    console.error("Error in getContract():", error.message);
    throw error; // Re-throw to let the caller handle it
  }
}

module.exports = { getProvider, getSigner, getContract };