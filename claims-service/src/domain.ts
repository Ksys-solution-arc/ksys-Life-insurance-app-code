export type ClaimType = "DEATH" | "MATURITY" | "SURRENDER" | "RIDER";

export type ClaimStatus =
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "INFO_REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "SETTLED";

export type ClaimAction = "review" | "requestInfo" | "approve" | "reject" | "settle";

export interface HistoryEntry {
  from: ClaimStatus | null;
  to: ClaimStatus;
  action: ClaimAction | "submit";
  note?: string;
  at: string;
}

export interface Claim {
  id: string;
  policyId: string;
  customerId: string;
  claimType: ClaimType;
  claimedAmount: number;
  approvedAmount?: number;
  description?: string;
  documents: string[];
  status: ClaimStatus;
  history: HistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface NewClaim {
  policyId: string;
  customerId: string;
  claimType: ClaimType;
  claimedAmount: number;
  description?: string;
  documents?: string[];
}

/** The claims workflow. Each action is allowed only from the listed states. */
export const TRANSITIONS: Record<ClaimAction, { from: ClaimStatus[]; to: ClaimStatus }> = {
  review: { from: ["SUBMITTED", "INFO_REQUESTED"], to: "UNDER_REVIEW" },
  requestInfo: { from: ["UNDER_REVIEW"], to: "INFO_REQUESTED" },
  approve: { from: ["UNDER_REVIEW"], to: "APPROVED" },
  reject: { from: ["UNDER_REVIEW"], to: "REJECTED" },
  settle: { from: ["APPROVED"], to: "SETTLED" },
};

/** Documents each claim type needs before it can be approved. */
export const REQUIRED_DOCUMENTS: Record<ClaimType, string[]> = {
  DEATH: ["DEATH_CERTIFICATE", "CLAIM_FORM", "NOMINEE_ID", "BANK_PROOF"],
  MATURITY: ["CLAIM_FORM", "BANK_PROOF"],
  SURRENDER: ["SURRENDER_FORM", "BANK_PROOF"],
  RIDER: ["CLAIM_FORM", "MEDICAL_RECORDS", "BANK_PROOF"],
};

const CLAIM_TYPES: ClaimType[] = ["DEATH", "MATURITY", "SURRENDER", "RIDER"];

export function validateNewClaim(body: Partial<NewClaim>): string[] {
  const errors: string[] = [];
  if (!body.policyId) errors.push("policyId is required");
  if (!body.customerId) errors.push("customerId is required");
  if (!body.claimType || !CLAIM_TYPES.includes(body.claimType))
    errors.push(`claimType must be one of ${CLAIM_TYPES.join(", ")}`);
  if (typeof body.claimedAmount !== "number" || body.claimedAmount <= 0)
    errors.push("claimedAmount must be a positive number");
  return errors;
}

export function missingDocuments(claim: Claim): string[] {
  return REQUIRED_DOCUMENTS[claim.claimType].filter((d) => !claim.documents.includes(d));
}
