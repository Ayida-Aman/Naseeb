/**
 * Deterministic content-policy and redaction engine for Find Your Naseeb (Naseeb).
 *
 * Pure synchronous module — zero external network or LLM calls.
 * Fail-closed design: ambiguous, malformed, or evasive content defaults to
 * `hold_for_review` so a qualified reviewer evaluates it before delivery.
 */

export type PolicyDecisionType = "allow" | "redact" | "hold_for_review";

export type PolicyReasonCode =
  | "INVALID_INPUT"
  | "EMPTY_INPUT"
  | "EXCESS_LENGTH"
  | "POLICY_ENGINE_ERROR"
  | "PHONE_DIRECT"
  | "PHONE_ETHIOPIA_PATTERN"
  | "PHONE_OBFUSCATED"
  | "EMAIL_DETECTED"
  | "URL_OR_DOMAIN_DETECTED"
  | "SOCIAL_HANDLE_DETECTED"
  | "OFF_PLATFORM_BAIT"
  | "NUMBER_WORDS_ENGLISH"
  | "NUMBER_WORDS_ARABIC"
  | "NUMBER_WORDS_AMHARIC"
  | "ZERO_WIDTH_OBFUSCATION"
  | "HOMOGLYPH_OBFUSCATION"
  | "LEETSPEAK_OBFUSCATION";

export interface PolicyDecision {
  decision: PolicyDecisionType;
  reason_codes: PolicyReasonCode[];
  redacted_body: string | null;
  requires_scholar_review: boolean;
}

export interface PolicyGuardOptions {
  maxLength?: number;
}

const DEFAULT_MAX_LENGTH = 4000;
const REDACTED_TOKEN = "[redacted]";

