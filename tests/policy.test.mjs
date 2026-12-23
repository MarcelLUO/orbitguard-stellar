import test from "node:test";
import assert from "node:assert/strict";
import { AgentPaymentPolicy } from "../src/policy.mjs";

const MERCHANT = "GBVFTZL5HIPT4PFQVTZVIWR77V7LWYCXU4CLYWWHHOEXB64XPG5LDMTU";
const UNKNOWN = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

test("approves valid allowlisted intent within caps and produces deterministic 32-byte SHA-256 memo hash", () => {
  const policy = new AgentPaymentPolicy({
    maxPerTxXlm: 5,
    maxDailyXlm: 10,
    allowedDestinations: [MERCHANT],
  });
  const intent = {
    taskId: "t-1",
    destination: MERCHANT,
    amountXlm: 3.5,
    nonce: "n-1",
    deliverableSummary: "report",
  };
  const d1 = policy.evaluate(intent, 1000);
  const d2 = policy.evaluate(intent, 1000);
  assert.equal(d1.allowed, true);
  assert.equal(d1.memoHashBuffer.length, 32);
  assert.equal(d1.memoHashHex, d2.memoHashHex);
  assert.equal(d1.remainingDailyXlm, 6.5);
});

test("blocks unknown destination, per-tx overspend, daily cap exhaustion, and nonce replay", () => {
  const policy = new AgentPaymentPolicy({
    maxPerTxXlm: 5,
    maxDailyXlm: 8,
    allowedDestinations: [MERCHANT],
  });
  const now = Date.parse("2026-12-23T04:00:00Z");

  assert.equal(
    policy.evaluate({ taskId: "t", destination: UNKNOWN, amountXlm: 1, nonce: "n1" }, now).code,
    "DESTINATION_DENIED"
  );
  assert.equal(
    policy.evaluate({ taskId: "t", destination: MERCHANT, amountXlm: 6, nonce: "n2" }, now).code,
    "PER_TX_CAP_EXCEEDED"
  );

  const ok = { taskId: "t", destination: MERCHANT, amountXlm: 5, nonce: "n3" };
  assert.equal(policy.evaluate(ok, now).allowed, true);
  policy.recordSettlement(ok, "txhash123", now);

  assert.equal(
    policy.evaluate(ok, now + 1000).code,
    "REPLAY_BLOCKED"
  );
  assert.equal(
    policy.evaluate({ taskId: "t2", destination: MERCHANT, amountXlm: 4, nonce: "n4" }, now + 1000).code,
    "DAILY_CAP_EXCEEDED"
  );
});
