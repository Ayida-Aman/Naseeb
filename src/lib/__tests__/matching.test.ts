import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateCandidateMatch,
  selectNearestAvailableScholar,
  validateInterviewScheduleInput,
  type MatchableProfile,
} from "../matching";

function makeSeeker(overrides: Partial<MatchableProfile> = {}): MatchableProfile {
  return {
    id: "seeker-male",
    role: "seeker",
    displayAlias: "Abdellah M.",
    gender: "male",
    dateOfBirth: "1996-05-10",
    city: "Addis Ababa",
    neighborhood: "Megenagna",
    relocationOpen: false,
    education: "BSc Computer Science",
    occupation: "Software Engineer",
    languages: ["Amharic", "English"],
    maritalStatus: "never_married",
    hasChildren: false,
    childrenCount: 0,
    preferredAgeMin: 22,
    preferredAgeMax: 30,
    preferredEducation: null,
    preferredLocations: ["Addis Ababa"],
    religiousOutlook: "Practicing Sunni",
    livingPlan: "Independent apartment in Addis Ababa",
    maritalStatusPreferences: ["never_married"],
    childrenPreference: "yes",
    dealBreakers: [],
    verificationStatus: "verified",
    hasVerifiedWali: true,
    preparationVerifiedAt: "2026-12-20T09:00:00.000Z",
    readyForMatchAt: "2026-12-25T09:00:00.000Z",
    pausedAt: null,
    hasActiveProposal: false,
    ...overrides,
  };
}

const FIXED_NOW = new Date("2027-01-02T09:00:00.000Z");

