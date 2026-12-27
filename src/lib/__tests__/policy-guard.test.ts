import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateMessagePolicy,
  normalizeForPolicy,
} from "../policy-guard";

describe("policy guard — clean messages", () => {
  it("allows respectful English, Arabic, and Amharic conversation with benign counts", () => {
    const cleanSamples = [
      "Assalamu alaikum, I try to pray all five daily prayers on time and have two younger sisters.",
      "We hope to raise children with kindness, honesty, and strong ties to family.",
      "السلام عليكم، أصلي الصلوات الخمس وأسكن مع عائلتي وأحب القراءة.",
      "እኔ አንድ እህት አለኝ እና ከቤተሰቤ ጋር በሰላም እኖራለሁ።",
    ];

    for (const sample of cleanSamples) {
      const result = evaluateMessagePolicy(sample);
      assert.equal(result.decision, "allow", `Expected allow for: ${sample}`);
      assert.deepEqual(result.reason_codes, []);
      assert.equal(result.redacted_body, null);
      assert.equal(result.requires_scholar_review, false);
    }
  });
});

describe("policy guard — overt contact leaks", () => {
  it("redacts Ethiopian +251, 09, and 07 phone numbers", () => {
    const plus251 = evaluateMessagePolicy("Please reach my brother at +251 911 223 344.");
    assert.equal(plus251.decision, "redact");
    assert.ok(plus251.reason_codes.includes("PHONE_ETHIOPIA_PATTERN"));
    assert.equal(plus251.redacted_body?.includes("223 344"), false);
    assert.ok(plus251.redacted_body?.includes("[redacted]"));

    const local09 = evaluateMessagePolicy("Direct line 0912345678");
    assert.equal(local09.decision, "redact");
    assert.ok(local09.reason_codes.includes("PHONE_ETHIOPIA_PATTERN"));

    const local07 = evaluateMessagePolicy("Alt line 0712345678");
    assert.equal(local07.decision, "redact");
    assert.ok(local07.reason_codes.includes("PHONE_ETHIOPIA_PATTERN"));
  });

  it("redacts generic international phones, emails, URLs, shortlinks, and social handles", () => {
    const email = evaluateMessagePolicy("Write to seeker.demo@example.test later.");
    assert.equal(email.decision, "redact");
    assert.ok(email.reason_codes.includes("EMAIL_DETECTED"));
    assert.equal(email.redacted_body?.includes("example.test"), false);

    const shortLink = evaluateMessagePolicy("Here is my link t.me/demo_user_channel");
    assert.equal(shortLink.decision, "redact");
    assert.ok(shortLink.reason_codes.includes("SOCIAL_HANDLE_DETECTED"));

    const waLink = evaluateMessagePolicy("Open wa.me/251911223344");
    assert.equal(waLink.decision, "redact");
    assert.ok(waLink.reason_codes.includes("SOCIAL_HANDLE_DETECTED"));

    const url = evaluateMessagePolicy("See more at https://profile-demo.example.com/bio");
    assert.equal(url.decision, "redact");
    assert.ok(url.reason_codes.includes("URL_OR_DOMAIN_DETECTED"));

    const handle = evaluateMessagePolicy("Find me as @peaceful_reader");
    assert.equal(handle.decision, "redact");
    assert.ok(handle.reason_codes.includes("SOCIAL_HANDLE_DETECTED"));
    assert.equal(handle.redacted_body?.includes("@peaceful_reader"), false);
  });
});

