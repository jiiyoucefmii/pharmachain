const hre = require("hardhat");
const { deployAndExport } = require("./deploy");

const MNEMONIC = "test test test test test test test test test test test junk";

async function main() {
  const { ethers } = hre;
  const signers = await ethers.getSigners();
  const keys = [];
  for (let i = 0; i < 6; i++) {
    keys.push(ethers.HDNodeWallet.fromPhrase(MNEMONIC, undefined, "m/44'/60'/0'/0/" + i).privateKey);
  }
  const { contract } = await deployAndExport(hre);
  const R = { Manufacturer: 1, Distributor: 2, Pharmacy: 3 };
  const addr = (i) => signers[i].address;

  await (await contract.registerParticipant(addr(1), R.Manufacturer, "Saidal Constantine", 10)).wait();
  await (await contract.registerParticipant(addr(2), R.Distributor, "Grossiste Alpha (Alger)", 0)).wait();
  await (await contract.registerParticipant(addr(3), R.Pharmacy, "Pharmacie El-Amel (Alger)", 0)).wait();
  await (await contract.registerParticipant(addr(5), R.Manufacturer, "Biopharm Algiers", 20)).wait();
  await (await contract.connect(signers[1]).registerProduct("Paracetamol 500mg", "Tablet")).wait();
  await (await contract.connect(signers[5]).registerProduct("Amoxicillin 1g", "Capsule")).wait();

  const rows = [
    [0, "Admin / Regulator", "ANPP Regulator"],
    [1, "Manufacturer (cartonSize 10)", "Saidal Constantine"],
    [2, "Distributor", "Grossiste Alpha (Alger)"],
    [3, "Pharmacy", "Pharmacie El-Amel (Alger)"],
    [4, "Unregistered (attacker)", "Unauthorized Attacker (unregistered)"],
    [5, "Manufacturer (cartonSize 20)", "Biopharm Algiers"],
  ];
  console.log("\n=== PharmaChain demo accounts (Hardhat PUBLIC test keys - never use on a real network) ===");
  for (const [i, role, name] of rows) {
    console.log(`\nAccount #${i}  ${role}\n  Name:        ${name}\n  Address:     ${addr(i)}\n  Private key: ${keys[i]}`);
  }
  console.log("\nProducts: #1 Paracetamol 500mg / Tablet (Saidal), #2 Amoxicillin 1g / Capsule (Biopharm)");
  console.log("MetaMask network: RPC http://127.0.0.1:8545, Chain ID 31337, currency ETH");
}

main().then(() => process.exit(0)).catch((e) => {
  console.error(e);
  process.exit(1);
});
