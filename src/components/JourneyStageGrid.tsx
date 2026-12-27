"use client";

import Link from "next/link";
import { useState } from "react";
import { NASEEB_STATUS } from "@/lib/states";

type FilterKey = "all" | "foundation" | "scholar" | "family" | "closure";

const FILTERS: readonly { key: FilterKey; label: string }[] = [
  { key: "all", label: "All Stages" },
  { key: "foundation", label: "Foundation" },
  { key: "scholar", label: "Scholar" },
  { key: "family", label: "Family" },
  { key: "closure", label: "Closure" },
];

const STAGES = [
  {
    id: "stage-01",
    num: "01",
    group: "foundation" as const,
    groupLabel: "Foundation",
    title: "Prepare",
    body: "Seven short lessons on what marriage asks of you, and a certificate.",
    href: "/seeker",
    cta: "Seeker shell",
    status: NASEEB_STATUS.LOCKED_NO_WALI,
  },
  {
    id: "stage-02",
    num: "02",
    group: "foundation" as const,
    groupLabel: "Foundation",
    title: "Profile",
    body: "Who you are, your deen, your family and your wali.",
    href: "/seeker",
    cta: "Seeker shell",
    status: NASEEB_STATUS.LOCKED_NO_WALI,
  },
  {
    id: "stage-03",
    num: "03",
    group: "scholar" as const,
    groupLabel: "Scholar",
    title: "A scholar matches",
    body: "One proposal at a time, chosen by an ustadh you trust, or the nearest one.",
    href: "/scholar",
    cta: "Scholar shell",
    status: NASEEB_STATUS.HELD_FOR_REVIEW,
  },
  {
    id: "stage-04",
    num: "04",
    group: "scholar" as const,
    groupLabel: "Scholar",
    title: "Guided questions",
    body: "A limited set of honest questions. No open chat, no exchanging contacts.",
    href: "/scholar",
    cta: "Scholar shell",
    status: NASEEB_STATUS.HELD_FOR_REVIEW,
  },
  {
    id: "stage-05",
    num: "05",
    group: "family" as const,
    groupLabel: "Family",
    title: "The walis",
    body: "When both are serious, the ustadh brings the families together.",
    href: "/wali",
    cta: "Wali shell",
    status: NASEEB_STATUS.PENDING_PAIR_APPROVAL,
  },
  {
    id: "stage-06",
    num: "06",
    group: "closure" as const,
    groupLabel: "Closure",
    title: "Nikah & Closure",
    body: "The story ends here with dignity. The profile closes cleanly.",
    href: "/closure",
    cta: "Closure shell",
    status: NASEEB_STATUS.CLOSED_RESPECTFUL,
  },
] as const;

export function JourneyStageGrid() {
  const [activeFilter, setActiveFilter] = useState<FilterKey>("all");

  const visibleStages =
    activeFilter === "all"
      ? STAGES
      : STAGES.filter((stage) => stage.group === activeFilter);

  return (
    <>
      <div
        className="filter-pills"
        role="group"
        aria-label="Filter journey stages"
      >
        {FILTERS.map((filter) => (
          <button
            key={filter.key}
            type="button"
            className="filter-pill"
            aria-pressed={activeFilter === filter.key}
            onClick={() => setActiveFilter(filter.key)}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <div className="stages-grid">
        {visibleStages.map((stage, index) => (
          <Link
            key={`${activeFilter}-${stage.id}`}
            id={activeFilter === "all" ? stage.id : undefined}
            href={stage.href}
            className="stage-card"
            style={{ animationDelay: `${index * 45}ms` }}
          >
            <div>
              <div className="stage-card__top">
                <span className="stage-card__num tabular-nums">{stage.num}</span>
                <span className="stage-card__badge">{stage.groupLabel}</span>
              </div>
              <h3 className="stage-card__title" style={{ marginTop: 14 }}>
                {stage.title}
              </h3>
              <p className="stage-card__body">{stage.body}</p>
            </div>

            <div className="stage-card__foot">
              <span className="status-chip">{stage.status}</span>
              <span className="stage-card__link">{stage.cta} &rarr;</span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
