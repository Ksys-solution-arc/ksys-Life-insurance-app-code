import pg from "pg";
import type { Claim } from "./domain.js";

/**
 * Where claims are kept. PgClaimStore (claims_db) is used when DATABASE_URL is set,
 * MemoryClaimStore otherwise (tests, quick local runs).
 */
export interface ClaimStore {
  nextId(): Promise<string>;
  insert(claim: Claim): Promise<void>;
  get(id: string): Promise<Claim | undefined>;
  list(filter: { policyId?: string; status?: string }): Promise<Claim[]>;
  /** Loads the claim, lets `change` edit it, and saves it atomically. Throwing in `change` saves nothing. */
  update(id: string, change: (claim: Claim) => void): Promise<Claim | undefined>;
}

export class MemoryClaimStore implements ClaimStore {
  private claims = new Map<string, Claim>();
  private sequence = 300000;

  async nextId() {
    return `CLM-${++this.sequence}`;
  }
  async insert(claim: Claim) {
    this.claims.set(claim.id, structuredClone(claim));
  }
  async get(id: string) {
    const c = this.claims.get(id);
    return c && structuredClone(c);
  }
  async list(filter: { policyId?: string; status?: string }) {
    return [...this.claims.values()]
      .filter(
        (c) =>
          (!filter.policyId || c.policyId === filter.policyId) &&
          (!filter.status || c.status === filter.status),
      )
      .map((c) => structuredClone(c));
  }
  async update(id: string, change: (claim: Claim) => void) {
    const current = this.claims.get(id);
    if (!current) return undefined;
    const draft = structuredClone(current);
    change(draft);
    this.claims.set(id, draft);
    return structuredClone(draft);
  }
}

const SCHEMA = `
CREATE SEQUENCE IF NOT EXISTS claim_seq START 300001;
CREATE TABLE IF NOT EXISTS claims (
    id              TEXT PRIMARY KEY,
    policy_id       TEXT NOT NULL,
    customer_id     TEXT NOT NULL,
    claim_type      TEXT NOT NULL,
    status          TEXT NOT NULL,
    claimed_amount  NUMERIC(14, 2) NOT NULL,
    approved_amount NUMERIC(14, 2),
    description     TEXT,
    documents       JSONB NOT NULL DEFAULT '[]',
    history         JSONB NOT NULL DEFAULT '[]',
    created_at      TIMESTAMPTZ NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS claims_policy_id_idx ON claims (policy_id);
CREATE INDEX IF NOT EXISTS claims_status_idx ON claims (status);
`;

type Row = Record<string, any>;

function fromRow(r: Row): Claim {
  return {
    id: r.id,
    policyId: r.policy_id,
    customerId: r.customer_id,
    claimType: r.claim_type,
    claimedAmount: Number(r.claimed_amount),
    approvedAmount: r.approved_amount == null ? undefined : Number(r.approved_amount),
    description: r.description ?? undefined,
    documents: r.documents,
    status: r.status,
    history: r.history,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export class PgClaimStore implements ClaimStore {
  private constructor(private pool: pg.Pool) {}

  static async connect(url: string): Promise<PgClaimStore> {
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    let lastError: unknown;
    for (let i = 0; i < 30; i++) {
      try {
        await pool.query(SCHEMA);
        return new PgClaimStore(pool);
      } catch (e) {
        lastError = e;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    throw new Error(`cannot connect to claims database: ${String(lastError)}`);
  }

  async nextId() {
    const { rows } = await this.pool.query("SELECT nextval('claim_seq') AS n");
    return `CLM-${rows[0].n}`;
  }

  async insert(c: Claim) {
    await this.pool.query(
      `INSERT INTO claims (id, policy_id, customer_id, claim_type, status, claimed_amount,
         approved_amount, description, documents, history, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [c.id, c.policyId, c.customerId, c.claimType, c.status, c.claimedAmount, c.approvedAmount ?? null,
       c.description ?? null, JSON.stringify(c.documents), JSON.stringify(c.history), c.createdAt, c.updatedAt],
    );
  }

  async get(id: string) {
    const { rows } = await this.pool.query("SELECT * FROM claims WHERE id = $1", [id]);
    return rows[0] ? fromRow(rows[0]) : undefined;
  }

  async list(filter: { policyId?: string; status?: string }) {
    const { rows } = await this.pool.query(
      `SELECT * FROM claims
       WHERE ($1::text IS NULL OR policy_id = $1) AND ($2::text IS NULL OR status = $2)
       ORDER BY created_at`,
      [filter.policyId ?? null, filter.status ?? null],
    );
    return rows.map(fromRow);
  }

  async update(id: string, change: (claim: Claim) => void) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query("SELECT * FROM claims WHERE id = $1 FOR UPDATE", [id]);
      if (!rows[0]) {
        await client.query("ROLLBACK");
        return undefined;
      }
      const claim = fromRow(rows[0]);
      change(claim);
      await client.query(
        `UPDATE claims SET status = $2, approved_amount = $3, documents = $4, history = $5, updated_at = $6
         WHERE id = $1`,
        [id, claim.status, claim.approvedAmount ?? null, JSON.stringify(claim.documents),
         JSON.stringify(claim.history), claim.updatedAt],
      );
      await client.query("COMMIT");
      return claim;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool.end();
  }
}
