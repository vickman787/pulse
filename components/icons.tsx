/**
 * Pulse icon set — one consistent visual language, no emoji, no new
 * dependencies. All icons: 24×24 viewBox, 1.75px stroke, round caps/joins,
 * `stroke="currentColor"`, `fill="none"` unless noted. Size with className
 * (default w-4 h-4). Decorative by default (aria-hidden); pass a label via
 * the wrapping element when the icon is the only content.
 */
type IconProps = {
  className?: string;
};

function Base({ className = "h-4 w-4", children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

export function BoltIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2Z" />
    </Base>
  );
}

export function BotIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <rect x="6" y="9" width="12" height="10" rx="2" />
      <path d="M12 9V5" />
      <circle cx="12" cy="4" r="1" fill="currentColor" stroke="none" />
      <circle cx="9.5" cy="13.5" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="13.5" r="0.75" fill="currentColor" stroke="none" />
      <path d="M9.5 16.5h5" />
    </Base>
  );
}

export function BanknoteIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.75" />
      <path d="M6 9.5h.01M18 14.5h.01" />
    </Base>
  );
}

export function ClockIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Base>
  );
}

export function DropletIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="M12 3.5s6 6.6 6 10.5a6 6 0 1 1-12 0c0-3.9 6-10.5 6-10.5Z" />
    </Base>
  );
}

export function ArrowRightIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="M4 12h16M13.5 6l6 6-6 6" />
    </Base>
  );
}

export function ArrowLeftIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="M20 12H4M10.5 6l-6 6 6 6" />
    </Base>
  );
}

export function ArrowUpRightIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="M7 17 17 7M8.5 7H17v8.5" />
    </Base>
  );
}

export function ChevronDownIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="m6 9.5 6 6 6-6" />
    </Base>
  );
}

export function CheckIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="m4.5 12.5 5 5 10-11" />
    </Base>
  );
}

export function TrendUpIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="m3 17 6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </Base>
  );
}

export function TrendDownIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="m3 7 6 6 4-4 8 8" />
      <path d="M15 17h6v-6" />
    </Base>
  );
}

export function WalletIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path d="M19 7V5.5A2.5 2.5 0 0 0 16.5 3h-11A2.5 2.5 0 0 0 3 5.5v13A2.5 2.5 0 0 0 5.5 21h11A2.5 2.5 0 0 0 19 18.5V17" />
      <path d="M3 8.5h16" />
      <circle cx="16.5" cy="13.5" r="1" fill="currentColor" stroke="none" />
    </Base>
  );
}

/** The Pulse mark: ring + filled dot — the same mark as the favicon. */
export function PulseMarkIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2.25" />
      <circle cx="12" cy="12" r="3.25" fill="currentColor" />
    </svg>
  );
}
