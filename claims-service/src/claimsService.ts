import {
  type Claim,
  type ClaimAction,
  type NewClaim,
  TRANSITIONS,
  missingDocuments,
} from "./domain.js";
import { type ClaimStore, MemoryClaimStore } from "./store.js";

export class ClaimError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Claims workflow engine. Storage is pluggable: memory or PostgreSQL (claims_db). */
export class ClaimsService {
  constructor(private store: ClaimStore = new MemoryClaimStore()) {}

  async submit(input: NewClaim): Promise<Claim> {
    const now = new Date().toISOString();
    const claim: Claim = {
      id: await this.store.nextId(),
      policyId: input.policyId,
      customerId: input.customerId,
      claimType: input.claimType,
      claimedAmount: input.claimedAmount,
      description: input.description,
      documents: [...new Set(input.documents ?? [])],
      status: "SUBMITTED",
      history: [{ from: null, to: "SUBMITTED", action: "submit", at: now }],
      createdAt: now,
      updatedAt: now,
    };
    await this.store.insert(claim);
    return claim;
  }

  list(filter: { policyId?: string; status?: string }): Promise<Claim[]> {
    return this.store.list(filter);
  }

  async get(id: string): Promise<Claim> {
    const claim = await this.store.get(id);
    if (!claim) throw new ClaimError(404, "NOT_FOUND", `Claim ${id} not found`);
    return claim;
  }

  async addDocuments(id: string, documents: string[]): Promise<Claim> {
    const updated = await this.store.update(id, (claim) => {
      if (claim.status === "SETTLED" || claim.status === "REJECTED") {
        throw new ClaimError(409, "CLAIM_CLOSED", `Claim ${id} is ${claim.status}`);
      }
      claim.documents = [...new Set([...claim.documents, ...documents])];
      claim.updatedAt = new Date().toISOString();
    });
    if (!updated) throw new ClaimError(404, "NOT_FOUND", `Claim ${id} not found`);
    return updated;
  }

  async transition(id: string, action: string, opts: { note?: string; approvedAmount?: number } = {}): Promise<Claim> {
    const rule = TRANSITIONS[action as ClaimAction];
    if (!rule) {
      throw new ClaimError(400, "BAD_REQUEST", `Unknown action '${action}'. Use: ${Object.keys(TRANSITIONS).join(", ")}`);
    }
    const updated = await this.store.update(id, (claim) => {
      if (!rule.from.includes(claim.status)) {
        throw new ClaimError(409, "INVALID_TRANSITION", `Cannot ${action} a claim in status ${claim.status}`);
      }
      if (action === "approve") {
        const missing = missingDocuments(claim);
        if (missing.length > 0) {
          throw new ClaimError(422, "DOCUMENTS_MISSING", `Missing documents: ${missing.join(", ")}`);
        }
        const amount = opts.approvedAmount ?? claim.claimedAmount;
        if (amount <= 0 || amount > claim.claimedAmount) {
          throw new ClaimError(400, "BAD_REQUEST", "approvedAmount must be between 0 and claimedAmount");
        }
        claim.approvedAmount = amount;
      }
      const now = new Date().toISOString();
      claim.history.push({ from: claim.status, to: rule.to, action: action as ClaimAction, note: opts.note, at: now });
      claim.status = rule.to;
      claim.updatedAt = now;
    });
    if (!updated) throw new ClaimError(404, "NOT_FOUND", `Claim ${id} not found`);
    return updated;
  }
}
