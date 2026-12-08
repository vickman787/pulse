"use client";

/**
 * Live Pyth price chart for a market's "ASSET above $TARGET" condition.
 *
 * Fetches /api/price-history once for history, then re-fetches every 60s
 * and moves only the current-price dot (history is not redrawn on poll).
 * Hand-rolled responsive SVG, no new dependencies.
 *
 * A transient fetch failure (CoinGecko rate limit, 502, network) NEVER
 * hides the chart: the loader retries every 5s until data arrives, so one
 * failed first load cannot leave the page with no chart at all. Only a
 * 404 (the market has no price condition) is permanent and renders
 * nothing. Loading shows a skeleton block.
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
  // Refs for the retry loop below: dataRef mirrors `data` without
  // re-creating the effect, inFlightRef serialises fetches, and
  // permanentFailRef records a 404 (no price condition — retrying
  // cannot help). lastPollRef turns the 5s retry tick into a 60s
  // live-price poll once the chart has loaded.
  const dataRef = useRef<HistoryResponse | null>(null);
  const permanentFailRef = useRef(false);
  const inFlightRef = useRef(false);
  const lastPollRef = useRef(0);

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

  // Retry loop, not one shot: the history endpoint 502s under parallel
  // load (3 homepage cards + this chart hit CoinGecko at once from
  // shared Vercel egress IPs — 3 of 4 parallel calls 502d live), so a
  // single failed first load used to set `failed` and render nothing,
  // forever, with no chart element on the page at all. Now a transient
  // failure just keeps the skeleton and retries every 5s until data
  // arrives; once loaded, the 60s guard turns the tick into a
  // once-a-minute live-price poll that moves only the dot. Only a 404
  // (market has no price condition) is permanent.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // One fetch at a time; once loaded, poll at most every 60s.
      if (inFlightRef.current || permanentFailRef.current) return;
      if (dataRef.current && Date.now() - lastPollRef.current < 60_000) return;
      inFlightRef.current = true;
      try {
        const res = await fetch(
          `/api/price-history?pda=${encodeURIComponent(pda)}&name=${encodeURIComponent(name)}`,
        );
        if (res.status === 404) {
          permanentFailRef.current = true;
          if (!cancelled) setFailed(true);
          return;
        }
        if (!res.ok) throw new Error(`price history ${res.status}`);
        const json = (await res.json()) as HistoryResponse;
        if (!Array.isArray(json.points) || json.points.length === 0) {
          throw new Error("price history: no points");
        }
        if (cancelled) return;
        lastPollRef.current = Date.now();
        if (dataRef.current) {
          // History already drawn: move the current-price dot only.
          setLivePrice(json.live.price);
        } else {
          dataRef.current = json;
          setData(json);
          setLivePrice(json.live.price);
        }
      } catch {
        // Transient failure (rate limit, 502, network): do not give up.
        // The interval below retries every 5s, so a failed first load
        // recovers instead of hiding the chart for the whole session.
      } finally {
        inFlightRef.current = false;
      }
    };
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 5_000);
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
