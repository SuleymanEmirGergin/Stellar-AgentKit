import {
    Contract,
    rpc,
    TransactionBuilder,
    nativeToScVal,
    scValToNative,
    xdr,
    Networks,
    Address,
} from "@stellar/stellar-sdk";
import { signTransaction } from "./stellar";
  import { buildTransaction } from "../utils/buildTransaction";
  import {
    AgentKitError,
    AgentKitErrorCode,
    AgentKitErrorContext,
    classifySimulationError,
    isAgentKitError,
  } from "./errors";

  // Configuration
  const rpcUrl = "https://soroban-testnet.stellar.org";
  const contractAddress = "CCUMBJFVC3YJOW3OOR6WTWTESH473ZSXQEGYPQDWXAYYC4J77OT4NVHJ"; // From networks.testnet.contractId
  const networkPassphrase = Networks.TESTNET;

  // Utility functions for ScVal conversion
  const addressToScVal = (address: string) => {
    if (!address.match(/^[CG][A-Z0-9]{55}$/)) {
      throw new AgentKitError(
        AgentKitErrorCode.INVALID_ADDRESS,
        `Invalid address format: ${address}`,
        { to: address }
      );
    }
    return nativeToScVal(new Address(address), { type: "address" });
  };
  
const numberToI128 = (value: string | BigInt) => {
  return nativeToScVal(typeof value === "string" ? BigInt(value) : value, { type: "i128" });
};

const booleanToScVal = (value: boolean) => {
  return nativeToScVal(value, { type: "bool" });
};

function mergeContext(base?: AgentKitErrorContext, extra?: AgentKitErrorContext): AgentKitErrorContext | undefined {
  if (!base && !extra) return undefined;
  return { ...base, ...extra };
}

// Core contract interaction function
const contractInt = async (
  caller: string,
  functName: string,
  values: any,
  operationContext?: AgentKitErrorContext
) => {
  const ctx = (extra?: AgentKitErrorContext) => mergeContext(operationContext, extra);
  try {
    const server = new rpc.Server(rpcUrl, { allowHttp: true });
    const sourceAccount = await server.getAccount(caller).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      const isBalance = /insufficient|balance/i.test(msg);
      throw new AgentKitError(
        isBalance ? AgentKitErrorCode.INSUFFICIENT_BALANCE : AgentKitErrorCode.ACCOUNT_FETCH_FAILED,
        `Failed to fetch account ${caller}: ${msg}`,
        ctx({ caller }),
        err
      );
    });

    const contract = new Contract(contractAddress);

    const sorobanOperation = {
      contract,
      functionName: functName,
      args: values == null ? undefined : Array.isArray(values) ? values : [values],
    };
    const transaction = buildTransaction("lp", sourceAccount, sorobanOperation);

    const simulation = await server.simulateTransaction(transaction).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Simulation failed for ${functName}: ${msg}`);
      throw new AgentKitError(
        AgentKitErrorCode.SIMULATION_FAILED,
        `Failed to simulate transaction: ${msg}`,
        ctx({ operation: functName }),
        err
      );
    });

    console.log(`Simulation response for ${functName}:`, JSON.stringify(simulation, null, 2));

    if ("results" in simulation && Array.isArray(simulation.results) && simulation.results.length > 0) {
      console.log(`Read-only call detected for ${functName}`);
      const result = simulation.results[0];
      if (result.xdr) {
        try {
          const scVal = xdr.ScVal.fromXDR(result.xdr, "base64");
          const parsedValue = scValToNative(scVal);
          console.log(`Parsed simulation result for ${functName}:`, parsedValue);
          return parsedValue;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`Failed to parse XDR for ${functName}:`, err);
          throw new AgentKitError(
            AgentKitErrorCode.PARSE_FAILED,
            `Failed to parse simulation result: ${msg}`,
            ctx({ operation: functName }),
            err
          );
        }
      }
      console.error(`No xdr field in simulation results[0] for ${functName}:`, result);
      throw new AgentKitError(
        AgentKitErrorCode.SIMULATION_FAILED,
        "No return value in simulation results",
        ctx({ operation: functName })
      );
    } else if ("error" in simulation) {
      const simError = String(simulation.error);
      console.error(`Simulation error for ${functName}:`, simError);
      const code = classifySimulationError(simError);
      throw new AgentKitError(
        code,
        `Simulation failed: ${simError}`,
        ctx({ operation: functName })
      );
    }

    console.log(`Submitting transaction for ${functName}`);
    const preparedTx = await server.prepareTransaction(transaction).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Prepare transaction failed for ${functName}: ${msg}`);
      throw new AgentKitError(
        AgentKitErrorCode.PREPARE_FAILED,
        `Failed to prepare transaction: ${msg}`,
        ctx({ operation: functName }),
        err
      );
    });
    const prepareTxXDR = preparedTx.toXDR();

    let signedTxResponse: string;
    try {
      signedTxResponse = signTransaction(prepareTxXDR, networkPassphrase);
    } catch (err: unknown) {
      const msg = err instanceof Error ? (err as Error).message : String(err);
      throw new AgentKitError(
        AgentKitErrorCode.SIGN_FAILED,
        `Failed to sign transaction: ${msg}`,
        ctx({ operation: functName }),
        err
      );
    }

    const signedXDR = signedTxResponse;
    const tx = TransactionBuilder.fromXDR(signedXDR, Networks.TESTNET);
    const txResult = await server.sendTransaction(tx).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Send transaction failed for ${functName}: ${msg}`);
      throw new AgentKitError(
        AgentKitErrorCode.SEND_FAILED,
        `Send transaction failed: ${msg}`,
        ctx({ operation: functName }),
        err
      );
    });

    let txResponse = await server.getTransaction(txResult.hash);
    const maxRetries = 30;
    let retries = 0;

    while (txResponse.status === "NOT_FOUND" && retries < maxRetries) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      txResponse = await server.getTransaction(txResult.hash);
      retries++;
    }

    if (txResponse.status === "NOT_FOUND") {
      return {
        hash: txResult.hash,
        status: "PENDING",
        message: "Transaction is still pending. Please check status later using this hash.",
      };
    }

    if (txResponse.status !== "SUCCESS") {
      console.error(
        `Transaction failed for ${functName} with status: ${txResponse.status}`,
        JSON.stringify(txResponse, null, 2)
      );
      throw new AgentKitError(
        AgentKitErrorCode.TX_FAILED,
        `Transaction failed with status: ${txResponse.status}`,
        ctx({ hash: txResult.hash, status: txResponse.status })
      );
    }

    if (txResponse.returnValue) {
      try {
        const parsedValue = scValToNative(txResponse.returnValue);
        console.log(`Parsed transaction result for ${functName}:`, parsedValue);
        return parsedValue;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Failed to parse transaction return value for ${functName}:`, err);
        throw new AgentKitError(
          AgentKitErrorCode.PARSE_FAILED,
          `Failed to parse transaction result: ${msg}`,
          ctx({ operation: functName }),
          err
        );
      }
    }

    return null;
  } catch (error: unknown) {
    if (isAgentKitError(error)) throw error;
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`Error in contract interaction (${functName}):`, errorMessage);
    throw new AgentKitError(
      AgentKitErrorCode.UNKNOWN,
      errorMessage,
      ctx({ operation: functName }),
      error
    );
  }
};
  
