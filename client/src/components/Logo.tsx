export function Logo({ big }: { big?: boolean }) {
  return (
    <div className={`logo ${big ? "big" : ""}`}>
      <span className="logo-icon" aria-hidden>
        <svg viewBox="0 0 40 24">
          <path d="M18 2 L2 12 L18 22 Z M38 2 L22 12 L38 22 Z" />
        </svg>
      </span>
      <span className="logo-text">Rewind</span>
    </div>
  );
}