describe("policy guard — obfuscation & evasion", () => {
  it("normalizes zero-width characters, homoglyphs, and fullwidth numerals", () => {
    const norm = normalizeForPolicy("t\u200B.\u200Cmе/dеmо \uFF10\uFF19");
    assert.equal(norm.hadZeroWidth, true);
    assert.equal(norm.hadHomoglyph, true);
    assert.equal(norm.normalized, "t.me/demo 09");
  });

  it("holds zero-width obfuscated Telegram links for scholar review", () => {
    const res = evaluateMessagePolicy("t\u200B.\u200Bme/hidden_user");
    assert.equal(res.decision, "hold_for_review");
    assert.ok(res.reason_codes.includes("ZERO_WIDTH_OBFUSCATION"));
    assert.ok(res.reason_codes.includes("SOCIAL_HANDLE_DETECTED"));
    assert.equal(res.requires_scholar_review, true);
  });

  it("holds Cyrillic homoglyph email and URL evasion", () => {
    // Cyrillic 'е', 'а', 'о'
    const res = evaluateMessagePolicy("s\u0435eker@\u0435x\u0430mpl\u0435.\u0441\u043Em");
    assert.equal(res.decision, "hold_for_review");
    assert.ok(res.reason_codes.includes("HOMOGLYPH_OBFUSCATION"));
    assert.ok(res.reason_codes.includes("EMAIL_DETECTED"));
    assert.equal(res.requires_scholar_review, true);
  });

  it("holds bracketed [at]/[dot] email evasion", () => {
    const res = evaluateMessagePolicy("reach me at family [at] demo [dot] org");
    assert.equal(res.decision, "hold_for_review");
    assert.ok(res.reason_codes.includes("EMAIL_DETECTED"));
    assert.equal(res.requires_scholar_review, true);
  });

  it("holds leetspeak and spaced phone evasions", () => {
    const leet = evaluateMessagePolicy("use +25l 911 22s 344");
    assert.equal(leet.decision, "hold_for_review");
    assert.ok(leet.reason_codes.includes("LEETSPEAK_OBFUSCATION"));
    assert.ok(leet.reason_codes.includes("PHONE_OBFUSCATED"));
    assert.equal(leet.requires_scholar_review, true);

    const spaced = evaluateMessagePolicy("0 9 1 1 2 2 3 3 4 4");
    assert.equal(spaced.decision, "hold_for_review");
    assert.ok(spaced.reason_codes.includes("PHONE_OBFUSCATED"));
    assert.equal(spaced.requires_scholar_review, true);
  });

  it("holds off-platform bait in English, Arabic, and Amharic", () => {
    assert.equal(
      evaluateMessagePolicy("Let us continue on WhatsApp instead").decision,
      "hold_for_review",
    );
    assert.equal(
      evaluateMessagePolicy("تواصل معي على واتساب").decision,
      "hold_for_review",
    );
    assert.equal(
      evaluateMessagePolicy("በቴሌግራም አውራኝ").decision,
      "hold_for_review",
    );
  });
});

describe("policy guard — multilingual number evasion", () => {
  it("holds English spelled-out phone numbers", () => {
    const res = evaluateMessagePolicy(
      "zero nine one one two two three three four four",
    );
    assert.equal(res.decision, "hold_for_review");
    assert.ok(res.reason_codes.includes("NUMBER_WORDS_ENGLISH"));
    assert.equal(res.requires_scholar_review, true);
  });

  it("holds Arabic-Indic digits and spelled-out Arabic number words", () => {
    const digits = evaluateMessagePolicy("رقمي ٠٩١١٢٢٣٣٤٤");
    assert.equal(digits.decision, "hold_for_review");
    assert.ok(digits.reason_codes.includes("PHONE_ETHIOPIA_PATTERN"));
    assert.ok(digits.reason_codes.includes("PHONE_OBFUSCATED"));

    const words = evaluateMessagePolicy("صفر تسعة واحد واحد اثنين اثنين ثلاثة");
    assert.equal(words.decision, "hold_for_review");
    assert.ok(words.reason_codes.includes("NUMBER_WORDS_ARABIC"));
    assert.equal(words.requires_scholar_review, true);
  });

  it("holds Amharic number-word evasion including መቶ", () => {
    const res = evaluateMessagePolicy("ዜሮ ዘጠኝ አንድ ሁለት ሶስት አራት መቶ");
    assert.equal(res.decision, "hold_for_review");
    assert.ok(res.reason_codes.includes("NUMBER_WORDS_AMHARIC"));
    assert.equal(res.requires_scholar_review, true);

    const withCue = evaluateMessagePolicy("ስልኬ ዜሮ ዘጠኝ አንድ");
    assert.equal(withCue.decision, "hold_for_review");
    assert.ok(withCue.reason_codes.includes("NUMBER_WORDS_AMHARIC"));
  });
});

describe("policy guard — fail-closed edge cases", () => {
  it("holds empty, invisible-only, non-string, oversized, and unpaired-surrogate input", () => {
    assert.deepEqual(evaluateMessagePolicy(""), {
      decision: "hold_for_review",
      reason_codes: ["EMPTY_INPUT"],
      redacted_body: null,
      requires_scholar_review: true,
    });

    assert.equal(evaluateMessagePolicy("\u200B\u200C   ").decision, "hold_for_review");
    assert.deepEqual(evaluateMessagePolicy(null), {
      decision: "hold_for_review",
      reason_codes: ["INVALID_INPUT"],
      redacted_body: null,
      requires_scholar_review: true,
    });
    assert.equal(evaluateMessagePolicy("\uD800").reason_codes[0], "INVALID_INPUT");
    assert.equal(
      evaluateMessagePolicy("a".repeat(4001)).reason_codes[0],
      "EXCESS_LENGTH",
    );
  });
});
