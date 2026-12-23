# DoraHacks BUIDL Submission Draft — Stellar Hacks: Full Orbit

- **Project Name**: OrbitGuard
- **Tagline**: Spend-capped AI agent delegation, SHA-256 receipt proofs, and time-locked Claimable Balance escrow on Stellar.
- **GitHub Repository**: `https://github.com/<YOUR_GITHUB_USERNAME>/orbitguard-stellar` *(push this folder first)*
- **Network**: Stellar Testnet
- **On-Chain Proof (Verified on Stellar Testnet, 2026-12-23)**:
  - Owner Account: `GAOP6ALXY2ANNWRR7I6ZPMULCBLF3M7K3VANSVOWUKBBQVAA5FATKCNY`
  - Agent Delegate Signer: `GAEPGADPRE4ZEG4ZA3IYPJ5ZUW4EV6R5VOW42TH7GXMH346WELVRVS6S`
  - Merchant Account: `GCUBO7MIEJ4KDNHV3TJQORQQG4WKOQEMUSP4JVGKD7AHW5RDOKI66N5S`
  - Claimable Balance ID: `0000000012a0b778631d05fb3521a76acfa686d04473d6baf877a516a2279257dd5eb9b4`
  - Delegation SetOptions tx: `https://stellar.expert/explorer/testnet/tx/d1e5bb36de7dc868e646746261636831320a633c1f29027d6df442ba7b675629`
  - Guarded Micropayment (3.5 XLM + SHA-256 Memo) tx: `https://stellar.expert/explorer/testnet/tx/e9b70f60b63a441a89b4951bbec8511b6a06109da1c32e15fbbbf899b465dfc4`
  - Create Time-Locked Escrow (7.0 XLM) tx: `https://stellar.expert/explorer/testnet/tx/d9517fa0f09c4e52609815b6c14a444820bebd4efc5a0b0fa38366b5d6a667f0`
  - Claim Escrow Balance (7.0 XLM) tx: `https://stellar.expert/explorer/testnet/tx/894c7d94fe8e0dca2ef0bee900d31b7413afb09a9e8e1db5dd911b6472bb9159`

## Description
OrbitGuard demonstrates safe autonomous AI agent commerce using native Stellar primitives with zero custom smart-contract attack surface:
- **Account-level delegated authority**: `setOptions` gives the agent signer `weight=1` (`medThreshold=1`) while keeping `highThreshold=2` (`masterWeight=2`) so compromised agent keys can never rotate signers or merge the treasury.
- **Deterministic pre-sign guardrails**: `AgentPaymentPolicy` blocks unknown merchants, per-transaction overspend, rolling 24h cap exhaustion, and replayed nonces before any transaction is signed.
- **Verifiable delivery receipts**: Every payment and escrow binds `Memo.hash(SHA-256(canonicalTaskReceipt))` directly on-chain.
- **Time-locked Claimable Balance escrow**: Funds can be claimed by the merchant upon delivery proof before expiry, or automatically reclaimed by the owner after expiry.
- **Live Explorer-backed Dashboard**: Static HTML/JS dashboard reading `data/demo-proof.json` and refreshing live Horizon Testnet balances.
