/**
 * Error codes used by Stellar AgentKit for programmatic handling and debugging.
 * Use with {@link AgentKitError}; check `error.code` in catch blocks for stable handling.
 */
export enum AgentKitErrorCode {
  INVALID_ADDRESS = "INVALID_ADDRESS",
  INSUFFICIENT_BALANCE = "INSUFFICIENT_BALANCE",
  MISSING_TRUSTLINE = "MISSING_TRUSTLINE",
  SLIPPAGE_TOO_HIGH = "SLIPPAGE_TOO_HIGH",
  NETWORK_BLOCKED = "NETWORK_BLOCKED",
  SIMULATION_FAILED = "SIMULATION_FAILED",
  TX_FAILED = "TX_FAILED",
  PARSE_FAILED = "PARSE_FAILED",
  CONFIG_MISSING = "CONFIG_MISSING",
  ACCOUNT_FETCH_FAILED = "ACCOUNT_FETCH_FAILED",
  PREPARE_FAILED = "PREPARE_FAILED",
  SIGN_FAILED = "SIGN_FAILED",
  SEND_FAILED = "SEND_FAILED",
  TOOL_EXECUTION_FAILED = "TOOL_EXECUTION_FAILED",
  UNKNOWN = "UNKNOWN",
  // Token issuance (Issue #13)
  INVALID_DECIMALS = "INVALID_DECIMALS",
  INVALID_SUPPLY = "INVALID_SUPPLY",
  TRUSTLINE_FAILED = "TRUSTLINE_FAILED",
  MINT_FAILED = "MINT_FAILED",
  IDEMPOTENT_SKIP = "IDEMPOTENT_SKIP",
  /** Generic validation error (e.g. invalid params) */
  VALIDATION = "VALIDATION",
  /** Asset/code already exists (idempotency) */
  ASSET_ALREADY_EXISTS = "ASSET_ALREADY_EXISTS",
}

/**
 * Context attached to AgentKitError for debugging (asset, amount, network, etc.).
 * @property operation - Operation name (e.g. "swap", "deposit")
 * @property asset - Asset code or address
 * @property amount - Amount string involved
 * @property network - Network (e.g. "stellar-mainnet")
 * @property to - Destination address
 * @property hash - Transaction hash
 * @property status - Transaction or error status
 * @property phase - Phase (e.g. "restore" for bridge)
 */
export interface AgentKitErrorContext {
  operation?: string;
  asset?: string;
  amount?: string;
  network?: string;
  to?: string;
  hash?: string;
  status?: string;
  phase?: string;
  [k: string]: unknown;
}

/**
 * Standard error type for Stellar AgentKit. Provides a stable `code`, human-readable
 * `message`, optional `context` for debugging, and optional `cause` for the original error.
 *
 * @example
 * try {
 *   await agent.swap({ to: "G...", buyA: true, out: "100", inMax: "110" });
 * } catch (e) {
 *   if (isAgentKitError(e)) {
 *     if (e.code === AgentKitErrorCode.SLIPPAGE_TOO_HIGH) { ... }
 *     console.error(e.context?.out, e.context?.inMax);
 *   }
 *   throw e;
 * }
 */
export class AgentKitError extends Error {
  /** Stable code for programmatic handling; see {@link AgentKitErrorCode} */
  readonly code: AgentKitErrorCode;
  /** Optional context (operation, asset, amount, network, hash, etc.) for debugging */
  readonly context?: AgentKitErrorContext;
  /** Original error when this wraps a lower-level failure */
  readonly cause?: unknown;

  /**
   * @param code - Error code from {@link AgentKitErrorCode}
   * @param message - Human-readable message
   * @param context - Optional context object for debugging
   * @param cause - Optional original error
   */
  constructor(
    code: AgentKitErrorCode,
    message: string,
    context?: AgentKitErrorContext,
    cause?: unknown
  ) {
    super(message);
    this.name = "AgentKitError";
    this.code = code;
    this.context = context;
    this.cause = cause;
    Object.setPrototypeOf(this, AgentKitError.prototype);
  }

  toJSON(): { name: string; code: string; message: string; context?: AgentKitErrorContext } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      ...(this.context && Object.keys(this.context).length > 0 ? { context: this.context } : {}),
    };
  }
}

/**
 * Type guard: returns true if the value is an AgentKitError.
 * @param value - Value to check
 * @returns True if value is an instance of AgentKitError
 */
export function isAgentKitError(value: unknown): value is AgentKitError {
  return value instanceof AgentKitError;
}

/**
 * Classify a simulation error string into an AgentKitErrorCode when possible.
 * Used for Soroban simulation.error messages (e.g. slippage, trustline, balance).
 * @param errorStr - Raw simulation error string from Soroban
 * @returns Classified code (SLIPPAGE_TOO_HIGH, MISSING_TRUSTLINE, INSUFFICIENT_BALANCE, or SIMULATION_FAILED)
 */
export function classifySimulationError(errorStr: string): AgentKitErrorCode {
  const lower = errorStr.toLowerCase();
  if (/\bslippage\b/.test(lower) || /\bexceeded\s*max\b/.test(lower)) return AgentKitErrorCode.SLIPPAGE_TOO_HIGH;
  if (/\btrust\b/.test(lower) || /\btrustline\b/.test(lower) || /\blimit\b/.test(lower)) return AgentKitErrorCode.MISSING_TRUSTLINE;
  if (/\bbalance\b/.test(lower) || /\binsufficient\b/.test(lower)) return AgentKitErrorCode.INSUFFICIENT_BALANCE;
  return AgentKitErrorCode.SIMULATION_FAILED;
}

/** Alias for classifySimulationError (for backward compatibility). */
export const classifySimulationMessage = classifySimulationError;

/**
 * Create an AgentKitError with optional context and cause (API parity with vru/worktree).
 * @param code - Error code
 * @param message - Human-readable message
 * @param context - Optional context for debugging
 * @param cause - Optional original error
 */
export function createAgentKitError(
  code: AgentKitErrorCode,
  message: string,
  context?: AgentKitErrorContext,
  cause?: unknown
): AgentKitError {
  return new AgentKitError(code, message, context, cause);
}

/**
 * Wrap an unknown error into AgentKitError if it isn't already (API parity with vru/worktree).
 * @param error - Caught error
 * @param code - Fallback code when error is not AgentKitError
 * @param defaultMessage - Fallback message prefix
 * @param context - Optional context
 */
export function wrapToAgentKitError(
  error: unknown,
  code: AgentKitErrorCode,
  defaultMessage: string,
  context?: AgentKitErrorContext
): AgentKitError {
  if (isAgentKitError(error)) return error;
  const message = error instanceof Error ? error.message : String(error);
  return createAgentKitError(
    code,
    defaultMessage + (message ? `: ${message}` : ""),
    context,
    error
  );
}
