"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export const JOURNEY_STAGES = [
  { num: "01", label: "Join", anchorId: "stage-01", href: "/#stage-01" },
  { num: "02", label: "Prepare", anchorId: "stage-02", href: "/#stage-02" },
  { num: "03", label: "Profile", anchorId: "stage-03", href: "/seeker" },
  { num: "04", label: "Meet Ustadh", anchorId: "stage-04", href: "/scholar" },
  { num: "05", label: "Proposal", anchorId: "stage-05", href: "/scholar" },
  { num: "06", label: "Guided Talk", anchorId: "stage-06", href: "/seeker" },
  { num: "07", label: "Wali Escalation", anchorId: "stage-07", href: "/wali" },
  { num: "08", label: "Nikah", anchorId: "stage-08", href: "/closure" },
] as const;

export type JourneyStageNum = (typeof JOURNEY_STAGES)[number]["num"];

interface JourneyRailProps {
  mode: "scroll" | "workspace";
  activeStage?: JourneyStageNum;
}

export function JourneyRail({
  mode,
  activeStage = "01",
}: JourneyRailProps) {
  const [observedStage, setObservedStage] =
    useState<JourneyStageNum>(activeStage);

  useEffect(() => {
    if (mode !== "scroll") {
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      return;
    }

    const targets = JOURNEY_STAGES.map((stage) =>
      document.getElementById(stage.anchorId),
    ).filter((node): node is HTMLElement => node !== null);

    if (targets.length === 0) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length > 0) {
          const id = visible[0].target.id;
          const match = JOURNEY_STAGES.find((stage) => stage.anchorId === id);
          if (match) {
            setObservedStage(match.num);
          }
        }
      },
      {
        rootMargin: "-22% 0px -55% 0px",
        threshold: [0, 0.25, 0.6],
      },
    );

    targets.forEach((target) => observer.observe(target));

    return () => {
      observer.disconnect();
    };
  }, [mode]);

  const currentStage = mode === "scroll" ? observedStage : activeStage;
  const orientationClass =
    mode === "scroll" ? "journey-rail--vertical" : "journey-rail--horizontal";

  return (
    <nav
      className={`journey-rail ${orientationClass}`}
      aria-label="Naseeb eight-stage journey"
    >
      {JOURNEY_STAGES.map((stage) => {
        const isCurrent = stage.num === currentStage;
        const href = mode === "scroll" ? `#${stage.anchorId}` : stage.href;

        return (
          <Link
            key={stage.num}
            href={href}
            className="journey-rail__item"
            aria-current={isCurrent ? "step" : undefined}
            onClick={
              mode === "scroll" ? () => setObservedStage(stage.num) : undefined
            }
          >
            <span className="journey-rail__num tabular-nums">{stage.num}</span>
            <span className="journey-rail__label">{stage.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
