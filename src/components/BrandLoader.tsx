interface BrandLoaderProps {
  label?: string;
  size?: "sm" | "md" | "lg";
  inline?: boolean;
  fullPage?: boolean;
}

const SIZE_PX = {
  sm: 56,
  md: 72,
  lg: 88,
} as const;

export function BrandLoaderMark({
  size = 18,
  subtle = false,
}: {
  size?: number;
  subtle?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={subtle ? "brand-loader-icon brand-loader-icon--subtle" : "brand-loader-icon"}
      style={{ width: size, height: size }}
    />
  );
}

export function BrandLoader({
  label = "Loading...",
  size = "md",
  inline = false,
  fullPage = false,
}: BrandLoaderProps) {
  const px = SIZE_PX[size];
  const classes = [
    "brand-loader",
    inline ? "brand-loader--inline" : "",
    fullPage ? "brand-loader--full" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} role="status" aria-live="polite" aria-label={label}>
      <span className="brand-loader__stage" aria-hidden="true">
        <span
          className="brand-loader__mark"
          style={{ width: px, height: px }}
        />
      </span>
      {label && <p className="brand-loader__label">{label}</p>}
    </div>
  );
}