// Zero-width, bidi control, soft hyphen, combining grapheme joiner, Arabic letter mark
const INVISIBLE_CHAR_RE =
  /[\u00AD\u034F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

// Arabic tashkeel (harakat) and tatweel elongation character
const ARABIC_DIACRITIC_RE = /[\u0640\u064B-\u065F\u0670]/g;

// Common Cyrillic & Greek homoglyphs mapped to Latin ASCII equivalents
const HOMOGLYPH_MAP: Readonly<Record<string, string>> = {
  // Cyrillic lowercase
  "\u0430": "a", // а
  "\u0432": "b", // в
  "\u0441": "c", // с
  "\u0435": "e", // е
  "\u0451": "e", // ё
  "\u043D": "h", // н
  "\u0456": "i", // і
  "\u0457": "i", // ї
  "\u0458": "j", // ј
  "\u043A": "k", // к
  "\u043C": "m", // м
  "\u043E": "o", // о
  "\u0440": "p", // р
  "\u0455": "s", // ѕ
  "\u0442": "t", // т
  "\u0443": "y", // у
  "\u0445": "x", // х
  // Cyrillic uppercase
  "\u0410": "A", // А
  "\u0412": "B", // В
  "\u0421": "C", // С
  "\u0415": "E", // Е
  "\u0401": "E", // Ё
  "\u041D": "H", // Н
  "\u0406": "I", // І
  "\u0407": "I", // Ї
  "\u0408": "J", // Ј
  "\u041A": "K", // К
  "\u041C": "M", // М
  "\u041E": "O", // О
  "\u0420": "P", // Р
  "\u0405": "S", // Ѕ
  "\u0422": "T", // Т
  "\u0423": "Y", // У
  "\u0425": "X", // Х
  // Greek lowercase
  "\u03B1": "a", // α
  "\u03B2": "b", // β
  "\u03B5": "e", // ε
  "\u03B9": "i", // ι
  "\u03BA": "k", // κ
  "\u03BD": "n", // ν
  "\u03BF": "o", // ο
  "\u03C1": "p", // ρ
  "\u03C4": "t", // τ
  "\u03C5": "u", // υ
  "\u03C7": "x", // χ
  "\u03C9": "o", // ω
  // Greek uppercase
  "\u0391": "A", // Α
  "\u0392": "B", // Β
  "\u0395": "E", // Ε
  "\u0397": "H", // Η
  "\u0399": "I", // Ι
  "\u039A": "K", // Κ
  "\u039C": "M", // Μ
  "\u039D": "N", // Ν
  "\u039F": "O", // Ο
  "\u03A1": "P", // Ρ
  "\u03A4": "T", // Τ
  "\u03A5": "Y", // Υ
  "\u03A7": "X", // Χ
  // Punctuation confusables
  "\u3002": ".", // 。
  "\uFF0E": ".", // ．
  "\u2024": ".", // ․
  "\uFE52": ".", // ﹒
  "\uFF20": "@", // ＠
  "\uFE6B": "@", // ﹫
};

// Leetspeak substitutions applied strictly inside digit-heavy phone candidates
const LEET_DIGIT_MAP: Readonly<Record<string, string>> = {
  o: "0",
  q: "0",
  l: "1",
  i: "1",
  "|": "1",
  "!": "1",
  z: "2",
  e: "3",
  a: "4",
  s: "5",
  g: "6",
  t: "7",
  b: "8",
};

const ENGLISH_NUMBER_WORDS = new Set([
  "zero",
  "oh",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
  "hundred",
  "double",
  "triple",
]);

// Normalized without tashkeel/tatweel; includes common dialect spellings
const ARABIC_NUMBER_WORDS = new Set([
  "صفر",
  "واحد",
  "واحده",
  "واحدة",
  "اثنين",
  "اثنان",
  "اتنين",
  "ثلاثة",
  "ثلاثه",
  "تلاتة",
  "تلاته",
  "اربعة",
  "اربعه",
  "أربعة",
  "أربعه",
  "خمسة",
  "خمسه",
  "ستة",
  "سته",
  "سبعة",
  "سبعه",
  "ثمانية",
  "ثمانيه",
  "تمانية",
  "تمانيه",
  "تسعة",
  "تسعه",
  "عشرة",
  "عشره",
  "مائة",
  "مئة",
  "مية",
  "ميه",
]);

const AMHARIC_NUMBER_WORDS = new Set([
  "ዜሮ",
  "አንድ",
  "ሁለት",
  "ሶስት",
  "ሦስት",
  "አራት",
  "አምስት",
  "ስድስት",
  "ሰባት",
  "ስምንት",
  "ዘጠኝ",
  "አስር",
  "ዐሥር",
  "መቶ",
]);

// Core regexes for literal contact detection on normalized text
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const SOCIAL_SHORTLINK_RE =
  /\b(?:t\.me|telegram\.me|wa\.me|chat\.whatsapp\.com|ig\.me|m\.me|fb\.me|linktr\.ee)\/[a-z0-9_.-]+/gi;
const URL_RE =
  /\b(?:https?:\/\/|www\.)[^\s<>()]+|\b[a-z0-9-]+\.(?:com|net|org|io|me|app|info|co|et|uk|us|xyz|ly|gg|link|chat|site|online|one)\b(?:\/[^\s<>()]*)?/gi;
const SOCIAL_HANDLE_RE = /(?:^|[\s(,;:])(@[a-z][a-z0-9._]{2,30})\b/gi;

// Direct phone patterns (standard international, Ethiopia +251 / 09 / 07, generic 8+ digit runs)
const ETHIOPIA_PHONE_RE =
  /(?:(?:\+|00)251[\s.\-()]*[79](?:[\s.\-()]*\d){8}|\b0[79](?:[\s.\-()]*\d){8}\b)/g;
const GENERIC_PHONE_RE = /(?:\+\d[\d\s.\-()]{6,18}\d|\b\d(?:[\s.\-()]*\d){7,14}\b)/g;

const OFF_PLATFORM_BAIT_RE =
  /(?:\b(?:whatsapp|whats\s*app|watsap|telegram|tg\b|signal\s*app|snapchat|snap\s*me|instagram|insta\b|facebook|messenger|tiktok|viber|imo\b|dm\s+me|text\s+me|call\s+me|ring\s+me|reach\s+me\s+at|contact\s+me\s+on|add\s+me\s+on|hit\s+me\s+up|off\s*platform|outside\s+(?:the\s+)?app|my\s+number\s+is|my\s+phone|phone\s+number)\b|واتس\s*اب|واتساب|تليجرام|تيليجرام|تلجرام|انستجرام|انستغرام|رقمي|رقم\s*التليفون|رقم\s*الهاتف|اتصل\s*بي|تواصل\s*معي|ቴሌግራም|ዋትስአፕ|ኢንስታግራም|ፌስቡክ|ስልክ\s*ቁጥሬ|ስልኬ|ደውልልኝ|ደውሉልኝ|ቁጥሬ)/i;

const CONTACT_CUE_RE =
  /(?:\b(?:call|text|ring|phone|number|digits|reach|contact|dm|msg|message|whatsapp|telegram)\b|رقم|اتصل|تواصل|ስልክ|ስልኬ|ስልክህ|ስልክሽ|ደውል|ቁጥር|ቁጥሬ)/i;

interface NormalizedText {
  normalized: string;
  deobfuscated: string;
  hadZeroWidth: boolean;
  hadHomoglyph: boolean;
  hadNonAsciiNumerals: boolean;
  hadPunctuationDeobfuscation: boolean;
}

function foldUnicodeDigits(input: string): { value: string; changed: boolean } {
  let changed = false;
  let out = "";

  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x0660 && code <= 0x0669) {
      out += String(code - 0x0660);
      changed = true;
    } else if (code >= 0x06f0 && code <= 0x06f9) {
      out += String(code - 0x06f0);
      changed = true;
    } else if (code >= 0x1369 && code <= 0x1371) {
      out += String(code - 0x1368);
      changed = true;
    } else {
      out += ch;
    }
  }

  return { value: out, changed };
}