describe("Chunk 5 explainable matching engine (zero percentages)", () => {
  it("produces human-readable signals for mutually aligned verified seekers", () => {
    const male = makeSeeker();
    const female = makeSeeker({
      id: "seeker-female",
      displayAlias: "Ametullah H.",
      gender: "female",
      dateOfBirth: "1999-03-14",
      neighborhood: "Bole",
      preferredAgeMin: 26,
      preferredAgeMax: 34,
      languages: ["Amharic", "English", "Arabic"],
    });

    const result = evaluateCandidateMatch(male, female, { now: FIXED_NOW });
    assert.equal(result.eligible, true);
    assert.equal(result.blockedReasons.length, 0);
    assert.ok(result.strongSignals.some((s) => s.includes("Addis Ababa")));
    assert.ok(result.strongSignals.some((s) => s.includes("Amharic")));
    assert.ok(result.strongSignals.some((s) => s.includes("dealbreaker")));
    assert.equal("score" in (result as object), false);
    assert.equal("percentage" in (result as object), false);
  });

  it("blocks unverified, unready, missing-wali, active-proposal, and paused seekers", () => {
    const male = makeSeeker();
    const female = makeSeeker({
      id: "seeker-female",
      displayAlias: "Ametullah H.",
      gender: "female",
      dateOfBirth: "1999-03-14",
      preferredAgeMin: 25,
      preferredAgeMax: 35,
      verificationStatus: "unverified",
      hasVerifiedWali: false,
      preparationVerifiedAt: null,
      readyForMatchAt: null,
      hasActiveProposal: true,
      pausedAt: "2027-01-01T00:00:00.000Z",
    });

    const result = evaluateCandidateMatch(male, female, { now: FIXED_NOW });
    assert.equal(result.eligible, false);
    assert.ok(result.blockedReasons.some((r) => r.includes("verification")));
    assert.ok(result.blockedReasons.some((r) => r.includes("Stage 02")));
    assert.ok(result.blockedReasons.some((r) => r.includes("interview readiness")));
    assert.ok(result.blockedReasons.some((r) => r.includes("wali")));
    assert.ok(result.blockedReasons.some((r) => r.includes("paused")));
    assert.ok(result.blockedReasons.some((r) => r.includes("active or pending proposal")));
  });

  it("blocks same-gender pairs, do_not_match restrictions, and explicit dealbreakers", () => {
    const male = makeSeeker({ dealBreakers: ["no children"] });
    const otherMale = makeSeeker({ id: "m2", displayAlias: "Yusuf" });
    assert.equal(evaluateCandidateMatch(male, otherMale, { now: FIXED_NOW }).eligible, false);

    const female = makeSeeker({
      id: "f1",
      displayAlias: "Ametullah H.",
      gender: "female",
      dateOfBirth: "1999-01-01",
      preferredAgeMin: 25,
      preferredAgeMax: 35,
      hasChildren: true,
      childrenCount: 1,
    });
    const blockedDb = evaluateCandidateMatch(male, female, { now: FIXED_NOW });
    assert.equal(blockedDb.eligible, false);
    assert.ok(blockedDb.blockedReasons.some((r) => r.includes("no children")));

    const blockedDnm = evaluateCandidateMatch(
      makeSeeker(),
      makeSeeker({
        id: "f2",
        displayAlias: "Ametullah H.",
        gender: "female",
        dateOfBirth: "1999-01-01",
        preferredAgeMin: 25,
        preferredAgeMax: 35,
      }),
      { blockedByDoNotMatch: true, now: FIXED_NOW },
    );
    assert.equal(blockedDnm.eligible, false);
    assert.ok(blockedDnm.blockedReasons.some((r) => r.includes("do_not_match")));
  });

  it("distinguishes missing profile info and free-text dealbreakers from negative matches", () => {
    const male = makeSeeker({
      dateOfBirth: null,
      livingPlan: null,
      dealBreakers: ["Prefers living close to parents"],
    });
    const female = makeSeeker({
      id: "f3",
      displayAlias: "Ametullah H.",
      gender: "female",
      dateOfBirth: "1999-01-01",
      preferredAgeMin: 25,
      preferredAgeMax: 35,
      languages: [],
    });

    const result = evaluateCandidateMatch(male, female, { now: FIXED_NOW });
    assert.equal(result.eligible, true);
    assert.ok(result.missingInfo.some((m) => m.includes("date of birth")));
    assert.ok(result.missingInfo.some((m) => m.includes("languages")));
    assert.ok(result.missingInfo.some((m) => m.includes("living plan")));
    assert.ok(result.attentionFlags.some((f) => f.includes("Manual scholar review")));
  });

  it("assigns nearest accepting same-gender scholar with lowest workload", () => {
    const picked = selectNearestAvailableScholar(
      [
        {
          id: "u-busy",
          role: "ustadh",
          displayAlias: "Ustadh A",
          neighborhood: "Megenagna",
          serviceAreas: ["Megenagna"],
          city: "Addis Ababa",
          acceptingAssignments: true,
          activeAssignedCount: 5,
        },
        {
          id: "u-light",
          role: "ustadh",
          displayAlias: "Ustadh B",
          neighborhood: "Megenagna",
          serviceAreas: ["Megenagna"],
          city: "Addis Ababa",
          acceptingAssignments: true,
          activeAssignedCount: 1,
        },
        {
          id: "ustadhah-close",
          role: "ustadhah",
          displayAlias: "Ustadhah A",
          neighborhood: "Megenagna",
          serviceAreas: ["Megenagna"],
          city: "Addis Ababa",
          acceptingAssignments: true,
          activeAssignedCount: 0,
        },
      ],
      "male",
      "Megenagna",
    );
    assert.equal(picked?.id, "u-light");
  });

  it("requires approved public venue for in-person interviews and future EAT time", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    assert.equal(
      validateInterviewScheduleInput({ modality: "in_person", scheduledAt: future }).ok,
      false,
    );
    assert.equal(
      validateInterviewScheduleInput({
        modality: "in_person",
        scheduledAt: future,
        venueName: "Bole Islamic Center",
        venueAddress: "Bole Sub-city, Addis Ababa",
      }).ok,
      true,
    );
    assert.equal(
      validateInterviewScheduleInput({ modality: "online", scheduledAt: "2020-01-01T10:00:00Z" }).ok,
      false,
    );
  });
});
