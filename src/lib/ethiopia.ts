export const ADDIS_ABABA_NEIGHBORHOODS = [
  "Megenagna",
  "Bole",
  "Kazanchis",
  "Piassa",
  "CMC",
  "Sarbet",
  "Gerji",
  "Ayat",
  "Lideta",
  "Mexico",
  "Goro",
  "Lebu",
  "Jemo",
  "Arat Kilo",
  "Other Addis Ababa",
] as const;

export const SUPPORTED_LANGUAGES = [
  "Amharic",
  "English",
  "Afaan Oromoo",
  "Arabic",
  "Tigrinya",
  "Somali",
] as const;

export const EDUCATION_LEVELS = [
  "High School / Secondary",
  "Diploma / TVET",
  "Bachelor's Degree",
  "Master's Degree",
  "Doctorate (PhD)",
  "Islamic / Traditional Studies",
] as const;

export const MARITAL_STATUS_OPTIONS = [
  { value: "never_married", label: "Never married" },
  { value: "divorced", label: "Divorced" },
  { value: "widowed", label: "Widowed" },
] as const;

export const CHILDREN_PREFERENCE_OPTIONS = [
  { value: "open", label: "Open to discussion" },
  { value: "yes", label: "Would like children" },
  { value: "no", label: "Prefer not to have children" },
  { value: "discuss", label: "Discuss with scholar & family" },
] as const;

/**
 * Normalizes an Ethiopian mobile phone number to `+251XXXXXXXXX`.
 * Accepts `+2519...`, `+2517...`, `2519...`, `09...`, or `07...`.
 * Returns `null` when invalid.
 */
export function normalizeEthiopianPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s().-]+/g, "");
  if (/^\+251[79]\d{8}$/.test(cleaned)) return cleaned;
  if (/^251[79]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^0[79]\d{8}$/.test(cleaned)) return `+251${cleaned.slice(1)}`;
  return null;
}

/** Validates an ISO date string (`YYYY-MM-DD`) represents an adult (18+). */
export function isAdultDateOfBirth(dob: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const [y, m, d] = dob.split("-").map(Number);
  if (!y || !m || !d) return false;
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    return false;
  }
  const cutoffYear = now.getUTCFullYear() - 18;
  const cutoff = Date.UTC(cutoffYear, now.getUTCMonth(), now.getUTCDate());
  return parsed.getTime() <= cutoff && y >= 1920;
}

export function getRoleHomePath(role: string): string {
  switch (role) {
    case "wali":
      return "/wali";
    case "ustadh":
    case "ustadhah":
      return "/scholar";
    case "admin":
    case "board":
      return "/admin";
    case "seeker":
    default:
      return "/seeker";
  }
}

export function getRoleDisplayLabel(role: string, gender?: string | null): string {
  switch (role) {
    case "seeker":
      if (gender === "male") return "Male Seeker";
      if (gender === "female") return "Female Seeker";
      return "Seeker";
    case "wali":
      return "Wali";
    case "ustadh":
      return "Ustadh";
    case "ustadhah":
      return "Ustadhah";
    case "board":
      return "Board Oversight";
    case "admin":
      return "Administrator";
    default:
      return "Member";
  }
}
