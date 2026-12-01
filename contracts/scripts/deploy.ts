/**
 * Deploys Stovia and records its address in the shared config files.
 *
 *   TREASURY=0x... npx hardhat run scripts/deploy.ts --network elysiumTestnet
 *
 * Env: DEPLOYER_PRIVATE_KEY (required on live networks, never commit it),
 *      TREASURY (optional, defaults to the deployer),
 *      ELYSIUM_TESTNET_RPC / ELYSIUM_RPC (RPC URLs, see hardhat.config.ts),
 *      SKIP_CONFIG_WRITE=1 to deploy without touching the config files.
 *
 * Writes `stoviaAddress` and `deployBlock` into packages/config/stovia.json and
 * web/src/stovia.config.json (read-modify-write; every other key is preserved).
 */
import { ethers, network } from "hardhat";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "..", "..");
const CONFIG_FILES = ["packages/config/stovia.json", "web/src/stovia.config.json"];

function updateConfig(rel: string, address: string, deployBlock: number) {
  const file = join(ROOT, rel);
  const cfg = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  cfg.stoviaAddress = address;
  cfg.deployBlock = deployBlock;
  writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n");
  console.log(`updated ${relative(ROOT, file)}`);
}

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployer account: set DEPLOYER_PRIVATE_KEY");
  const treasury = process.env.TREASURY ? ethers.getAddress(process.env.TREASURY) : deployer.address;
  const { chainId } = await ethers.provider.getNetwork();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`network   ${network.name} (chainId ${chainId})`);
  console.log(`deployer  ${deployer.address} (${ethers.formatEther(balance)} HYPE)`);
  console.log(`treasury  ${treasury}`);

  const Stovia = await ethers.getContractFactory("Stovia");
  const stovia = await Stovia.deploy(treasury);
  const receipt = await stovia.deploymentTransaction()!.wait();
  const address = ethers.getAddress(await stovia.getAddress());
  const deployBlock = receipt!.blockNumber;
  console.log(`Stovia    ${address} (block ${deployBlock}, tx ${receipt!.hash})`);

  if (network.name === "hardhat" || process.env.SKIP_CONFIG_WRITE === "1") {
    console.log("config files not written (in-process hardhat network or SKIP_CONFIG_WRITE=1)");
    return;
  }
  for (const f of CONFIG_FILES) updateConfig(f, address, deployBlock);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
