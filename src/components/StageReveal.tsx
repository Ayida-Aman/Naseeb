"use client";

import { useEffect, useRef } from "react";

interface StageRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}

export function StageReveal({
  children,
  className = "",
  delayMs = 0,
}: StageRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      el.dataset.revealState = "visible";
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.94) {
      el.dataset.revealState = "visible";
      return;
    }

    el.dataset.revealState = "pending";

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).dataset.revealState = "visible";
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.1, rootMargin: "0px 0px -24px 0px" },
    );

    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, []);

  const clampedDelay = Math.max(0, Math.min(delayMs, 240));

  return (
    <div
      ref={ref}
      className={`stage-reveal ${className}`.trim()}
      data-reveal-state="idle"
      style={
        clampedDelay > 0 ? { transitionDelay: `${clampedDelay}ms` } : undefined
      }
    >
      {children}
    </div>
  );
}
