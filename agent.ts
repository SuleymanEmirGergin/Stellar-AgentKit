import {
  swap as contractSwap,
  deposit as contractDeposit,
  withdraw as contractWithdraw,
  getReserves as contractGetReserves,
  getShareId as contractGetShareId,
} from "./lib/contract";
import { bridgeTokenTool } from "./tools/bridge";
import { launchToken as launchTokenLib, LaunchTokenParams, LaunchTokenResult } from "./lib/issuance";

/**
 * Configuration for the Stellar AgentClient.
 */
export interface AgentConfig {
  /** Stellar network: "testnet" or "mainnet" */
  network: "testnet" | "mainnet";
  /** Optional custom RPC URL for Soroban */
  rpcUrl?: string;
  /** Optional public key; defaults to STELLAR_PUBLIC_KEY env */
  publicKey?: string;
  /** Must be true to allow mainnet operations (swap, bridge, etc.) */
  allowMainnet?: boolean;
  /** Optional; set true for token issuance on mainnet (also requires ALLOW_MAINNET_TOKEN_ISSUANCE=true in .env) */
  allowMainnetTokenIssuance?: boolean;
}

/**
 * Stellar AgentKit client: swap, bridge, liquidity pool, and token issuance.
 * All methods may throw {@link AgentKitError} with a stable `code` and optional `context`.
 */
export class AgentClient {
  private network: "testnet" | "mainnet";
  private publicKey: string;
  private allowMainnetTokenIssuance: boolean;

  /**
   * Create an AgentClient. Mainnet is blocked unless allowMainnet: true.
   * @param config - Network, publicKey, allowMainnet, allowMainnetTokenIssuance
   * @throws Error if network is mainnet and allowMainnet is not true
   */
  constructor(config: AgentConfig) {
    // Mainnet safety check for general operations
    if (config.network === "mainnet" && !config.allowMainnet) {
      throw new Error(
        "🚫 Mainnet execution blocked for safety.\n" +
        "Stellar AgentKit requires explicit opt-in for mainnet operations to prevent accidental use of real funds.\n" +
        "To enable mainnet, set allowMainnet: true in your config:\n" +
        "  new AgentClient({ network: 'mainnet', allowMainnet: true, ... })"
      );
    }

    // Warning for mainnet usage (when opted in)
    if (config.network === "mainnet" && config.allowMainnet) {
      console.warn(
        "\n⚠️  WARNING: STELLAR MAINNET ACTIVE ⚠️\n" +
        "You are executing transactions on Stellar mainnet.\n" +
        "Real funds will be used. Double-check all parameters before proceeding.\n"
      );
    }

    this.network = config.network;
    this.publicKey = config.publicKey || process.env.STELLAR_PUBLIC_KEY || "";
    this.allowMainnetTokenIssuance = config.allowMainnetTokenIssuance ?? false;

    if (!this.publicKey && this.network === "testnet") {
        // In a real SDK, we might not throw here if only read-only methods are used,
        // but for this implementation, we'll assume it's needed for most actions.
    }
  }

  /**
   * Perform a token swap using the liquidity contract.
   * @param params - Swap parameters
   * @param params.to - Destination address (Stellar G...)
   * @param params.buyA - true to buy asset A, false for asset B
   * @param params.out - Amount of output tokens (string)
   * @param params.inMax - Maximum input tokens allowed (slippage protection)
   * @returns Transaction result or parsed return value
   * @throws {AgentKitError} INVALID_ADDRESS, SLIPPAGE_TOO_HIGH, MISSING_TRUSTLINE, INSUFFICIENT_BALANCE, SIMULATION_FAILED, TX_FAILED, etc.
   * @example
   * await agent.swap({ to: "G...", buyA: true, out: "100", inMax: "110" });
   */
  async swap(params: {
    to: string;
    buyA: boolean;
    out: string;
    inMax: string;
  }) {
    return await contractSwap(
      this.publicKey,
      params.to,
      params.buyA,
      params.out,
      params.inMax
    );
  }

