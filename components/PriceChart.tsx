"use client";

/**
 * Live Pyth price chart for a market's "ASSET above $TARGET" condition.
 *
 * Fetches /api/price-history once for history, then re-fetches every 60s
 * and moves only the current-price dot (history is not redrawn on poll).
 * Hand-rolled responsive SVG, no new dependencies.
 *
 * Renders nothing at all when the market has no price condition or the
 * history fetch fails — never a chart from invented numbers. Loading shows
 * a skeleton block.
 */
import { useEffect, useRef, useState } from "react";

interface PricePoint {
  t: number;
  price: number;
}

interface HistoryResponse {
  asset: string;
  target: number;
  points: PricePoint[];
  live: { price: number; source: string };
  historySource: string;
  liveSource: string;
}

const CHART_H_DEFAULT = 210;
const CHART_H_COMPACT = 120;
const PAD_T = 26;
const PAD_B = 26;
const PAD_X = 8;

function formatPrice(p: number): string {
  return p.toLocaleString("en-US", {
    maximumFractionDigits: p >= 1000 ? 0 : 2,
    minimumFractionDigits: 0,
  });
}

function sourceLabel(s: string): string {
  if (s === "hermes" || s === "pyth") return "Pyth";
  if (s === "coingecko") return "CoinGecko";
  return s;
}

function formatTick(t: number, short: boolean): string {
  const d = new Date(t);
  if (short) {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export default function PriceChart({
  pda,
  name,
  compact = false,
  outcomeLabels,
}: {
  pda: string;
  name: string;
  /** Shorter chart for the Up or Down card (120px instead of 210px). */
  compact?: boolean;
  /** Render the winning side as Up/Down instead of YES/NO. */
  outcomeLabels?: { up: string; down: string };
}) {
  const CHART_H = compact ? CHART_H_COMPACT : CHART_H_DEFAULT;
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);

  // The SVG scales to its container; the viewBox tracks the measured width
  // so axis text stays a true 11px+ at any screen size.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async (poll: boolean) => {
      try {
        const res = await fetch(
          `/api/price-history?pda=${encodeURIComponent(pda)}&name=${encodeURIComponent(name)}`,
        );
        if (!res.ok) {
          if (!poll) setFailed(true);
          return;
        }
        const json = (await res.json()) as HistoryResponse;
        if (cancelled || !Array.isArray(json.points) || json.points.length === 0) {
          if (!poll) setFailed(true);
          return;
        }
        if (poll) {
          // Move the dot only; history stays as first loaded.
          setLivePrice(json.live.price);
        } else {
          setData(json);
          setLivePrice(json.live.price);
        }
      } catch {
        if (!poll) setFailed(true);
      }
    };
    load(false);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load(true);
    }, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pda, name]);

  if (failed) return null;
  if (!data || livePrice === null) {
    return (
      <div
        className={`${compact ? "h-36" : "h-64"} mt-6 animate-pulse rounded-2xl bg-surface`}
        aria-label="Loading price chart"
      />
    );
  }

  const { asset, target, points } = data;
  const above = livePrice > target;

  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const spanMs = t1 - t0;
  const shortAxis = spanMs <= 36 * 3600 * 1000;

  let lo = Math.min(target, livePrice, ...points.map((p) => p.price));
  let hi = Math.max(target, livePrice, ...points.map((p) => p.price));
  const span = hi - lo || 1;
  lo -= span * 0.08;
  hi += span * 0.08;

  const w = width;
  const x = (t: number) => PAD_X + ((t - t0) / (t1 - t0 || 1)) * (w - PAD_X * 2);
  const y = (p: number) =>
    PAD_T + (1 - (p - lo) / (hi - lo)) * (CHART_H - PAD_T - PAD_B);

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p.price).toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${x(t1).toFixed(1)},${CHART_H - PAD_B} L${x(t0).toFixed(1)},${CHART_H - PAD_B} Z`;

  const targetY = y(target);
  const liveY = y(livePrice);
  const liveX = w - PAD_X;
  const outcomeColor = above ? "#34d399" : "#fb7185";
  const targetLabelY = targetY - 8 < 12 ? targetY + 16 : targetY - 8;
  const liveLabelY = liveY - 10 < 12 ? liveY + 20 : liveY - 10;

  const ticks = [0.15, 0.4, 0.65, 0.9].map((f) => ({
    x: PAD_X + f * (w - PAD_X * 2),
    label: formatTick(t0 + f * spanMs, shortAxis),
  }));

  const high = Math.max(...points.map((p) => p.price));
  const low = Math.min(...points.map((p) => p.price));

  return (
    <div className="mt-6">
      <p className={`text-sm font-semibold ${above ? "text-emerald-400" : "text-rose-400"}`}>
        {asset} ${formatPrice(livePrice)}, {above ? "above" : "below"} the ${formatPrice(target)}{" "}
        target, {above ? outcomeLabels?.up ?? "YES" : outcomeLabels?.down ?? "NO"} currently winning
      </p>

      <div ref={wrapRef} className="mt-3 w-full">
        <svg
          width="100%"
          height={CHART_H}
          viewBox={`0 0 ${w} ${CHART_H}`}
          role="img"
          aria-label={`${asset} price chart with a ${formatPrice(target)} target line`}
          className="block"
        >
          {/* High / low labels (full size only, a compact chart has no room) */}
          {!compact && (
            <>
              <text x={PAD_X} y={14} fontSize={11} fill="#71717a">
                High ${formatPrice(high)}
              </text>
              <text x={PAD_X} y={CHART_H - PAD_B - 4} fontSize={11} fill="#71717a">
                Low ${formatPrice(low)}
              </text>
            </>
          )}

          {/* Shaded area + price line */}
          <path d={areaPath} fill="#a1a1aa" fillOpacity={0.12} />
          <path
            d={linePath}
            fill="none"
            stroke="#fafafa"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Dashed target line + label */}
          <line
            x1={PAD_X}
            x2={w - PAD_X}
            y1={targetY}
            y2={targetY}
            stroke="#a1a1aa"
            strokeWidth={1}
            strokeDasharray="5 4"
          />
          <text x={PAD_X} y={targetLabelY} fontSize={11} fontWeight={600} fill="#a1a1aa">
            Target ${formatPrice(target)}
          </text>

          {/* Baseline + time axis */}
          <line
            x1={PAD_X}
            x2={w - PAD_X}
            y1={CHART_H - PAD_B}
            y2={CHART_H - PAD_B}
            stroke="#27272a"
            strokeWidth={1}
          />
          {ticks.map((tick) => (
            <text
              key={tick.label}
              x={tick.x}
              y={CHART_H - 6}
              fontSize={11}
              fill="#71717a"
              textAnchor="middle"
            >
              {tick.label}
            </text>
          ))}

          {/* Current-price dot + label at the right edge */}
          <circle cx={liveX} cy={liveY} r={4.5} fill={outcomeColor} stroke="#09090b" strokeWidth={1.5} />
          <text
            x={liveX - 8}
            y={liveLabelY}
            fontSize={12}
            fontWeight={700}
            fill={outcomeColor}
            textAnchor="end"
          >
            ${formatPrice(livePrice)}
          </text>
        </svg>
      </div>

      <p className="mt-1 text-xs text-muted">
        Price history: {sourceLabel(data.historySource)} · live: {sourceLabel(data.liveSource)}
      </p>
    </div>
  );
}
