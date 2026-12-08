export default function PulseMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Pulse logo"
    >
      {/* Locked brand mark (variant C Solid Tick). Do not alter geometry. */}
      <rect x="13" y="17" width="38" height="38" fill="none" stroke="currentColor" strokeWidth="6" />
      <rect x="26" y="5" width="12" height="12" fill="currentColor" />
    </svg>
  );
}
