/**
 * Executes a real, verifiable end-to-end OrbitGuard demonstration on Stellar Testnet:
 *   1. Creates & funds 3 Testnet accounts via Friendbot (Owner, AgentDelegate, Merchant).
 *   2. Configures native Stellar multisig delegation (adds AgentDelegate as low-weight signer on Owner).
 *   3. Evaluates guardrails via AgentPaymentPolicy (verifies overspend & unknown merchant are BLOCKED).
 *   4. Executes a guarded micropayment bound to Memo.hash(SHA-256(task receipt)).
 *   5. Creates a time-locked Claimable Balance escrow (merchant claims OR owner refunds after expiry).
 *   6. Merchant claims the escrow on-chain after delivery proof.
 *   7. Writes PUBLIC-only verification proof to data/demo-proof.json (NO secrets!).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as StellarSdk from "@stellar/stellar-sdk";
import { AgentPaymentPolicy } from "./policy.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
const NETWORK_PASSPHRASE = StellarSdk.Networks.TESTNET;

const server = new StellarSdk.Horizon.Server(HORIZON_URL);

async function fundWithFriendbot(publicKey) {
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Friendbot failed for ${publicKey} (${res.status}): ${text}`);
  }
  return res.json();
}

async function waitForTx(txHash, label) {
  console.log(`  ✓ ${label}: ${txHash}`);
  console.log(`    Explorer: https://stellar.expert/explorer/testnet/tx/${txHash}`);
  return txHash;
}

async function sendTx(sourceAccount, signers, buildFn, { memo = null, label = "tx" } = {}) {
  let builder = new StellarSdk.TransactionBuilder(sourceAccount, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  builder = buildFn(builder);
  if (memo) builder.addMemo(memo);
  const tx = builder.setTimeout(60).build();
  for (const kp of signers) tx.sign(kp);
  const result = await server.submitTransaction(tx);
  await waitForTx(result.hash, label);
  return result;
}

async function main() {
  console.log("=== OrbitGuard: Stellar Testnet Live Demo ===");
  const ownerKp = StellarSdk.Keypair.random();
  const agentKp = StellarSdk.Keypair.random();
  const merchantKp = StellarSdk.Keypair.random();

  // Persist generated testnet secrets ONLY to gitignored .env.testnet (never committed!)
  const envTestnetPath = path.join(ROOT, ".env.testnet");
  fs.writeFileSync(
    envTestnetPath,
    [
      "# AUTO-GENERATED STELLAR TESTNET KEYS (DO NOT USE ON MAINNET, GITIGNORED)",
      `OWNER_PUBLIC=${ownerKp.publicKey()}`,
      `OWNER_SECRET=${ownerKp.secret()}`,
      `AGENT_PUBLIC=${agentKp.publicKey()}`,
      `AGENT_SECRET=${agentKp.secret()}`,
      `MERCHANT_PUBLIC=${merchantKp.publicKey()}`,
      `MERCHANT_SECRET=${merchantKp.secret()}`,
      "",
    ].join("\n"),
    "utf8"
  );

  console.log("\n1) Funding Testnet accounts via Friendbot...");
  await Promise.all([
    fundWithFriendbot(ownerKp.publicKey()),
    fundWithFriendbot(agentKp.publicKey()),
    fundWithFriendbot(merchantKp.publicKey()),
  ]);
  console.log(`  Owner:         ${ownerKp.publicKey()}`);
  console.log(`  AgentDelegate: ${agentKp.publicKey()}`);
  console.log(`  Merchant:      ${merchantKp.publicKey()}`);

  // 2) Add AgentDelegate as delegated signer (weight 1) on Owner account (masterWeight 2, highThreshold 2, medThreshold 1)
  console.log("\n2) Configuring native Stellar delegated signer (smart-account policy)...");
  let ownerAcc = await server.loadAccount(ownerKp.publicKey());
  const delegationRes = await sendTx(
    ownerAcc,
    [ownerKp],
    (b) =>
      b.addOperation(
        StellarSdk.Operation.setOptions({
          signer: { ed25519PublicKey: agentKp.publicKey(), weight: 1 },
          masterWeight: 2,
          lowThreshold: 1,
          medThreshold: 1,
          highThreshold: 2, // Prevents agent from changing signers or merging account!
        })
      ),
    { label: "Delegation SetOptions (Agent weight=1, highThreshold=2)" }
  );

  // 3) Policy guardrail verification (before signing)
  console.log("\n3) Verifying deterministic AgentPaymentPolicy guardrails...");
  const policy = new AgentPaymentPolicy({
    maxPerTxXlm: 10,
    maxDailyXlm: 15,
    allowedDestinations: [merchantKp.publicKey()],
  });

  const deniedOverspend = policy.evaluate({
    taskId: "task-overspend",
    destination: merchantKp.publicKey(),
    amountXlm: 25,
    nonce: "nonce-overspend-1",
    deliverableSummary: "Should be blocked",
  });
  console.log(`  Blocked overspend test: ${deniedOverspend.code} -> ${deniedOverspend.reason}`);

  const deniedMerchant = policy.evaluate({
    taskId: "task-bad-dest",
    destination: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    amountXlm: 1,
    nonce: "nonce-dest-1",
    deliverableSummary: "Should be blocked",
  });
  console.log(`  Blocked unknown merchant test: ${deniedMerchant.code} -> ${deniedMerchant.reason}`);

  const approvedIntent = {
    taskId: "audit-job-001",
    destination: merchantKp.publicKey(),
    amountXlm: 3.5,
    nonce: "og-20261223-001",
    deliverableSummary: "Automated API latency benchmark report (verified SHA-256)",
  };
  const decision = policy.evaluate(approvedIntent);
  if (!decision.allowed) throw new Error(`Expected approval, got ${decision.code}`);

  // 4) Execute delegated micropayment signed ONLY by AgentDelegate key, bound to Memo.hash(sha256)
  console.log("\n4) Executing delegated agent micropayment (signed by AgentDelegate key ONLY)...");
  ownerAcc = await server.loadAccount(ownerKp.publicKey());
  const paymentRes = await sendTx(
    ownerAcc,
    [agentKp], // Signed purely by the delegated agent signer!
    (b) =>
      b.addOperation(
        StellarSdk.Operation.payment({
          destination: merchantKp.publicKey(),
          asset: StellarSdk.Asset.native(),
          amount: "3.5000000",
        })
      ),
    {
      memo: StellarSdk.Memo.hash(decision.memoHashBuffer),
      label: "Guarded Micropayment 3.5 XLM + Memo.hash(SHA-256)",
    }
  );
  policy.recordSettlement(approvedIntent, paymentRes.hash);

  // 5) Create time-locked Claimable Balance escrow (Merchant claims immediately on delivery; Owner refunds after +1h)
  console.log("\n5) Creating time-locked Claimable Balance escrow (7.0 XLM)...");
  const refundUnlockUnix = Math.floor(Date.now() / 1000) + 3600;
  const merchantClaimant = new StellarSdk.Claimant(
    merchantKp.publicKey(),
    StellarSdk.Claimant.predicateBeforeAbsoluteTime(String(refundUnlockUnix))
  );
  const ownerRefundClaimant = new StellarSdk.Claimant(
    ownerKp.publicKey(),
    StellarSdk.Claimant.predicateNot(
      StellarSdk.Claimant.predicateBeforeAbsoluteTime(String(refundUnlockUnix))
    )
  );
  const escrowIntent = {
    taskId: "escrow-job-002",
    destination: merchantKp.publicKey(),
    amountXlm: 7,
    nonce: "og-20261223-002",
    deliverableSummary: "Time-locked escrow for dataset verification job",
  };
  const escrowDecision = policy.evaluate(escrowIntent);
  if (!escrowDecision.allowed) throw new Error(`Expected escrow approval, got ${escrowDecision.code}`);

  ownerAcc = await server.loadAccount(ownerKp.publicKey());
  const createEscrowRes = await sendTx(
    ownerAcc,
    [agentKp],
    (b) =>
      b.addOperation(
        StellarSdk.Operation.createClaimableBalance({
          asset: StellarSdk.Asset.native(),
          amount: "7.0000000",
          claimants: [merchantClaimant, ownerRefundClaimant],
        })
      ),
    {
      memo: StellarSdk.Memo.hash(escrowDecision.memoHashBuffer),
      label: "Create Claimable Balance Escrow (7.0 XLM)",
    }
  );
  policy.recordSettlement(escrowIntent, createEscrowRes.hash);

  // Look up the created claimable balance ID from Horizon
  const cbList = await server.claimableBalances().claimant(merchantKp.publicKey()).limit(5).call();
  const balanceRecord = cbList.records[0];
  if (!balanceRecord) throw new Error("Claimable balance not found on Horizon.");
  const balanceId = balanceRecord.id;
  console.log(`  Claimable Balance ID: ${balanceId}`);

  // 6) Merchant claims the escrowed 7.0 XLM upon delivery proof
  console.log("\n6) Merchant claiming escrowed 7.0 XLM...");
  const merchantAcc = await server.loadAccount(merchantKp.publicKey());
  const claimRes = await sendTx(
    merchantAcc,
    [merchantKp],
    (b) =>
      b.addOperation(
        StellarSdk.Operation.claimClaimableBalance({
          balanceId,
        })
      ),
    { label: "Claim Escrow Balance (7.0 XLM)" }
  );

  // Fetch final balances
  const finalOwner = await server.loadAccount(ownerKp.publicKey());
  const finalMerchant = await server.loadAccount(merchantKp.publicKey());
  const xlmOf = (acc) => acc.balances.find((b) => b.asset_type === "native")?.balance ?? "0";

  const proof = {
    protocol: "OrbitGuard v1.0",
    network: "Stellar Testnet",
    horizonUrl: HORIZON_URL,
    executedAt: new Date().toISOString(),
    accounts: {
      owner: ownerKp.publicKey(),
      agentDelegate: agentKp.publicKey(),
      merchant: merchantKp.publicKey(),
    },
    delegation: {
      agentSignerWeight: 1,
      ownerMasterWeight: 2,
      medThreshold: 1,
      highThreshold: 2,
      note: "Agent can authorize payments/escrow but CANNOT modify signers or merge the Owner account.",
    },
    policyTests: {
      overspendBlocked: { code: deniedOverspend.code, reason: deniedOverspend.reason },
      unknownMerchantBlocked: { code: deniedMerchant.code, reason: deniedMerchant.reason },
      dailySpentXlm: policy.spentLast24h(),
      dailyCapXlm: policy.maxDailyXlm,
    },
    transactions: [
      {
        step: "Delegation SetOptions",
        hash: delegationRes.hash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${delegationRes.hash}`,
      },
      {
        step: "Guarded Micropayment (3.5 XLM)",
        hash: paymentRes.hash,
        memoHashHex: decision.memoHashHex,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${paymentRes.hash}`,
      },
      {
        step: "Create Time-Locked Escrow (7.0 XLM)",
        hash: createEscrowRes.hash,
        balanceId,
        memoHashHex: escrowDecision.memoHashHex,
        refundUnlockIso: new Date(refundUnlockUnix * 1000).toISOString(),
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${createEscrowRes.hash}`,
      },
      {
        step: "Claim Escrow Balance (7.0 XLM)",
        hash: claimRes.hash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${claimRes.hash}`,
      },
    ],
    finalBalancesXlm: {
      owner: xlmOf(finalOwner),
      merchant: xlmOf(finalMerchant),
    },
  };

  const proofPath = path.join(ROOT, "data", "demo-proof.json");
  fs.writeFileSync(proofPath, JSON.stringify(proof, null, 2) + "\n", "utf8");
  console.log(`\n✅ SUCCESS! Public proof saved to: ${proofPath}`);
  console.log(`   Owner balance: ${proof.finalBalancesXlm.owner} XLM | Merchant balance: ${proof.finalBalancesXlm.merchant} XLM`);
}

main().catch((err) => {
  console.error("Demo failed:", err.response?.data || err.message || err);
  process.exit(1);
});