  /**
   * Bridge tokens from Stellar to EVM-compatible chains (Allbridge).
   * Mainnet requires allowMainnet: true and ALLOW_MAINNET_BRIDGE=true in .env.
   * @param params - Bridge parameters
   * @param params.amount - Amount of tokens to bridge (string)
   * @param params.toAddress - Destination address (e.g. Ethereum 0x...)
   * @returns Result with status ("confirmed" | "pending" | "trustline_submitted" | "pending_restore"), hash, network
   * @throws {AgentKitError} NETWORK_BLOCKED, TX_FAILED (with context.phase, context.hash)
   */
  async bridge(params: {
    amount: string;
    toAddress: string;
  }) {
    return await bridgeTokenTool.func({
      ...params,
      fromNetwork:
        this.network === "mainnet"
          ? "stellar-mainnet"
          : "stellar-testnet",
    });
  }

  /**
   * Launch a Stellar classic asset: trustline and mint initial supply to distributor.
   * Mainnet requires allowMainnetTokenIssuance: true and ALLOW_MAINNET_TOKEN_ISSUANCE=true in .env.
   * @param params - Symbol, initialSupply, issuerSecretKey, distributorPublicKey; optional decimals, distributorSecretKey, lockIssuer
   * @returns LaunchTokenResult with status ("launched" | "idempotent_skip"), symbol, issuer, distributor, trustlineHash, paymentHash
   * @throws {AgentKitError} NETWORK_BLOCKED, INVALID_DECIMALS, INVALID_SUPPLY, TRUSTLINE_FAILED, MINT_FAILED
   */
  async launchToken(params: Omit<LaunchTokenParams, "network">): Promise<LaunchTokenResult> {
    return launchTokenLib({
      ...params,
      network: this.network,
    });
  }

  /**
   * Liquidity pool operations (deposit, withdraw, getReserves, getShareId).
   */
  public lp = {
    /**
     * Deposit assets into the liquidity pool.
     * @param params.to - Address to receive LP shares
     * @param params.desiredA - Desired amount of asset A
     * @param params.minA - Minimum amount of asset A (slippage)
     * @param params.desiredB - Desired amount of asset B
     * @param params.minB - Minimum amount of asset B (slippage)
     * @throws {AgentKitError} INVALID_ADDRESS, SIMULATION_FAILED, TX_FAILED, etc.
     */
    deposit: async (params: {
      to: string;
      desiredA: string;
      minA: string;
      desiredB: string;
      minB: string;
    }) => {
      return await contractDeposit(
        this.publicKey,
        params.to,
        params.desiredA,
        params.minA,
        params.desiredB,
        params.minB
      );
    },

    /**
     * Withdraw assets from the liquidity pool by burning LP shares.
     * @param params.to - Address to receive withdrawn assets
     * @param params.shareAmount - Amount of LP shares to burn
     * @param params.minA - Minimum amount of asset A to receive
     * @param params.minB - Minimum amount of asset B to receive
     * @returns Parsed result [BigInt, BigInt] or null
     * @throws {AgentKitError} INVALID_ADDRESS, SIMULATION_FAILED, TX_FAILED, etc.
     */
    withdraw: async (params: {
      to: string;
      shareAmount: string;
      minA: string;
      minB: string;
    }) => {
      return await contractWithdraw(
        this.publicKey,
        params.to,
        params.shareAmount,
        params.minA,
        params.minB
      );
    },

    /**
     * Get current reserves of the liquidity pool.
     * @returns Promise of [BigInt, BigInt] (reserve A, reserve B) or null
     * @throws {AgentKitError} ACCOUNT_FETCH_FAILED, SIMULATION_FAILED, PARSE_FAILED
     */
    getReserves: async () => {
      return await contractGetReserves(this.publicKey);
    },

    /**
     * Get the share ID of the liquidity pool.
     * @returns Promise of share ID string or null
     * @throws {AgentKitError} ACCOUNT_FETCH_FAILED, SIMULATION_FAILED, PARSE_FAILED
     */
    getShareId: async () => {
      return await contractGetShareId(this.publicKey);
    },
  };
}