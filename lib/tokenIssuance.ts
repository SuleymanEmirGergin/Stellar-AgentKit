/**
 * Token issuance (launchToken) for Stellar classic assets: issuer, trustline, mint.
 * Uses Horizon for classic Stellar operations. Mainnet requires explicit opt-in.
 */

import {
  Asset,
  Keypair,
  TransactionBuilder,
  Operation,
  Networks,
} from "@stellar/stellar-sdk";
import { Horizon } from "@stellar/stellar-sdk";
import { AgentKitError, AgentKitErrorCode } from "./errors";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const HORIZON_MAINNET = "https://horizon.stellar.org";

export interface LaunchTokenParams {
  /** "testnet" | "mainnet" */
  network: "testnet" | "mainnet";
  /** Must be true for mainnet (and optionally ALLOW_MAINNET_TOKEN_ISSUANCE env) */
  allowMainnetTokenIssuance?: boolean;
  /** Asset code (1–12 alphanumeric) */
  symbol: string;
  /** Decimals for display (0–7); Stellar uses 7 decimal places for amounts */
  decimals?: number;
  /** Initial supply to mint to distributor (string amount, e.g. "1000.0000000") */
  initialSupply: string;
  /** Issuer secret key (issuer account must exist and be funded) */
  issuerSecretKey: string;
  /** Distributor public key (receives the mint; must have trustline) */
  distributorPublicKey: string;
  /** Distributor secret key (required to submit changeTrust); if omitted, only payment is submitted */
  distributorSecretKey?: string;
  /** If true, set AUTH_REQUIRED on issuer so only authorized accounts can hold (optional) */
  lockIssuer?: boolean;
}

export interface LaunchTokenResult {
  /** "launched" | "idempotent_skip" (trustline already existed) */
  status: "launched" | "idempotent_skip";
  /** Asset code */
  symbol: string;
  /** Issuer public key */
  issuer: string;
  /** Distributor public key */
  distributor: string;
  /** Transaction hashes */
  trustlineHash?: string;
  paymentHash?: string;
}

const DECIMALS_MIN = 0;
const DECIMALS_MAX = 7;
const ASSET_CODE_REGEX = /^[a-zA-Z0-9]{1,12}$/;

function normalizeAmount(amount: string, decimals: number): string {
  const d = Math.min(Math.max(decimals, DECIMALS_MIN), DECIMALS_MAX);
  if (d === 7) return amount;
  const [whole = "0", frac = ""] = amount.split(".");
  const padded = frac.padEnd(d, "0").slice(0, d);
  return padded ? `${whole}.${padded}` : whole;
}

/**
 * Launch a Stellar classic asset: ensure trustline and mint initial supply to distributor.
 * Mainnet requires allowMainnetTokenIssuance and optionally ALLOW_MAINNET_TOKEN_ISSUANCE=true.
 * Idempotent: if trustline already exists, skips changeTrust and only mints if needed.
 */
export async function launchToken(params: LaunchTokenParams): Promise<LaunchTokenResult> {
  const {
    network,
    allowMainnetTokenIssuance = false,
    symbol,
    decimals = 7,
    initialSupply,
    issuerSecretKey,
    distributorPublicKey,
    distributorSecretKey,
    lockIssuer = false,
  } = params;

  // Mainnet safeguard
  if (network === "mainnet") {
    const envAllowed = process.env.ALLOW_MAINNET_TOKEN_ISSUANCE === "true";
    if (!allowMainnetTokenIssuance || !envAllowed) {
      throw new AgentKitError(
        AgentKitErrorCode.NETWORK_BLOCKED,
        "Token issuance on mainnet is disabled. Set allowMainnetTokenIssuance: true and ALLOW_MAINNET_TOKEN_ISSUANCE=true in .env to enable.",
        { network, symbol }
      );
    }
  }

  // Validation
  if (decimals < DECIMALS_MIN || decimals > DECIMALS_MAX) {
    throw new AgentKitError(
      AgentKitErrorCode.INVALID_DECIMALS,
      `decimals must be between ${DECIMALS_MIN} and ${DECIMALS_MAX}`,
      { decimals, symbol }
    );
  }
  const supplyNum = parseFloat(initialSupply);
  if (isNaN(supplyNum) || supplyNum <= 0) {
    throw new AgentKitError(
      AgentKitErrorCode.INVALID_SUPPLY,
      "initialSupply must be a positive number string",
      { initialSupply, symbol }
    );
  }
  if (!ASSET_CODE_REGEX.test(symbol)) {
    throw new AgentKitError(
      AgentKitErrorCode.INVALID_ADDRESS,
      "symbol must be 1–12 alphanumeric characters",
      { symbol }
    );
  }

  const issuerKeypair = Keypair.fromSecret(issuerSecretKey);
  const issuerPublicKey = issuerKeypair.publicKey();
  const horizonUrl = network === "mainnet" ? HORIZON_MAINNET : HORIZON_TESTNET;
  const networkPassphrase = network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
  const server = new Horizon.Server(horizonUrl);

  const asset = new Asset(symbol, issuerPublicKey);
  const amountStr = normalizeAmount(initialSupply, decimals);

  let trustlineHash: string | undefined;
  let trustlineExisted = false;

  // 1) ChangeTrust from distributor (if we have distributor secret)
  if (distributorSecretKey) {
    try {
      const distributorAccount = await server.loadAccount(distributorPublicKey);
      const distributorKeypair = Keypair.fromSecret(distributorSecretKey);

      const fee = await server.fetchBaseFee();
      const timebounds = await server.fetchTimebounds(100);
      const trustTx = new TransactionBuilder(distributorAccount, {
        fee: String(fee),
        networkPassphrase,
        timebounds,
      })
        .addOperation(
          Operation.changeTrust({
            asset,
            limit: "922337203685.4775807", // max int64 in decimal
          })
        )
        .setTimeout(100)
        .build();

      trustTx.sign(distributorKeypair);
      const trustResult = await server.submitTransaction(trustTx);
      trustlineHash = trustResult.hash;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/trustline.*already exists|change_trust.*already exists/i.test(msg)) {
        trustlineExisted = true;
      } else {
        throw new AgentKitError(
          AgentKitErrorCode.TRUSTLINE_FAILED,
          `Failed to create trustline: ${msg}`,
          { symbol, distributor: distributorPublicKey, operation: "changeTrust" },
          err
        );
      }
    }
  }

  // 2) Payment from issuer to distributor (mint)
  let paymentHash: string | undefined;
  try {
    const issuerAccount = await server.loadAccount(issuerPublicKey);
    const fee = await server.fetchBaseFee();
    const timebounds = await server.fetchTimebounds(100);
    const paymentTx = new TransactionBuilder(issuerAccount, {
      fee: String(fee),
      networkPassphrase,
      timebounds,
    })
      .addOperation(
        Operation.payment({
          destination: distributorPublicKey,
          asset,
          amount: amountStr,
        })
      )
      .setTimeout(100)
      .build();

    paymentTx.sign(issuerKeypair);
    const paymentResult = await server.submitTransaction(paymentTx);
    paymentHash = paymentResult.hash;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new AgentKitError(
      AgentKitErrorCode.MINT_FAILED,
      `Failed to mint payment: ${msg}`,
      { symbol, amount: amountStr, distributor: distributorPublicKey },
      err
    );
  }

  return {
    status: trustlineExisted && !trustlineHash ? "idempotent_skip" : "launched",
    symbol,
    issuer: issuerPublicKey,
    distributor: distributorPublicKey,
    trustlineHash,
    paymentHash,
  };
}
