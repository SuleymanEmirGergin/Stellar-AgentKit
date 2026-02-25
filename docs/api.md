# Stellar AgentKit API Reference

The `AgentClient` provides a unified interface for interacting with the Stellar blockchain, supporting swaps, cross-chain bridging, liquidity pool operations, and token issuance.

**Generated API docs:** Run `npm run docs:generate` to generate TypeDoc output in `docs/api-reference/`.

---

## AgentClient

### Constructor

```typescript
new AgentClient(config: AgentConfig)
```

**Parameters:**

- `config.network`: `"testnet" | "mainnet"` - The Stellar network to connect to.
- `config.publicKey`: `string` (optional) - The public key of the account performing operations. Defaults to `STELLAR_PUBLIC_KEY` environment variable.
- `config.rpcUrl`: `string` (optional) - Custom RPC URL for Soroban interactions.
- `config.allowMainnet`: `boolean` (optional) - Must be `true` to allow mainnet operations.
- `config.allowMainnetTokenIssuance`: `boolean` (optional) - Set `true` for token issuance on mainnet (also requires `ALLOW_MAINNET_TOKEN_ISSUANCE=true` in .env).

**Example:**

```typescript
import { AgentClient } from "stellartools";

const agent = new AgentClient({
  network: "testnet",
});
```

---

### Methods

#### `swap(params)`

Performs a token swap using the liquidity contract.

**Parameters:**

- `params.to`: `string` - Destination address for the swapped tokens.
- `params.buyA`: `boolean` - `true` to buy asset A, `false` to buy asset B.
- `params.out`: `string` - Amount of output tokens.
- `params.inMax`: `string` - Maximum amount of input tokens allowed.

**Returns:** `Promise<any>` – Transaction result or parsed return value.

**Throws:** `AgentKitError` with `code` e.g. `INVALID_ADDRESS`, `SLIPPAGE_TOO_HIGH`, `SIMULATION_FAILED`, `TX_FAILED` (see Error contract below).

**Example:**

```typescript
await agent.swap({
  to: "GB...",
  buyA: true,
  out: "100",
  inMax: "110",
});
```

#### `bridge(params)`

Bridges tokens from Stellar to EVM-compatible chains using Allbridge.

**Parameters:**

- `params.amount`: `string` - Amount of tokens to bridge.
- `params.toAddress`: `string` - Destination address on the target chain (e.g., ETH address).

**Returns:** `Promise<any>` – Result with `status` ("confirmed" | "pending" | "trustline_submitted" | "pending_restore"), `hash`, `network`.

**Throws:** `AgentKitError` with `code` `NETWORK_BLOCKED` or `TX_FAILED` (see Error contract below).

**Example:**

```typescript
await agent.bridge({
  amount: "50",
  toAddress: "0x123...",
});
```

#### `launchToken(params)`

Launches a Stellar classic asset: sets up trustline and mints initial supply to distributor. Mainnet requires `allowMainnetTokenIssuance: true` and `ALLOW_MAINNET_TOKEN_ISSUANCE=true` in .env.

**Parameters:**

- `params.symbol`: `string` - Asset code (1–12 alphanumeric).
- `params.initialSupply`: `string` - Initial supply to mint (e.g. `"1000.0000000"`).
- `params.issuerSecretKey`: `string` - Issuer account secret key.
- `params.distributorPublicKey`: `string` - Distributor account (receives mint).
- `params.decimals`: `number` (optional) - 0–7; default 7.
- `params.distributorSecretKey`: `string` (optional) - Required to submit changeTrust; if omitted, only payment is submitted.
- `params.lockIssuer`: `boolean` (optional) - Set AUTH_REQUIRED on issuer.

**Returns:** `Promise<LaunchTokenResult>` – `{ status: "launched" | "idempotent_skip", symbol, issuer, distributor, trustlineHash?, paymentHash? }`.

**Throws:** `AgentKitError` with `code` `NETWORK_BLOCKED`, `INVALID_DECIMALS`, `INVALID_SUPPLY`, `TRUSTLINE_FAILED`, `MINT_FAILED`.

