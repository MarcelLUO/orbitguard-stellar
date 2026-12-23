# OrbitGuard — AI Agent Payment Guard & Time-Locked Escrow on Stellar

Built for **Stellar Hacks: Full Orbit** on DoraHacks (`$10,000` prize pool, deadline **2026-12-29**).

## What It Solves
Giving an autonomous AI agent a full-privilege wallet key risks prompt-injection drains and unbounded spend.
**OrbitGuard** pairs:
1. **Native Stellar Multisig Delegation**: The Owner sets `masterWeight=2`, `medThreshold=1`, `highThreshold=2` and adds the AI agent's key with `weight=1`. The agent can authorize payments and escrow creations — **it can never replace signers or merge the Owner account**.
2. **Deterministic Pre-Sign Policy Engine** (`src/policy.mjs`): Enforces merchant allowlist, per-transaction XLM cap, rolling 24h budget cap, and nonce replay protection in plain code before signing.
3. **SHA-256 Task Receipt Binding**: Every settlement binds `Memo.hash(SHA-256(canonicalReceipt))` on-chain.
4. **Time-Locked Claimable Balance Escrow**: Funds are escrowed in a native Stellar Claimable Balance payable to the Merchant before the deadline, or refundable to the Owner automatically after expiration.
5. **Live Zero-Backend Verification Dashboard** (`public/index.html`): Reads `data/demo-proof.json` and refreshes live balances directly from Stellar Horizon Testnet.

## Quickstart

```bash
npm install
npm test      # verify deterministic policy guardrails
npm run demo  # execute live end-to-end Stellar Testnet flow & write data/demo-proof.json
npm run serve # open http://127.0.0.1:8090/
```

Generated Testnet secrets are saved exclusively to gitignored `.env.testnet` and never committed or written to `data/demo-proof.json`.
