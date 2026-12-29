export const EXTERNAL_PREPARATION_COURSES = [
  {
    id: "zad-academy",
    name: "Zad Academy",
    url: "https://zad-academy.com",
    summary:
      "Structured Islamic studies program covering foundational knowledge. Mentioned as a helpful external option — Find Your Naseeb has no official partnership or endorsement with Zad Academy.",
  },
] as const;

export const ALLOWED_CERT_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const MAX_CERT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export type CertificateMimeType =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export type PreparationSubmissionStatus =
  | "pending_review"
  | "approved"
  | "rejected"
  | "superseded";

export type KnowledgeCheckStatus =
  | "requested"
  | "scheduled"
  | "reschedule_requested"
  | "passed"
  | "failed"
  | "cancelled";

export type KnowledgeCheckModality = "in_person" | "online" | "phone";

export interface ScholarDirectoryEntry {
  id: string;
  role: "ustadh" | "ustadhah";
  displayAlias: string;
  neighborhood: string | null;
  serviceAreas: string[];
  city: string;
  acceptingKnowledgeChecks: boolean;
}

export function getExpectedScholarRole(
  gender: "male" | "female" | null | undefined,
): "ustadh" | "ustadhah" | null {
  if (gender === "male") return "ustadh";
  if (gender === "female") return "ustadhah";
  return null;
}

export function validateCertificateFile(file: {
  type: string;
  size: number;
}): { ok: true; mimeType: CertificateMimeType; ext: string } | { ok: false; message: string } {
  if (!ALLOWED_CERT_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      message: "Certificate must be a PDF, JPEG, PNG, or WebP file.",
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, message: "Certificate file cannot be empty." };
  }
  if (file.size > MAX_CERT_FILE_BYTES) {
    return {
      ok: false,
      message: "Certificate file must be 10 MB or smaller.",
    };
  }
  const extMap: Record<CertificateMimeType, string> = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const mimeType = file.type as CertificateMimeType;
  return { ok: true, mimeType, ext: extMap[mimeType] };
}

/**
 * Validates a manual certificate review decision.
 * Rejections ALWAYS require a clear recorded reason.
 */
export function validateCertificateReview(input: {
  currentStatus: PreparationSubmissionStatus;
  decision: "approve" | "reject";
  reason?: string | null;
}): { ok: true; nextStatus: "approved" | "rejected"; reason: string | null } | { ok: false; status: number; message: string } {
  if (input.currentStatus !== "pending_review") {
    return {
      ok: false,
      status: 409,
      message: `Only pending_review certificates can be reviewed (current: ${input.currentStatus}).`,
    };
  }
  const trimmedReason = input.reason?.trim() || null;
  if (input.decision === "reject" && (!trimmedReason || trimmedReason.length < 3)) {
    return {
      ok: false,
      status: 400,
      message: "A clear rejection reason (at least 3 characters) is required.",
    };
  }
  return {
    ok: true,
    nextStatus: input.decision === "approve" ? "approved" : "rejected",
    reason: trimmedReason,
  };
}

/**
 * Deterministic same-gender scholar discovery sorted strictly by proximity tier:
 *   1. Exact registered neighborhood match
 *   2. Registered service area match
 *   3. Other available same-gender scholars
 * ZERO compatibility scores or percentages.
 */
export function findAvailableSameGenderScholars(
  scholars: readonly ScholarDirectoryEntry[],
  seekerGender: "male" | "female" | null | undefined,
  seekerNeighborhood: string | null | undefined,
): Array<ScholarDirectoryEntry & { proximityLabel: string }> {
  const expectedRole = getExpectedScholarRole(seekerGender);
  if (!expectedRole) return [];

  const target = (seekerNeighborhood ?? "").trim().toLowerCase();

  return scholars
    .filter((s) => s.role === expectedRole && s.acceptingKnowledgeChecks)
    .map((s) => {
      const nMatch =
        target.length > 0 && (s.neighborhood ?? "").trim().toLowerCase() === target;
      const areaMatch =
        target.length > 0 &&
        s.serviceAreas.some((a) => a.trim().toLowerCase() === target);
      const tier = nMatch ? 0 : areaMatch ? 1 : 2;
      const proximityLabel = nMatch
        ? `Same neighborhood (${s.neighborhood})`
        : areaMatch
          ? `Serves ${seekerNeighborhood}`
          : s.neighborhood
            ? `Based in ${s.neighborhood}`
            : `Available in ${s.city}`;
      return { scholar: s, tier, proximityLabel };
    })
    .sort((a, b) => a.tier - b.tier || a.scholar.displayAlias.localeCompare(b.scholar.displayAlias))
    .map(({ scholar, proximityLabel }) => ({ ...scholar, proximityLabel }));
}

export function formatEatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not scheduled yet";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  try {
    return (
      new Intl.DateTimeFormat("en-ET", {
        timeZone: "Africa/Addis_Ababa",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date) + " EAT"
    );
  } catch {
    return `${iso} (EAT)`;
  }
}

export function validateKnowledgeCheckSchedule(input: {
  modality: KnowledgeCheckModality;
  scheduledAt: string;
  venueName?: string | null;
  venueAddress?: string | null;
}): { ok: true } | { ok: false; message: string } {
  const ts = new Date(input.scheduledAt).getTime();
  if (!input.scheduledAt || Number.isNaN(ts) || ts <= Date.now()) {
    return { ok: false, message: "Scheduled appointment must be a future date and time (EAT)." };
  }
  if (input.modality === "in_person") {
    if (!input.venueName || input.venueName.trim().length < 2) {
      return {
        ok: false,
        message: "Approved public venue name is required for in-person assessments.",
      };
    }
    if (!input.venueAddress || input.venueAddress.trim().length < 4) {
      return {
        ok: false,
        message: "Approved meeting venue address is required for in-person assessments.",
      };
    }
  }
  return { ok: true };
}
