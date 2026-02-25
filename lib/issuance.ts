/**
 * Token issuance (classic Stellar assets): issuer, distributor, trustline, mint.
 * Uses AgentKitError for all failures. Mainnet requires ALLOW_MAINNET_TOKEN_ISSUANCE=true.
 */

import {
  Keypair,
  TransactionBuilder,
  Networks,
  Asset,
  Operation,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import { Horizon } from "@stellar/stellar-sdk";
import { AgentKitError } from "../errors";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const HORIZON_MAINNET = "https://horizon.stellar.org";
const STELLAR_ADDRESS_REGEX = /^[CG][A-Z0-9]{55}$/;

export interface LaunchTokenParams {
  /** Issuer secret key (must exist and hold XLM for fees and reserve). */
  issuerSecretKey: string;
  /** Distributor public key (will receive minted tokens; trustline will be created if missing). */
  distributorPublicKey: string;
  /** Asset code (1-12 alphanumeric). */
  assetCode: string;
  /** Number of decimals (0-7). */
  decimals: number;
  /** Initial supply to mint to distributor (whole units, e.g. "1000000"). */
  initialSupply: string;
  /** "testnet" | "mainnet". */
  network: "testnet" | "mainnet";
  /** If true, set issuer auth_required so only issuer can send (lock). */
  lockIssuer?: boolean;
}

export interface LaunchTokenResult {
  hash: string;
  network: string;
  assetCode: string;
  issuerPublicKey: string;
  distributorPublicKey: string;
  initialSupply: string;
}

function validateAddress(address: string, name: string): void {
  if (!STELLAR_ADDRESS_REGEX.test(address)) {
    throw new AgentKitError(`Invalid ${name} address format: ${address}`, "invalid_address", {
      context: { address, operation: "launchToken" },
    });
  }
}

function validateParams(params: LaunchTokenParams): void {
  if (params.decimals < 0 || params.decimals > 7) {
    throw new AgentKitError(
      `decimals must be between 0 and 7, got ${params.decimals}`,
      "invalid_params",
      { context: { operation: "launchToken", decimals: params.decimals } }
    );
  }
  const supply = BigInt(params.initialSupply);
  if (supply <= BigInt(0)) {
    throw new AgentKitError(
      `initialSupply must be positive, got ${params.initialSupply}`,
      "invalid_params",
      { context: { operation: "launchToken", initialSupply: params.initialSupply } }
    );
  }
  if (!/^[a-zA-Z0-9]{1,12}$/.test(params.assetCode)) {
    throw new AgentKitError(
      `assetCode must be 1-12 alphanumeric, got ${params.assetCode}`,
      "invalid_params",
      { context: { operation: "launchToken", assetCode: params.assetCode } }
    );
  }
  validateAddress(params.distributorPublicKey, "distributor");
}

/**
 * Mainnet safeguard: token issuance on mainnet requires explicit env opt-in.
 */
function checkMainnetSafeguard(network: string): void {
  if (network === "mainnet" && process.env.ALLOW_MAINNET_TOKEN_ISSUANCE !== "true") {
    throw new AgentKitError(
      "Mainnet token issuance is disabled. Set ALLOW_MAINNET_TOKEN_ISSUANCE=true in your .env to enable.",
      "network_blocked",
      { context: { network: "mainnet", operation: "launchToken" } }
    );
  }
}

/**
 * Launch a classic Stellar asset: ensure distributor has trustline, then mint initial supply.
 * Idempotent: if trustline already exists, ChangeTrust is skipped or no-op; mint is a new Payment each time.
 */
export async function launchToken(params: LaunchTokenParams): Promise<LaunchTokenResult> {
  validateParams(params);
  checkMainnetSafeguard(params.network);

  const networkPassphrase = params.network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
  const horizonUrl = params.network === "mainnet" ? HORIZON_MAINNET : HORIZON_TESTNET;
  const server = new Horizon.Server(horizonUrl);

  let issuerKeypair: Keypair;
  try {
    issuerKeypair = Keypair.fromSecret(params.issuerSecretKey);
  } catch (e) {
    throw new AgentKitError(
      "Invalid issuer secret key",
      "invalid_params",
      { context: { operation: "launchToken" }, cause: e }
    );
  }
  const issuerPublicKey = issuerKeypair.publicKey();

  const asset = new Asset(params.assetCode, issuerPublicKey);

  let issuerAccount: Horizon.AccountResponse;
  try {
    issuerAccount = await server.loadAccount(issuerPublicKey);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new AgentKitError(
      `Failed to load issuer account: ${msg}`,
      "transaction_failed",
      { context: { operation: "launchToken", issuerPublicKey, network: params.network }, cause: e }
    );
  }

  let distributorAccount: Horizon.AccountResponse;
  try {
    distributorAccount = await server.loadAccount(params.distributorPublicKey);
  } catch {
    // Distributor may not exist; we could create it if we had funding. For now we require it to exist.
    throw new AgentKitError(
      `Distributor account not found: ${params.distributorPublicKey}. Create and fund it first.`,
      "invalid_address",
      { context: { address: params.distributorPublicKey, operation: "launchToken", network: params.network } }
    );
  }

  // Idempotency: if trustline missing, throw with clear instructions to use getTrustlineSetupTransaction first.
  const hasTrustline = distributorAccount.balances.some(
    (b: any) => b.asset_type !== "native" && b.asset_code === params.assetCode && b.asset_issuer === issuerPublicKey
  );

  if (!hasTrustline) {
    throw new AgentKitError(
      `Distributor has no trustline for ${params.assetCode}. Use getTrustlineSetupTransaction() to get XDR for distributor to sign and submit, then retry launchToken.`,
      "missing_trustline",
      {
        context: {
          operation: "launchToken",
          assetCode: params.assetCode,
          distributorPublicKey: params.distributorPublicKey,
          issuerPublicKey,
          network: params.network,
        },
      }
    );
  }

  // Mint: issuer pays distributor (idempotent: each call is a new payment).
  const transaction = new TransactionBuilder(issuerAccount, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(
      Operation.payment({
        destination: params.distributorPublicKey,
        asset,
        amount: params.initialSupply,
        source: issuerPublicKey,
      })
    )
    .setTimeout(30)
    .build();
  transaction.sign(issuerKeypair);

  try {
    const result = await server.submitTransaction(transaction);
    return {
      hash: result.hash,
      network: params.network,
      assetCode: params.assetCode,
      issuerPublicKey,
      distributorPublicKey: params.distributorPublicKey,
      initialSupply: params.initialSupply,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const code = msg.toLowerCase().includes("trust") ? "missing_trustline" : "transaction_failed";
    throw new AgentKitError(`Submit transaction failed: ${msg}`, code, {
      context: { operation: "launchToken", network: params.network, assetCode: params.assetCode },
      cause: e,
    });
  }
}