# Error contract (AgentKitError)

All public methods that perform transactions may throw **AgentKitError** with a stable `code` and optional `context` for debugging.

## Type

```ts
class AgentKitError extends Error {
  readonly code: AgentKitErrorCode;
  readonly message: string;
  readonly context?: AgentKitErrorContext;
  readonly cause?: unknown;
}
```

## Error codes (AgentKitErrorCode)

| Code | Typical scenario |
|------|------------------|
| `invalid_address` | Address format invalid (e.g. not G/C + 55 alphanumeric) |
| `insufficient_balance` | Simulation/balance check failed |
| `missing_trustline` | Trustline required but not present (e.g. launchToken before trustline) |
| `slippage_too_high` | Min amount / slippage check failed |
| `network_blocked` | Mainnet used without allowMainnet or env opt-in (ALLOW_MAINNET_BRIDGE, ALLOW_MAINNET_TOKEN_ISSUANCE) |
| `simulation_failed` | Soroban simulation failed |
| `transaction_failed` | Transaction submitted but failed on-chain or submit failed |
| `invalid_params` | Validation failed (missing/invalid params, decimals, supply) |
| `unknown` | Wrapped non-AgentKitError |

## Context fields

`context` may include: `operation`, `address`, `to`, `out`, `inMax`, `network`, `amount`, `toAddress`, `hash`, `assetCode`, and other operation-specific fields.

## Example

```ts
try {
  await agent.swap({ to: "G...", buyA: true, out: "100", inMax: "200" });
} catch (e) {
  if (e instanceof AgentKitError) {
    if (e.code === "invalid_address") console.error("Bad address:", e.context?.address);
    if (e.code === "slippage_too_high") console.error("Slippage:", e.context);
  }
  throw e;
}
```
