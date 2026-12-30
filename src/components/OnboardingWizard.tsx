"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLoader, BrandLoaderMark } from "@/components/BrandLoader";
import {
  ADDIS_ABABA_NEIGHBORHOODS,
  CHILDREN_PREFERENCE_OPTIONS,
  EDUCATION_LEVELS,
  MARITAL_STATUS_OPTIONS,
  SUPPORTED_LANGUAGES,
  isAdultDateOfBirth,
  normalizeEthiopianPhone,
} from "@/lib/ethiopia";
import type { FullOnboardingProfile } from "@/lib/server/contracts";
import { NASEEB_STATUS } from "@/lib/states";

interface OnboardingResponse {
  profile: FullOnboardingProfile & {
    hasVerifiedWali: boolean;
    gatedStatus: string;
  };
  waliLink: {
    id: string;
    waliId: string;
    relationship: string;
    status: string;
  } | null;
  waliLinkMessage?: string | null;
  onboarding?: {
    completedSteps: number;
    totalSteps: number;
    steps: Record<string, boolean>;
  };
}

const STEP_LABELS = [
  { num: 1, title: "Basics & location" },
  { num: 2, title: "Background" },
  { num: 3, title: "Preferences" },
  { num: 4, title: "Deal-breakers & pledge" },
  { num: 5, title: "Wali & verification" },
] as const;

function makeKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function OnboardingWizard() {
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [profile, setProfile] = useState<OnboardingResponse["profile"] | null>(null);
  const [waliLink, setWaliLink] = useState<OnboardingResponse["waliLink"]>(null);
  const [progress, setProgress] = useState<OnboardingResponse["onboarding"] | undefined>();

  // Controlled form state
  const [displayAlias, setDisplayAlias] = useState("");
  const [gender, setGender] = useState<"" | "male" | "female">("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [city, setCity] = useState("Addis Ababa");
  const [neighborhood, setNeighborhood] = useState("Megenagna");
  const [relocationOpen, setRelocationOpen] = useState(false);

  const [education, setEducation] = useState("");
  const [occupation, setOccupation] = useState("");
  const [languages, setLanguages] = useState<string[]>(["Amharic", "English"]);
  const [maritalStatus, setMaritalStatus] = useState<string>("never_married");
  const [hasChildren, setHasChildren] = useState(false);
  const [childrenCount, setChildrenCount] = useState(0);

  const [preferredAgeMin, setPreferredAgeMin] = useState("22");
  const [preferredAgeMax, setPreferredAgeMax] = useState("32");
  const [preferredEducation, setPreferredEducation] = useState("");
  const [preferredLocations, setPreferredLocations] = useState<string[]>(["Addis Ababa"]);
  const [religiousOutlook, setReligiousOutlook] = useState("");
  const [livingPlan, setLivingPlan] = useState("");
  const [childrenPreference, setChildrenPreference] = useState("open");

  const [lifestyleNote, setLifestyleNote] = useState("");
  const [dealBreakersText, setDealBreakersText] = useState("");
  const [pledgeAccepted, setPledgeAccepted] = useState(false);

  const [waliRelationship, setWaliRelationship] = useState("Father");
  const [waliEmail, setWaliEmail] = useState("");

  function hydrate(data: OnboardingResponse) {
    const p = data.profile;
    setProfile(p);
    setWaliLink(data.waliLink);
    setProgress(data.onboarding);
    setDisplayAlias(p.displayAlias ?? "");
    setGender(p.gender ?? "");
    setDateOfBirth(p.dateOfBirth ?? "");
    setContactPhone(p.contactPhone ?? "");
    setCity(p.city || "Addis Ababa");
    setNeighborhood(p.neighborhood || "Megenagna");
    setRelocationOpen(Boolean(p.relocationOpen));
    setEducation(p.education ?? "");
    setOccupation(p.occupation ?? "");
    setLanguages(p.languages?.length ? p.languages : ["Amharic", "English"]);
    setMaritalStatus(p.maritalStatus ?? "never_married");
    setHasChildren(Boolean(p.hasChildren));
    setChildrenCount(p.childrenCount ?? 0);
    setPreferredAgeMin(p.preferredAgeMin != null ? String(p.preferredAgeMin) : "22");
    setPreferredAgeMax(p.preferredAgeMax != null ? String(p.preferredAgeMax) : "32");
    setPreferredEducation(p.preferredEducation ?? "");
    setPreferredLocations(p.preferredLocations?.length ? p.preferredLocations : ["Addis Ababa"]);
    setReligiousOutlook(p.religiousOutlook ?? "");
    setLivingPlan(p.livingPlan ?? "");
    setChildrenPreference(p.childrenPreference ?? "open");
    setLifestyleNote(p.lifestylePreferences?.summary ?? "");
    setDealBreakersText((p.dealBreakers ?? []).join("\n"));
    setPledgeAccepted(Boolean(p.pledgeAcceptedAt));
    setWaliRelationship(p.waliRelationship ?? "Father");
  }

  useEffect(() => {
    let active = true;
    fetch("/api/profile", { cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setErrorMsg("Please sign in to complete your onboarding.");
          return;
        }
        if (!res.ok) {
          setErrorMsg("Unable to load your profile yet. Please refresh.");
          return;
        }
        const data = (await res.json()) as OnboardingResponse;
        hydrate(data);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error while loading profile.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function toggleLanguage(lang: string) {
    setLanguages((prev) =>
      prev.includes(lang) ? prev.filter((item) => item !== lang) : [...prev, lang],
    );
  }

  function validateStep(current: number): string | null {
    if (current === 1) {
      if (displayAlias.trim().length < 2) return "Display alias must be at least 2 characters.";
      if (!gender) return "Please select male or female so we assign the right scholar desk.";
      if (!isAdultDateOfBirth(dateOfBirth)) return "Enter a valid date of birth confirming you are at least 18 years old.";
      if (!normalizeEthiopianPhone(contactPhone)) return "Enter a valid Ethiopian mobile number (+251 9XX XXX XXX or 09/07 format).";
    }
    if (current === 2) {
      if (!education.trim()) return "Please choose your education level.";
      if (!occupation.trim()) return "Please enter your occupation.";
      if (languages.length === 0) return "Select at least one language.";
    }
    if (current === 3) {
      const min = Number(preferredAgeMin);
      const max = Number(preferredAgeMax);
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 18 || max > 99 || min > max) {
        return "Enter a valid preferred age range (18–99, min ≤ max).";
      }
      if (!religiousOutlook.trim()) return "Share a brief summary of your religious outlook.";
    }
    if (current === 4 && !pledgeAccepted) {
      return "Please confirm the sincerity and wali-supervision pledge to proceed.";
    }
    return null;
  }

  async function saveCurrentStep(advance: boolean) {
    const validationError = validateStep(step);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);

    let payload: Record<string, unknown> = {};
    if (step === 1) {
      payload = {
        displayAlias: displayAlias.trim(),
        gender,
        dateOfBirth,
        contactPhone: normalizeEthiopianPhone(contactPhone),
        country: "Ethiopia",
        city: city.trim() || "Addis Ababa",
        neighborhood,
        relocationOpen,
      };
    } else if (step === 2) {
      payload = {
        education,
        occupation: occupation.trim(),
        languages,
        maritalStatus,
        hasChildren,
        childrenCount: hasChildren ? Math.max(1, Number(childrenCount) || 1) : 0,
      };
    } else if (step === 3) {
      payload = {
        preferredAgeMin: Number(preferredAgeMin),
        preferredAgeMax: Number(preferredAgeMax),
        preferredEducation: preferredEducation || null,
        preferredLocations,
        religiousOutlook: religiousOutlook.trim(),
        livingPlan: livingPlan.trim() || null,
        childrenPreference,
      };
    } else if (step === 4) {
      payload = {
        lifestylePreferences: { summary: lifestyleNote.trim() },
        dealBreakers: dealBreakersText
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
        prepPledgeAccepted: pledgeAccepted,
      };
    } else if (step === 5) {
      payload = {
        waliRelationship: waliRelationship.trim() || "Father",
        ...(waliEmail.trim() ? { waliEmail: waliEmail.trim() } : {}),
      };
    }

    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": makeKey(`onboard-s${step}`),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as OnboardingResponse & {
        error?: { message: string };
      };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Could not save your changes.");
        return;
      }
      hydrate(json);
      setFeedback(
        json.waliLinkMessage ??
          (step === 5
            ? "Onboarding saved. You may return and edit anytime."
            : "Saved to your profile."),
      );
      if (advance && step < 5) {
        setStep(step + 1);
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <BrandLoader label="Loading your onboarding profile..." size="md" />;
  }

  if (!profile) {
    return (
      <div className="workspace-card">
        <h2 className="workspace-card__title">Sign in required</h2>
        <p className="workspace-card__copy">{errorMsg ?? "Sign in to edit your onboarding profile."}</p>
        <div className="workspace-actions">
          <Link href="/auth?next=/onboarding" className="cta">
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  const pct = progress ? Math.round((progress.completedSteps / progress.totalSteps) * 100) : 0;

  return (
    <div className="workspace-grid">
      <div className="workspace-card">
        <div className="onboard-progress">
          <div className="onboard-progress__top">
            <span className="eyebrow tabular-nums">
              Step {step} of 5 &middot; {progress?.completedSteps ?? 0}/5 completed
            </span>
            <span className="status-chip tabular-nums">{profile.gatedStatus}</span>
          </div>
          <div className="onboard-progress__track" aria-hidden="true">
            <div className="onboard-progress__fill" style={{ width: `${Math.max(8, pct)}%` }} />
          </div>
          <div className="onboard-steps" role="tablist" aria-label="Onboarding steps">
            {STEP_LABELS.map((item) => (
              <button
                key={item.num}
                type="button"
                className="filter-pill"
                aria-pressed={step === item.num}
                onClick={() => {
                  setErrorMsg(null);
                  setFeedback(null);
                  setStep(item.num);
                }}
              >
                0{item.num} {item.title}
              </button>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 24, display: "grid", gap: 16 }}>
          {step === 1 && (
            <>
              <h2 className="workspace-card__title">Basics &amp; Addis Ababa location</h2>
              <div className="form-grid-2">
                <label className="field">
                  <span className="field__label">Display alias</span>
                  <input className="field__input" value={displayAlias} onChange={(e) => setDisplayAlias(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field__label">Gender</span>
                  <select className="field__input" value={gender} onChange={(e) => setGender(e.target.value as "" | "male" | "female")}>
                    <option value="">Select gender</option>
                    <option value="male">Male (Ustadh desk)</option>
                    <option value="female">Female (Ustadhah desk)</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field__label">Date of birth (18+)</span>
                  <input type="date" className="field__input" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field__label">Ethiopian phone (+251)</span>
                  <input className="field__input" placeholder="+251 911 223 344" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field__label">City</span>
                  <input className="field__input" value={city} onChange={(e) => setCity(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field__label">Neighborhood</span>
                  <select className="field__input" value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)}>
                    {ADDIS_ABABA_NEIGHBORHOODS.map((area) => (
                      <option key={area} value={area}>{area}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="check-row">
                <input type="checkbox" checked={relocationOpen} onChange={(e) => setRelocationOpen(e.target.checked)} />
                <span>Open to relocating within Addis Ababa or elsewhere for marriage</span>
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="workspace-card__title">Education, work &amp; family background</h2>
              <div className="form-grid-2">
                <label className="field">
                  <span className="field__label">Education level</span>
                  <select className="field__input" value={education} onChange={(e) => setEducation(e.target.value)}>
                    <option value="">Select education</option>
                    {EDUCATION_LEVELS.map((ed) => (
                      <option key={ed} value={ed}>{ed}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field__label">Occupation</span>
                  <input className="field__input" placeholder="e.g. Civil Engineer" value={occupation} onChange={(e) => setOccupation(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field__label">Marital status</span>
                  <select className="field__input" value={maritalStatus} onChange={(e) => setMaritalStatus(e.target.value)}>
                    {MARITAL_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
                <div className="field">
                  <span className="field__label">Children</span>
                  <label className="check-row" style={{ marginTop: 6 }}>
                    <input type="checkbox" checked={hasChildren} onChange={(e) => setHasChildren(e.target.checked)} />
                    <span>I have children</span>
                  </label>
                  {hasChildren && (
                    <input type="number" min={1} max={20} className="field__input" style={{ marginTop: 8 }} value={childrenCount} onChange={(e) => setChildrenCount(Number(e.target.value))} />
                  )}
                </div>
              </div>
              <div className="field">
                <span className="field__label">Languages spoken</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      className="filter-pill"
                      aria-pressed={languages.includes(lang)}
                      onClick={() => toggleLanguage(lang)}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="workspace-card__title">Marriage preferences</h2>
              <p className="workspace-card__copy">
                Used only to help your assigned scholar prepare a thoughtful shortlist &mdash; never converted into a percentage score.
              </p>
              <div className="form-grid-2">
                <label className="field">
                  <span className="field__label">Preferred age (min)</span>
                  <input type="number" min={18} max={99} className="field__input tabular-nums" value={preferredAgeMin} onChange={(e) => setPreferredAgeMin(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field__label">Preferred age (max)</span>
                  <input type="number" min={18} max={99} className="field__input tabular-nums" value={preferredAgeMax} onChange={(e) => setPreferredAgeMax(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field__label">Preferred education</span>
                  <select className="field__input" value={preferredEducation} onChange={(e) => setPreferredEducation(e.target.value)}>
                    <option value="">Open / any</option>
                    {EDUCATION_LEVELS.map((ed) => (
                      <option key={ed} value={ed}>{ed}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field__label">Children preference</span>
                  <select className="field__input" value={childrenPreference} onChange={(e) => setChildrenPreference(e.target.value)}>
                    {CHILDREN_PREFERENCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span className="field__label">Religious outlook &amp; daily practice summary</span>
                <textarea rows={3} maxLength={600} className="field__input" placeholder="Prayer consistency, learning goals, values you hope to build together..." value={religiousOutlook} onChange={(e) => setReligiousOutlook(e.target.value)} />
              </label>
              <label className="field">
                <span className="field__label">Living plan (optional)</span>
                <textarea rows={2} maxLength={600} className="field__input" placeholder="Independent home, near family, timeline expectations..." value={livingPlan} onChange={(e) => setLivingPlan(e.target.value)} />
              </label>
            </>
          )}

          {step === 4 && (
            <>
              <h2 className="workspace-card__title">Lifestyle, deal-breakers &amp; readiness pledge</h2>
              <label className="field">
                <span className="field__label">Lifestyle summary (optional)</span>
                <textarea rows={3} maxLength={300} className="field__input" placeholder="Rhythm of life, family expectations, communication style..." value={lifestyleNote} onChange={(e) => setLifestyleNote(e.target.value)} />
              </label>
              <label className="field">
                <span className="field__label">Non-negotiable deal-breakers (one per line)</span>
                <textarea rows={3} className="field__input" placeholder={"Smoking\nNot open to wali involvement"} value={dealBreakersText} onChange={(e) => setDealBreakersText(e.target.value)} />
              </label>
              <label className="check-row">
                <input type="checkbox" checked={pledgeAccepted} onChange={(e) => setPledgeAccepted(e.target.checked)} />
                <span>
                  I confirm I am seeking marriage sincerely, respect scholar supervision, and will not share contact details outside the guided process.
                </span>
              </label>
            </>
          )}

          {step === 5 && (
            <>
              <h2 className="workspace-card__title">Wali link &amp; prototype verification</h2>
              <p className="workspace-card__copy">
                Without a verified wali, your account stays in <strong>{NASEEB_STATUS.LOCKED_NO_WALI}</strong> and cannot open match threads.
              </p>

              <div className="form-grid-2">
                <label className="field">
                  <span className="field__label">Wali relationship</span>
                  <select className="field__input" value={waliRelationship} onChange={(e) => setWaliRelationship(e.target.value)}>
                    <option value="Father">Father</option>
                    <option value="Brother">Brother</option>
                    <option value="Uncle">Uncle</option>
                    <option value="Grandfather">Grandfather</option>
                    <option value="Trusted Imam / Appointed Wali">Trusted Imam / Appointed Wali</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field__label">Wali registered email (optional request)</span>
                  <input type="email" className="field__input" placeholder="wali@example.com" value={waliEmail} onChange={(e) => setWaliEmail(e.target.value)} />
                </label>
              </div>

              {waliLink && (
                <div className="notice" role="status">
                  Active wali link ({waliLink.relationship}): <strong>{waliLink.status}</strong>
                </div>
              )}

              <div className="auth-card__note">
                <strong>Prototype ID verification notice:</strong> Identity verification
                status is currently <code>{profile.identityVerificationStatus}</code>.
                In this hackathon build, verification is performed manually by an
                admin or scholar pair &mdash; not through Fayda or another live
                government ID API.
              </div>
            </>
          )}

          {errorMsg && (
            <p className="notice notice--error" role="alert">
              {errorMsg}
            </p>
          )}
          {feedback && (
            <p className="notice" role="status">
              {feedback}
            </p>
          )}

          <div className="workspace-actions" style={{ justifyContent: "space-between" }}>
            <button
              type="button"
              className="cta cta--ghost"
              disabled={step === 1 || saving}
              onClick={() => setStep((s) => Math.max(1, s - 1))}
            >
              &larr; Back
            </button>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="cta"
                disabled={saving}
                aria-busy={saving}
                onClick={() => saveCurrentStep(step < 5)}
              >
                {saving ? (
                  <>
                    <BrandLoaderMark size={18} subtle />
                    <span>Saving...</span>
                  </>
                ) : step < 5 ? (
                  "Save & continue"
                ) : (
                  "Save onboarding"
                )}
              </button>
              {step === 5 && (
                <Link href="/seeker" className="cta cta--ghost">
                  Open workspace
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>

      <aside className="workspace-card workspace-card--dark" aria-label="Onboarding checklist">
        <p className="workspace-card__label">Privacy &amp; readiness</p>
        <p className="workspace-card__copy">
          Your legal name, phone number, and private preferences are protected by
          row-level security. Counterparties never receive your contact details or
          unapproved photo.
        </p>
        <ul className="checklist-dark">
          <li>{progress?.steps.basics ? "Done" : "Pending"} &mdash; Basics &amp; +251 phone</li>
          <li>{progress?.steps.background ? "Done" : "Pending"} &mdash; Background &amp; languages</li>
          <li>{progress?.steps.preferences ? "Done" : "Pending"} &mdash; Marriage preferences</li>
          <li>{progress?.steps.pledge ? "Done" : "Pending"} &mdash; Readiness pledge</li>
          <li>{progress?.steps.wali ? "Done" : "Pending"} &mdash; Wali linked</li>
        </ul>
      </aside>
    </div>
  );
}
