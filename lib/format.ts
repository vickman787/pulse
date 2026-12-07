export function formatTimeLeft(secondsLeft: number): string {
  if (secondsLeft <= 0) return "ended";
  const d = Math.floor(secondsLeft / 86400);
  const h = Math.floor((secondsLeft % 86400) / 3600);
  const m = Math.floor((secondsLeft % 3600) / 60);
  const s = secondsLeft % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatUsd(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
}

export function formatPct(price: number): string {
  return `${(price * 100).toFixed(1)}%`;
}

export function shortAddress(addr: string): string {
  return addr.length > 11 ? `${addr.slice(0, 4)}…${addr.slice(-4)}` : addr;
}

export function formatDateTime(tsSecs: number): string {
  return new Date(tsSecs * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