function foldHomoglyphs(input: string): { value: string; changed: boolean } {
  let changed = false;
  let out = "";

  for (const ch of input) {
    const mapped = HOMOGLYPH_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
      changed = true;
    } else {
      out += ch;
    }
  }

  return { value: out, changed };
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function normalizeForPolicy(raw: string): NormalizedText {
  const nfkc = raw.normalize("NFKC");
  const withoutInvisible = nfkc.replace(INVISIBLE_CHAR_RE, "");
  const hadZeroWidth = withoutInvisible.length !== nfkc.length;

  const withoutDiacritics = withoutInvisible.replace(ARABIC_DIACRITIC_RE, "");
  const digitFolded = foldUnicodeDigits(withoutDiacritics);
  const homoglyphFolded = foldHomoglyphs(digitFolded.value);

  // Detect NFKC changes from fullwidth ASCII or math alphanumerics
  const nfkcChangedAscii = raw !== nfkc && /[a-z0-9@.]/i.test(nfkc);

  const normalized = homoglyphFolded.value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  const deobfuscated = normalized
    .replace(/\s*(?:\[|\(|\{)\s*at\s*(?:\]|\)|\})\s*/gi, "@")
    .replace(/\s*(?:\[|\(|\{)\s*dot\s*(?:\]|\)|\})\s*/gi, ".")
    .replace(/\s+\bat\b\s+([a-z0-9-]+)\s+\bdot\b\s+([a-z]{2,})\b/gi, "@$1.$2");

  const hadPunctuationDeobfuscation = deobfuscated !== normalized;

  return {
    normalized,
    deobfuscated,
    hadZeroWidth,
    hadHomoglyph: homoglyphFolded.changed || nfkcChangedAscii,
    hadNonAsciiNumerals: digitFolded.changed,
    hadPunctuationDeobfuscation,
  };
}

