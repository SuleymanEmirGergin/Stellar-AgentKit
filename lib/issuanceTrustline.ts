/**
 * Build unsigned ChangeTrust XDR for distributor. Use when launchToken throws missing_trustline.
 */
import { TransactionBuilder, Networks, Asset, Operation, BASE_FEE } from "@stellar/stellar-sdk";
import { Horizon } from "@stellar/stellar-sdk";
import { AgentKitError } from "../errors";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const HORIZON_MAINNET = "https://horizon.stellar.org";
const STELLAR_ADDRESS_REGEX = /^[CG][A-Z0-9]{55}$/;

export async function getTrustlineSetupTransaction(
  assetCode: string,
  issuerPublicKey: string,
  distributorPublicKey: string,
  network: "testnet" | "mainnet",
  limit?: string
): Promise<string> {
  if (!STELLAR_ADDRESS_REGEX.test(issuerPublicKey) || !STELLAR_ADDRESS_REGEX.test(distributorPublicKey)) {
    throw new AgentKitError("Invalid issuer or distributor address format", "invalid_address", {
      context: { operation: "getTrustlineSetupTransaction", assetCode, network },
    });
  }
  if (!/^[a-zA-Z0-9]{1,12}$/.test(assetCode)) {
    throw new AgentKitError("assetCode must be 1-12 alphanumeric, got " + assetCode, "invalid_params", {
      context: { operation: "getTrustlineSetupTransaction", assetCode, network },
    });
  }
  const horizonUrl = network === "mainnet" ? HORIZON_MAINNET : HORIZON_TESTNET;
  const server = new Horizon.Server(horizonUrl);
  const networkPassphrase = network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
  const asset = new Asset(assetCode, issuerPublicKey);
  const account = await server.loadAccount(distributorPublicKey);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase })
    .addOperation(Operation.changeTrust({ asset, limit: limit ?? "922337203685.4775807" }))
    .setTimeout(30)
    .build();
  return tx.toXDR();
}
