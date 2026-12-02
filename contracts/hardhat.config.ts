import "dotenv/config";
import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import { subtask } from "hardhat/config";
import { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } from "hardhat/builtin-tasks/task-names";

const SOLC_VERSION = "0.8.24";

// Use the solc-js build from npm (the `solc` devDependency) so compiling works offline and in
// sandboxes that cannot reach binaries.soliditylang.org. Same compiler version, same bytecode.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args: { solcVersion: string }, _hre, runSuper) => {
  if (args.solcVersion === SOLC_VERSION) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const solc = require("solc");
    if (!String(solc.version()).startsWith(`${SOLC_VERSION}+`)) return runSuper();
    return {
      compilerPath: require.resolve("solc/soljson.js"),
      isSolcJs: true,
      version: args.solcVersion,
      longVersion: solc.version(),
    };
  }
  return runSuper();
});

// Never commit keys: DEPLOYER_PRIVATE_KEY comes from the environment (or an untracked .env).
const accounts = process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [];

const config: HardhatUserConfig = {
  solidity: {
    version: SOLC_VERSION,
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      evmVersion: "paris",
    },
  },
  networks: {
    hardhat: {},
    elysiumTestnet: {
      chainId: Number(process.env.ELYSIUM_TESTNET_CHAIN_ID ?? 99801),
      url: process.env.ELYSIUM_TESTNET_RPC ?? "https://testnet-rpc.elysium.kinetiq.xyz",
      accounts,
    },
    elysium: {
      chainId: Number(process.env.ELYSIUM_CHAIN_ID ?? 99901),
      url: process.env.ELYSIUM_RPC ?? "https://rpc.elysium.kinetiq.xyz",
      accounts,
    },
  },
  mocha: { timeout: 120000 },
};

export default config;