**Example:**

```typescript
await agent.launchToken({
  symbol: "MYT",
  initialSupply: "1000.0000000",
  issuerSecretKey: "S...",
  distributorPublicKey: "G...",
  distributorSecretKey: "S...",
});
```

---

### Liquidity Pool (LP) Operations

Accessed via `agent.lp`.

#### `agent.lp.deposit(params)`

Deposits assets into the liquidity pool.

**Parameters:**

- `params.to`: `string` - Address to receive the LP shares.
- `params.desiredA`: `string` - Desired amount of asset A.
- `params.minA`: `string` - Minimum amount of asset A.
- `params.desiredB`: `string` - Desired amount of asset B.
- `params.minB`: `string` - Minimum amount of asset B.

#### `agent.lp.withdraw(params)`

Withdraws assets from the liquidity pool.

**Parameters:**

- `params.to`: `string` - Address to receive the withdrawn assets.
- `params.shareAmount`: `string` - Amount of LP shares to burn.
- `params.minA`: `string` - Minimum amount of asset A to receive.
- `params.minB`: `string` - Minimum amount of asset B to receive.

#### `agent.lp.getReserves()`

Returns the current reserves of the liquidity pool.

**Returns:** `Promise<[bigint, bigint]>`

#### `agent.lp.getShareId()`

Returns the share ID of the liquidity pool.

**Returns:** `Promise<string>`

---

## Error contract (AgentKitError)

All public methods may throw `AgentKitError` (not plain `Error`). Use `error.code` for stable handling and `error.context` for debugging (asset, amount, network, hash, etc.).

**Type guard:** `import { isAgentKitError } from "stellartools";` then `if (isAgentKitError(e)) { e.code; e.context; }`.

| Code | Description | Typical operations |
|------|-------------|---------------------|
| `INVALID_ADDRESS` | Invalid Stellar address format | swap, lp.deposit, lp.withdraw, launchToken (symbol) |
| `INSUFFICIENT_BALANCE` | Account balance or simulation balance error | swap, lp |
| `MISSING_TRUSTLINE` | Trustline required (simulation hint) | swap |
| `SLIPPAGE_TOO_HIGH` | Slippage / inMax exceeded | swap |
| `NETWORK_BLOCKED` | Mainnet not allowed (missing opt-in) | bridge, launchToken |
| `SIMULATION_FAILED` | Soroban simulation failed | swap, lp |
| `TX_FAILED` | Transaction failed (status/hash in context) | swap, lp, bridge |
| `PARSE_FAILED` | Failed to parse simulation or tx result | swap, lp |
| `CONFIG_MISSING` | Missing env (e.g. STELLAR_PUBLIC_KEY) | tools |
| `ACCOUNT_FETCH_FAILED` | Failed to fetch account from RPC | swap, lp |
| `PREPARE_FAILED` | Failed to prepare transaction | swap, lp |
| `SIGN_FAILED` | Failed to sign transaction | swap, lp |
| `SEND_FAILED` | Failed to send transaction | swap, lp |
| `TOOL_EXECUTION_FAILED` | Tool catch-all (wraps other errors) | tools |
| `INVALID_DECIMALS` | decimals out of range 0–7 | launchToken |
| `INVALID_SUPPLY` | initialSupply not positive | launchToken |
| `TRUSTLINE_FAILED` | changeTrust failed | launchToken |
| `MINT_FAILED` | Payment (mint) failed | launchToken |
| `UNKNOWN` | Unclassified error (cause in error.cause) | any |

**Example:**

```typescript
try {
  await agent.swap({ to: "G...", buyA: true, out: "100", inMax: "110" });
} catch (e) {
  if (isAgentKitError(e)) {
    if (e.code === AgentKitErrorCode.SLIPPAGE_TOO_HIGH) {
      console.error("Slippage:", e.context?.out, e.context?.inMax);
    }
    console.error(e.code, e.context);
  }
  throw e;
}
```
