const fs = require("fs");
const path = require("path");

/**
 * Deploys PharmaRegistry and exports { address, chainId, abi, deployBlock, deployBlockHash, deployedAt }
 * to backend/config/contract.json and frontend/src/config/contract.json.
 */
async function deployAndExport(hre) {
  const { ethers } = hre;
  const factory = await ethers.getContractFactory("PharmaRegistry");
  const contract = await factory.deploy();
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const receipt = await contract.deploymentTransaction().wait();
  const block = await ethers.provider.getBlock(receipt.blockNumber);
  const network = await ethers.provider.getNetwork();

  const out = {
    address,
    chainId: Number(network.chainId),
    abi: JSON.parse(factory.interface.formatJson()),
    deployBlock: receipt.blockNumber,
    deployBlockHash: block.hash,
    deployedAt: new Date().toISOString(),
  };

  const root = path.join(__dirname, "..");
  const targets = [
    path.join(root, "backend", "config", "contract.json"),
    path.join(root, "frontend", "src", "config", "contract.json"),
  ];
  for (const t of targets) {
    fs.mkdirSync(path.dirname(t), { recursive: true });
    fs.writeFileSync(t, JSON.stringify(out, null, 2));
  }
  console.log(`PharmaRegistry deployed at ${address} (chainId ${out.chainId}, block ${out.deployBlock})`);
  console.log("Exported contract.json to:\n  " + targets.join("\n  "));
  return { contract, address, info: out };
}

module.exports = { deployAndExport };

if (require.main === module) {
  const hre = require("hardhat");
  deployAndExport(hre).then(() => process.exit(0)).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
