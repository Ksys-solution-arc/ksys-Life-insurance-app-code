import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { ClaimError, ClaimsService } from "../src/claimsService.js";
import { type ClaimStore, MemoryClaimStore, PgClaimStore } from "../src/store.js";

// Runs against claims_db when TEST_DATABASE_URL is set, otherwise in memory.
const url = process.env.TEST_DATABASE_URL;
const pgStore = url ? await PgClaimStore.connect(url) : undefined;
const newStore = (): ClaimStore => pgStore ?? new MemoryClaimStore();
after(() => pgStore?.close());

const deathClaim = {
  policyId: "POL-500001",
  customerId: "CUS-100001",
  claimType: "DEATH" as const,
  claimedAmount: 5_000_000,
};

const code = (c: string) => (e: unknown) => e instanceof ClaimError && e.code === c;

describe(`claims workflow (${url ? "PostgreSQL" : "memory"})`, () => {
  it("runs the happy path to settlement", async () => {
    const svc = new ClaimsService(newStore());
    const c = await svc.submit({
      ...deathClaim,
      documents: ["DEATH_CERTIFICATE", "CLAIM_FORM", "NOMINEE_ID", "BANK_PROOF"],
    });
    await svc.transition(c.id, "review");
    await svc.transition(c.id, "approve");
    await svc.transition(c.id, "settle");
    const settled = await svc.get(c.id);
    assert.equal(settled.status, "SETTLED");
    assert.equal(settled.approvedAmount, 5_000_000);
    assert.deepEqual(
      settled.history.map((h) => h.to),
      ["SUBMITTED", "UNDER_REVIEW", "APPROVED", "SETTLED"],
    );
  });

  it("blocks approval until required documents are in", async () => {
    const svc = new ClaimsService(newStore());
    const c = await svc.submit({ ...deathClaim, documents: ["CLAIM_FORM"] });
    await svc.transition(c.id, "review");
    await assert.rejects(svc.transition(c.id, "approve"), code("DOCUMENTS_MISSING"));
    assert.equal((await svc.get(c.id)).status, "UNDER_REVIEW", "a failed action must not be saved");

    await svc.transition(c.id, "requestInfo", { note: "Need death certificate" });
    await svc.addDocuments(c.id, ["DEATH_CERTIFICATE", "NOMINEE_ID", "BANK_PROOF"]);
    await svc.transition(c.id, "review");
    assert.equal((await svc.transition(c.id, "approve")).status, "APPROVED");
  });

  it("rejects invalid transitions", async () => {
    const svc = new ClaimsService(newStore());
    const c = await svc.submit(deathClaim);
    await assert.rejects(svc.transition(c.id, "settle"), code("INVALID_TRANSITION"));
  });

  it("does not approve more than was claimed", async () => {
    const svc = new ClaimsService(newStore());
    const c = await svc.submit({ ...deathClaim, claimType: "MATURITY", documents: ["CLAIM_FORM", "BANK_PROOF"] });
    await svc.transition(c.id, "review");
    await assert.rejects(svc.transition(c.id, "approve", { approvedAmount: 9_000_000 }), code("BAD_REQUEST"));
  });

  it("filters by policy", async () => {
    const svc = new ClaimsService(newStore());
    const c = await svc.submit({ ...deathClaim, policyId: `POL-${Date.now()}` });
    const found = await svc.list({ policyId: c.policyId });
    assert.deepEqual(found.map((x) => x.id), [c.id]);
  });

  it("returns 404 for an unknown claim", async () => {
    const svc = new ClaimsService(newStore());
    await assert.rejects(svc.get("CLM-1"), code("NOT_FOUND"));
  });
});
