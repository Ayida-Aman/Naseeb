# Chunk 3 Notes — Policy & Redaction Guard

## Module Overview
`src/lib/policy-guard.ts` implements a pure, deterministic, synchronous content-policy and redaction engine for **Find Your Naseeb** (`Naseeb`) with zero external network or LLM dependencies.

## Normalization Pipeline (`normalizeForPolicy`)
1. **Input validation (fail-closed):** Rejects non-strings, unpaired UTF-16 surrogates (`INVALID_INPUT`), strings exceeding `maxLength` (`4000`, `EXCESS_LENGTH`), and whitespace/invisible-only strings (`EMPTY_INPUT`) with `hold_for_review`.
2. **Unicode NFKC folding:** Normalizes fullwidth ASCII digits/letters (`０９`, `＠`) and math alphanumerics.
3. **Invisible/control removal:** Strips zero-width, bidi control, soft hyphen, combining grapheme joiner, and Arabic letter mark characters (`ZERO_WIDTH_OBFUSCATION`).
4. **Arabic diacritics/tatweel removal:** Removes harakat/tashkeel and `ـ` elongation so words like `صـفر` and `وَاحِد` normalize cleanly.
5. **Multilingual digit folding:** Converts Arabic-Indic (`٠-٩`), Extended Arabic-Indic/Persian (`۰-۹`), and Ethiopic (`፩-፱`) digits to ASCII `0-9`.
6. **Homoglyph & punctuation folding:** Maps common Cyrillic/Greek confusables and fullwidth/CJK punctuation (`。`, `．`, `＠`) to ASCII (`HOMOGLYPH_OBFUSCATION`), and deobfuscates bracketed `[at]`/`(at)` and `[dot]`/`(dot)` patterns.
7. **Targeted leetspeak phone detection:** Scans only whitespace-separated token windows containing at least 3 real digits and leetspeak characters (`o/q/l/i/|/!/z/e/a/s/g/t/b`), avoiding false positives on ordinary prose (`LEETSPEAK_OBFUSCATION`).

## Decision Semantics
- **`allow`**: Zero rule matches (`reason_codes: []`, `redacted_body: null`, `requires_scholar_review: false`). Benign everyday counts (e.g., *"five daily prayers"*, *"two sisters"*, *"አንድ እህት"*) pass cleanly.
- **`redact`**: Plain literal contact span(s) only (direct phone, `+251`/`09`/`07`, email, URL/domain, `@handle`, `t.me/`, `wa.me/`) with zero evasion, obfuscation, bait, or number-word tricks. Replaces matched spans with `[redacted]`.
- **`hold_for_review`**: Fail-closed default for malformed/empty/oversized input, unexpected runtime errors, zero-width or homoglyph obfuscation, bracketed `[at]`/`[dot]` tricks, spaced/leetspeak phones, non-ASCII numeral contact leaks, off-platform bait (EN/AR/AM), and multilingual number-word evasion (EN/AR/AM: `>= 5` consecutive words or `>= 3` paired with a contact cue). Always sets `requires_scholar_review: true`.

## Test Coverage (`src/lib/__tests__/policy-guard.test.ts`)
Covers clean EN/AR/AM messages with benign counts, Ethiopian (`+251`/`09`/`07`) and generic phones, emails, URLs, shortlinks (`t.me/`, `wa.me/`), `@handles`, zero-width stripping, Cyrillic homoglyphs, `[at]`/`[dot]` evasion, leetspeak/spaced phones, EN/AR/AM off-platform bait, English/Arabic/Amharic number-word evasion (including `ዜሮ`..`ዘጠኝ` and `መቶ`), Arabic-Indic digits, and fail-closed edge cases.

## Remaining Uncertainties
- Deterministic regex/lexicon rules are intentionally conservative and cannot catch semantic paraphrasing or image-based contact sharing; later chunks should pair this guard with server-side rate limits, audit logging, and scholar review.
- Regional Arabic/Amharic transliteration spellings (e.g., Latinized Ethiopic words like `sost`, `sabat`, `siltke`) are not covered yet and can be expanded from anonymized moderation review feedback.
- `redact` currently sets `requires_scholar_review: false` for plain literal contact spans without evasion; confirm with the scholar governance board whether all redacted attempts should also queue for review.
