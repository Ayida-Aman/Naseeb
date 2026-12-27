"use client";

import { useState } from "react";

interface LogoMotionProps {
  src: string;
  alt: string;
  className?: string;
  showReplay?: boolean;
  caption?: string;
}

export function LogoMotion({
  src,
  alt,
  className = "",
  showReplay = false,
  caption,
}: LogoMotionProps) {
  const [playCount, setPlayCount] = useState(0);
  const resolvedSrc = playCount > 0 ? `${src}?r=${playCount}` : src;

  return (
    <figure className={`logo-motion ${className}`.trim()}>
      <div className="logo-motion__frame">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={playCount}
          src={resolvedSrc}
          alt={alt}
          className="logo-motion__img"
        />
      </div>
      {(caption || showReplay) && (
        <figcaption className="logo-motion__meta">
          {caption ? <span className="logo-motion__caption">{caption}</span> : <span />}
          {showReplay && (
            <button
              type="button"
              className="logo-motion__replay"
              onClick={() => setPlayCount((n) => n + 1)}
            >
              Replay
            </button>
          )}
        </figcaption>
      )}
    </figure>
  );
}
