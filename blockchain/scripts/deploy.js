const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  // Deploy SupplyChain
  const SupplyChain = await ethers.getContractFactory("SupplyChain");
  const sc = await SupplyChain.deploy();
  await sc.waitForDeployment();

  const deployedAddress = await sc.getAddress();
  console.log("SupplyChain deployed to:", deployedAddress);

  // Prepare contract info object
  const artifact = await artifacts.readArtifact("SupplyChain");
  const info = {
    address: deployedAddress,
    abi: artifact.abi,
    network: network.name
  };

  // Ensure output directories
  const root = path.resolve(__dirname, "..", "..");
  const backendPath = path.join(root, "backend", "contract-info.json");
  const frontendPath = path.join(root, "frontend", "src", "contract-info.json");

  fs.writeFileSync(backendPath, JSON.stringify(info, null, 2));
  fs.mkdirSync(path.dirname(frontendPath), { recursive: true });
  fs.writeFileSync(frontendPath, JSON.stringify(info, null, 2));

  console.log("Wrote contract-info.json to backend and frontend.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});