function isLeetPhoneToken(token: string): boolean {
  // Exclude ordinary multi-letter alpha words like "at", "to", "is", "as".
  // Allow tokens containing digits, pure phone punctuation, or single-char leet stand-ins.
  if (!/^[+()\-./0-9oilqzeasbgt|!]+$/i.test(token)) {
    return false;
  }
  return /\d/.test(token) || /^[+()\-./]+$/.test(token) || token.length === 1;
}

function decodeLeetToken(token: string): string {
  let out = "";
  for (const ch of token) {
    const mapped = LEET_DIGIT_MAP[ch];
    out += mapped !== undefined ? mapped : ch;
  }
  return out;
}

/**
 * Scans whitespace-separated token windows where tokens contain real digits plus
 * optional leetspeak substitutions (e.g., `+25l 911 223 344` or `09o1 234 567`).
 * Leaves ordinary prose untouched to avoid false positives.
 */
function detectLeetPhoneCandidates(text: string): {
  found: boolean;
  foundEthiopia: boolean;
  matchedSpans: string[];
} {
  const tokens = text.split(/\s+/).filter(Boolean);
  let i = 0;
  let found = false;
  let foundEthiopia = false;
  const matchedSpans: string[] = [];

  while (i < tokens.length) {
    if (!isLeetPhoneToken(tokens[i])) {
      i += 1;
      continue;
    }

    let j = i;
    while (j < tokens.length && isLeetPhoneToken(tokens[j])) {
      j += 1;
    }

    const rawWindow = tokens.slice(i, j).join(" ");
    const hasAlphaLeet = /[oilqzeasbgt|!]/i.test(rawWindow);
    const rawDigitCount = (rawWindow.match(/\d/g) || []).length;

    if (hasAlphaLeet && rawDigitCount >= 3) {
      const decoded = decodeLeetToken(rawWindow);
      const compact = decoded.replace(/[^+\d]/g, "");
      const digitsOnly = compact.replace(/\D/g, "");

      if (digitsOnly.length >= 8 && digitsOnly.length <= 15) {
        found = true;
        matchedSpans.push(rawWindow);
        if (
          /^(?:\+|00)?251[79]\d{8}$/.test(compact) ||
          /^0[79]\d{8}$/.test(digitsOnly)
        ) {
          foundEthiopia = true;
        }
      }
    }

    i = j;
  }

  return { found, foundEthiopia, matchedSpans };
}

function countLongestNumberWordRun(
  text: string,
  lexicon: ReadonlySet<string>,
): { longestRun: number; totalCount: number } {
  const tokens = text.split(/[\s,.;:!?\-_/()]+/).filter(Boolean);
  let longestRun = 0;
  let currentRun = 0;
  let totalCount = 0;

  for (const token of tokens) {
    if (lexicon.has(token)) {
      currentRun += 1;
      totalCount += 1;
      if (currentRun > longestRun) {
        longestRun = currentRun;
      }
    } else if (/^\d+$/.test(token) && currentRun > 0) {
      // Mixing digits and number words keeps the evasion run alive.
      currentRun += 1;
      if (currentRun > longestRun) {
        longestRun = currentRun;
      }
    } else {
      currentRun = 0;
    }
  }

  return { longestRun, totalCount };
}

function redactLiteralSpans(input: string): string {
  let out = input;
  out = out.replace(EMAIL_RE, REDACTED_TOKEN);
  out = out.replace(SOCIAL_SHORTLINK_RE, REDACTED_TOKEN);
  out = out.replace(URL_RE, REDACTED_TOKEN);
  out = out.replace(ETHIOPIA_PHONE_RE, REDACTED_TOKEN);
  out = out.replace(GENERIC_PHONE_RE, REDACTED_TOKEN);
  out = out.replace(SOCIAL_HANDLE_RE, (full, handle: string) =>
    full.replace(handle, REDACTED_TOKEN),
  );
  return out;
}

