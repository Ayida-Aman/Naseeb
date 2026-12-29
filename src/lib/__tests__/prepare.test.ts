import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EXTERNAL_PREPARATION_COURSES,
  findAvailableSameGenderScholars,
  formatEatDateTime,
  validateCertificateFile,
  validateCertificateReview,
  validateKnowledgeCheckSchedule,
  type ScholarDirectoryEntry,
} from "../prepare";

describe("Stage 2 Three-Path Preparation domain rules", () => {
  it("validates certificate MIME types and 10MB max size", () => {
    assert.equal(validateCertificateFile({ type: "application/pdf", size: 512000 }).ok, true);
    assert.equal(validateCertificateFile({ type: "image/png", size: 2048 }).ok, true);
    assert.equal(validateCertificateFile({ type: "text/html", size: 100 }).ok, false);
    assert.equal(validateCertificateFile({ type: "application/pdf", size: 0 }).ok, false);
    assert.equal(
      validateCertificateFile({ type: "application/pdf", size: 11 * 1024 * 1024 }).ok,
      false,
    );
  });

  it("enforces manual certificate review and mandatory rejection reason", () => {
    const missingReason = validateCertificateReview({
      currentStatus: "pending_review",
      decision: "reject",
      reason: "  ",
    });
    assert.equal(missingReason.ok, false);

    const validReject = validateCertificateReview({
      currentStatus: "pending_review",
      decision: "reject",
      reason: "Completion date is unreadable on scan.",
    });
    assert.equal(validReject.ok, true);

    const doubleReview = validateCertificateReview({
      currentStatus: "approved",
      decision: "reject",
      reason: "Already approved",
    });
    assert.equal(doubleReview.ok, false);
    if (!doubleReview.ok) assert.equal(doubleReview.status, 409);
  });

  it("filters same-gender scholars and prioritizes neighborhood then service area", () => {
    const scholars: ScholarDirectoryEntry[] = [
      {
        id: "u-bole",
        role: "ustadh",
        displayAlias: "Ustadh Bole",
        neighborhood: "Bole",
        serviceAreas: ["Megenagna", "Bole"],
        city: "Addis Ababa",
        acceptingKnowledgeChecks: true,
      },
      {
        id: "u-meg",
        role: "ustadh",
        displayAlias: "Ustadh Megenagna",
        neighborhood: "Megenagna",
        serviceAreas: ["Megenagna"],
        city: "Addis Ababa",
        acceptingKnowledgeChecks: true,
      },
      {
        id: "u-piassa",
        role: "ustadh",
        displayAlias: "Ustadh Piassa",
        neighborhood: "Piassa",
        serviceAreas: ["Piassa"],
        city: "Addis Ababa",
        acceptingKnowledgeChecks: true,
      },
      {
        id: "a-meg",
        role: "ustadhah",
        displayAlias: "Ustadhah Megenagna",
        neighborhood: "Megenagna",
        serviceAreas: ["Megenagna"],
        city: "Addis Ababa",
        acceptingKnowledgeChecks: true,
      },
    ];

    const maleResults = findAvailableSameGenderScholars(scholars, "male", "Megenagna");
    assert.deepEqual(
      maleResults.map((s) => s.id),
      ["u-meg", "u-bole", "u-piassa"],
    );
    assert.match(maleResults[0].proximityLabel, /Same neighborhood/i);
    assert.match(maleResults[1].proximityLabel, /Serves Megenagna/i);

    const femaleResults = findAvailableSameGenderScholars(scholars, "female", "Megenagna");
    assert.deepEqual(
      femaleResults.map((s) => s.id),
      ["a-meg"],
    );
  });

  it("requires an approved public venue for in-person knowledge checks", () => {
    const future = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const missingVenue = validateKnowledgeCheckSchedule({
      modality: "in_person",
      scheduledAt: future,
      venueName: "",
      venueAddress: "",
    });
    assert.equal(missingVenue.ok, false);

    const validInPerson = validateKnowledgeCheckSchedule({
      modality: "in_person",
      scheduledAt: future,
      venueName: "Anwar Center Study Hall",
      venueAddress: "Megenagna Square, Building B, Floor 2",
    });
    assert.equal(validInPerson.ok, true);

    const validOnline = validateKnowledgeCheckSchedule({
      modality: "online",
      scheduledAt: future,
    });
    assert.equal(validOnline.ok, true);
  });

  it("lists Zad Academy with no official partnership implied and formats EAT timestamps", () => {
    assert.equal(EXTERNAL_PREPARATION_COURSES[0].url, "https://zad-academy.com");
    assert.match(EXTERNAL_PREPARATION_COURSES[0].summary, /no official partnership/i);
    assert.match(formatEatDateTime("2027-01-15T11:00:00.000Z"), /EAT$/);
  });
});
