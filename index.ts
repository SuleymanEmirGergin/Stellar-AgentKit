import { bridgeTokenTool } from "./tools/bridge";
import { StellarLiquidityContractTool } from "./tools/contract";
import { StellarContractTool } from "./tools/stake";
import { stellarSendPaymentTool } from "./tools/stellar";
import { AgentClient } from "./agent";

/** Main client for swaps, bridging, and LP operations. See {@link AgentClient}. */
export { AgentClient };

/** Standard error type and codes for programmatic error handling. AgentKitErrorCode is an enum (use as value). */
export {
  AgentKitError,
  AgentKitErrorCode,
  isAgentKitError,
  classifySimulationError,
  classifySimulationMessage,
  createAgentKitError,
  wrapToAgentKitError,
} from "./lib/errors";
export type { AgentKitErrorContext } from "./lib/errors";

export type { LaunchTokenParams, LaunchTokenResult } from "./lib/issuance";
export { launchToken } from "./lib/issuance";
export { getTrustlineSetupTransaction } from "./lib/issuanceTrustline";

/** LangChain tools for Stellar: bridge, liquidity contract, stake, send payment. */
export const stellarTools = [
  bridgeTokenTool,
  StellarLiquidityContractTool,
  StellarContractTool,
  stellarSendPaymentTool
];