// Contract interaction functions
export async function getShareId(caller: string): Promise<string | null> {
  try {
    const result = await contractInt(caller, "share_id", null, { operation: "share_id" });
    console.log("Share ID:", result);
    return result as string | null;
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("Failed to get share ID:", errorMessage);
    throw error;
  }
}

export async function deposit(
  caller: string,
  to: string,
  desiredA: string,
  minA: string,
  desiredB: string,
  minB: string
) {
  try {
    const toScVal = addressToScVal(to);
    const desiredAScVal = numberToI128(desiredA);
    const minAScVal = numberToI128(minA);
    const desiredBScVal = numberToI128(desiredB);
    const minBScVal = numberToI128(minB);
    await contractInt(caller, "deposit", [toScVal, desiredAScVal, minAScVal, desiredBScVal, minBScVal], {
      operation: "deposit",
      to,
      desiredA,
      minA,
      desiredB,
      minB,
    });
    console.log(`Deposited successfully to ${to}`);
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("Failed to deposit:", errorMessage);
    throw error;
  }
}

export async function swap(
  caller: string,
  to: string,
  buyA: boolean,
  out: string,
  inMax: string
) {
  try {
    const toScVal = addressToScVal(to);
    const buyAScVal = booleanToScVal(buyA);
    const outScVal = numberToI128(out);
    const inMaxScVal = numberToI128(inMax);
    await contractInt(caller, "swap", [toScVal, buyAScVal, outScVal, inMaxScVal], {
      operation: "swap",
      to,
      out,
      inMax,
    });
    console.log(`Swapped successfully to ${to}`);
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("Failed to swap:", errorMessage);
    throw error;
  }
}

export async function withdraw(
  caller: string,
  to: string,
  shareAmount: string,
  minA: string,
  minB: string
): Promise<readonly [BigInt, BigInt] | null> {
  try {
    const toScVal = addressToScVal(to);
    const shareAmountScVal = numberToI128(shareAmount);
    const minAScVal = numberToI128(minA);
    const minBScVal = numberToI128(minB);
    const result = await contractInt(
      caller,
      "withdraw",
      [toScVal, shareAmountScVal, minAScVal, minBScVal],
      { operation: "withdraw", to, shareAmount, minA, minB }
    );
    console.log(`Withdrawn successfully to ${to}:, ${result}`);
    return result ? (result as [BigInt, BigInt]) : null;
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("Failed to withdraw:", errorMessage);
    throw error;
  }
}

export async function getReserves(caller: string): Promise<readonly [BigInt, BigInt] | null> {
  try {
    const result = await contractInt(caller, "get_rsrvs", null, { operation: "get_rsrvs" });
    console.log("Reserves:", result);
    return result ? (result as [BigInt, BigInt]) : null;
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("Failed to get reserves:", errorMessage);
    throw error;
  }
}