function addReason(set: Set<PolicyReasonCode>, code: PolicyReasonCode): void {
  set.add(code);
}

export function evaluateMessagePolicy(
  rawBody: unknown,
  options: PolicyGuardOptions = {},
): PolicyDecision {
  try {
    if (typeof rawBody !== "string" || hasUnpairedSurrogate(rawBody)) {
      return {
        decision: "hold_for_review",
        reason_codes: ["INVALID_INPUT"],
        redacted_body: null,
        requires_scholar_review: true,
      };
    }

    const maxLength = options.maxLength ?? DEFAULT_MAX_LENGTH;
    if (rawBody.length > maxLength) {
      return {
        decision: "hold_for_review",
        reason_codes: ["EXCESS_LENGTH"],
        redacted_body: null,
        requires_scholar_review: true,
      };
    }

    const norm = normalizeForPolicy(rawBody);
    if (norm.normalized.length === 0) {
      return {
        decision: "hold_for_review",
        reason_codes: ["EMPTY_INPUT"],
        redacted_body: null,
        requires_scholar_review: true,
      };
    }

    const reasons = new Set<PolicyReasonCode>();
    let hasDirectContact = false;
    let hasEvasionOrAmbiguous = false;

    const candidateText = norm.deobfuscated;

    // 1. Direct email, shortlinks, URLs/domains, social handles
    if (EMAIL_RE.test(candidateText)) {
      EMAIL_RE.lastIndex = 0;
      addReason(reasons, "EMAIL_DETECTED");
      hasDirectContact = true;
    }

    if (SOCIAL_SHORTLINK_RE.test(candidateText)) {
      SOCIAL_SHORTLINK_RE.lastIndex = 0;
      addReason(reasons, "SOCIAL_HANDLE_DETECTED");
      hasDirectContact = true;
    }

    if (URL_RE.test(candidateText)) {
      URL_RE.lastIndex = 0;
      addReason(reasons, "URL_OR_DOMAIN_DETECTED");
      hasDirectContact = true;
    }

    if (SOCIAL_HANDLE_RE.test(candidateText)) {
      SOCIAL_HANDLE_RE.lastIndex = 0;
      addReason(reasons, "SOCIAL_HANDLE_DETECTED");
      hasDirectContact = true;
    }

    // 2. Direct & Ethiopia phone patterns
    const hasEthiopiaPhone = ETHIOPIA_PHONE_RE.test(candidateText);
    ETHIOPIA_PHONE_RE.lastIndex = 0;
    if (hasEthiopiaPhone) {
      addReason(reasons, "PHONE_ETHIOPIA_PATTERN");
      hasDirectContact = true;
    }

    const hasGenericPhone = GENERIC_PHONE_RE.test(candidateText);
    GENERIC_PHONE_RE.lastIndex = 0;
    if (hasGenericPhone) {
      if (!hasEthiopiaPhone) {
        addReason(reasons, "PHONE_DIRECT");
      }
      hasDirectContact = true;
      // Spaced/grouped single-digit phone obfuscation (e.g. "0 9 1 1 2 2 3 3 4 4")
      if (/\d\s+\d\s+\d\s+\d\s+\d/.test(candidateText)) {
        addReason(reasons, "PHONE_OBFUSCATED");
        hasEvasionOrAmbiguous = true;
      }
    }

    // 3. Targeted leetspeak phone detection
    const leetCheck = detectLeetPhoneCandidates(candidateText);
    if (leetCheck.found) {
      addReason(reasons, "LEETSPEAK_OBFUSCATION");
      addReason(reasons, "PHONE_OBFUSCATED");
      if (leetCheck.foundEthiopia) {
        addReason(reasons, "PHONE_ETHIOPIA_PATTERN");
      }
      hasEvasionOrAmbiguous = true;
    }

    // 4. Off-platform bait keywords (EN / AR / AM)
    const hasContactCue = CONTACT_CUE_RE.test(candidateText);
    if (OFF_PLATFORM_BAIT_RE.test(candidateText)) {
      addReason(reasons, "OFF_PLATFORM_BAIT");
      hasEvasionOrAmbiguous = true;
    }

    // 5. Multilingual spelled-out number-word detection (EN / AR / AM)
    // Require >= 5 consecutive words OR >= 3 words paired with a contact cue
    // so benign sentences ("five daily prayers", "two sisters") pass cleanly.
    const enNums = countLongestNumberWordRun(candidateText, ENGLISH_NUMBER_WORDS);
    if (enNums.longestRun >= 5 || (hasContactCue && enNums.totalCount >= 3)) {
      addReason(reasons, "NUMBER_WORDS_ENGLISH");
      hasEvasionOrAmbiguous = true;
    }

    const arNums = countLongestNumberWordRun(candidateText, ARABIC_NUMBER_WORDS);
    if (arNums.longestRun >= 5 || (hasContactCue && arNums.totalCount >= 3)) {
      addReason(reasons, "NUMBER_WORDS_ARABIC");
      hasEvasionOrAmbiguous = true;
    }

    const amNums = countLongestNumberWordRun(candidateText, AMHARIC_NUMBER_WORDS);
    if (amNums.longestRun >= 5 || (hasContactCue && amNums.totalCount >= 3)) {
      addReason(reasons, "NUMBER_WORDS_AMHARIC");
      hasEvasionOrAmbiguous = true;
    }

    // 6. Obfuscation flags (zero-width, homoglyph, non-ASCII numerals, [at]/[dot])
    if (norm.hadZeroWidth) {
      addReason(reasons, "ZERO_WIDTH_OBFUSCATION");
      hasEvasionOrAmbiguous = true;
    }

    if (norm.hadHomoglyph && (hasDirectContact || hasEvasionOrAmbiguous)) {
      addReason(reasons, "HOMOGLYPH_OBFUSCATION");
      hasEvasionOrAmbiguous = true;
    } else if (norm.hadHomoglyph) {
      // Unexplained homoglyphs alone are ambiguous -> fail-closed hold.
      addReason(reasons, "HOMOGLYPH_OBFUSCATION");
      hasEvasionOrAmbiguous = true;
    }

    if (norm.hadPunctuationDeobfuscation) {
      hasEvasionOrAmbiguous = true;
    }

    if (norm.hadNonAsciiNumerals && (hasDirectContact || hasContactCue)) {
      addReason(reasons, "PHONE_OBFUSCATED");
      hasEvasionOrAmbiguous = true;
    }

    // Clean message — no policy violations
    if (reasons.size === 0) {
      return {
        decision: "allow",
        reason_codes: [],
        redacted_body: null,
        requires_scholar_review: false,
      };
    }

    let redacted = redactLiteralSpans(norm.deobfuscated);
    if (leetCheck.found) {
      for (const span of leetCheck.matchedSpans) {
        redacted = redacted.replace(span, REDACTED_TOKEN);
      }
    }

    // Evasion, obfuscation, off-platform bait, or number-word leaks always hold for review.
    if (hasEvasionOrAmbiguous) {
      return {
        decision: "hold_for_review",
        reason_codes: Array.from(reasons),
        redacted_body: redacted,
        requires_scholar_review: true,
      };
    }

    // Clean literal contact info without evasion -> redact.
    return {
      decision: "redact",
      reason_codes: Array.from(reasons),
      redacted_body: redacted,
      requires_scholar_review: false,
    };
  } catch {
    // Fail closed on any unexpected runtime error
    return {
      decision: "hold_for_review",
      reason_codes: ["POLICY_ENGINE_ERROR"],
      redacted_body: null,
      requires_scholar_review: true,
    };
  }
}
