import crypto from "node:crypto";

/**
 * Deterministic payment policy guard for autonomous AI agents settling on Stellar.
 * Blocks unauthorized destinations, per-transaction overspend, rolling 24h budget exhaustion,
 * and replayed task receipt nonces BEFORE any transaction is signed or broadcast.
 */
export class AgentPaymentPolicy {
  constructor({
    maxPerTxXlm = 5,
    maxDailyXlm = 15,
    allowedDestinations = [],
    history = [],
    usedNonces = [],
  } = {}) {
    this.maxPerTxXlm = Number(maxPerTxXlm);
    this.maxDailyXlm = Number(maxDailyXlm);
    this.allowedDestinations = new Set(allowedDestinations);
    this.history = history.map((h) => ({ ...h }));
    this.usedNonces = new Set(usedNonces);
  }

  /**
   * Compute canonical SHA-256 memo digest (32 bytes Buffer + hex string) for Stellar Memo.hash().
   */
  static computeReceiptHash({ taskId, merchant, amountXlm, deliverableSummary, nonce }) {
    const canonical = JSON.stringify({
      protocol: "orbitguard/v1",
      taskId: String(taskId),
      merchant: String(merchant),
      amountXlm: Number(amountXlm).toFixed(7),
      deliverableSummary: String(deliverableSummary),
      nonce: String(nonce),
    });
    const digest = crypto.createHash("sha256").update(canonical, "utf8").digest();
    return {
      canonical,
      hex: digest.toString("hex"),
      buffer: digest,
    };
  }

  spentLast24h(nowMs = Date.now()) {
    const cutoff = nowMs - 86400000;
    return this.history
      .filter((h) => h.timestampMs >= cutoff)
      .reduce((sum, h) => sum + Number(h.amountXlm || 0), 0);
  }

  evaluate(intent, nowMs = Date.now()) {
    const { taskId, destination, amountXlm, nonce, deliverableSummary = "" } = intent || {};
    const amt = Number(amountXlm);

    if (!taskId || !nonce) {
      return { allowed: false, code: "MISSING_METADATA", reason: "taskId and nonce are required." };
    }
    if (this.usedNonces.has(String(nonce))) {
      return { allowed: false, code: "REPLAY_BLOCKED", reason: `Nonce "${nonce}" was already settled.` };
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      return { allowed: false, code: "INVALID_AMOUNT", reason: "amountXlm must be a positive number." };
    }
    if (!this.allowedDestinations.has(String(destination))) {
      return {
        allowed: false,
        code: "DESTINATION_DENIED",
        reason: `Destination ${destination} is not on the merchant allowlist.`,
      };
    }
    if (amt > this.maxPerTxXlm) {
      return {
        allowed: false,
        code: "PER_TX_CAP_EXCEEDED",
        reason: `Requested ${amt} XLM exceeds per-transaction cap of ${this.maxPerTxXlm} XLM.`,
      };
    }
    const spent = this.spentLast24h(nowMs);
    if (spent + amt > this.maxDailyXlm + 1e-9) {
      return {
        allowed: false,
        code: "DAILY_CAP_EXCEEDED",
        reason: `Spent ${spent} XLM in last 24h; adding ${amt} XLM exceeds daily cap ${this.maxDailyXlm} XLM.`,
      };
    }

    const receiptHash = AgentPaymentPolicy.computeReceiptHash({
      taskId,
      merchant: destination,
      amountXlm: amt,
      deliverableSummary,
      nonce,
    });

    return {
      allowed: true,
      code: "APPROVED",
      amountXlm: amt,
      remainingDailyXlm: Number((this.maxDailyXlm - (spent + amt)).toFixed(7)),
      memoHashHex: receiptHash.hex,
      memoHashBuffer: receiptHash.buffer,
    };
  }

  recordSettlement(intent, txHash, nowMs = Date.now()) {
    this.usedNonces.add(String(intent.nonce));
    this.history.push({
      taskId: String(intent.taskId),
      destination: String(intent.destination),
      amountXlm: Number(intent.amountXlm),
      nonce: String(intent.nonce),
      txHash: String(txHash),
      timestampMs: nowMs,
    });
  }
}
