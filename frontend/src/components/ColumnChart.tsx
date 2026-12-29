/**
 * One-series column chart (SVG). Columns grow from a zero baseline (negative values go below it),
 * ≤24px wide with a 4px rounded data end, recessive grid, an optional dashed reference line with its
 * name and value, a hover/focus tooltip per column, and a table view with the same numbers.
 * One series → no legend; the title names it. All text uses text colors, never the series color.
 * Optional per-column target (e.g. this week's plan, which depends on the days worked): a dashed tick
 * across each column in the text ink, in the same unit as the column; then a two-item key is shown.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";

export interface ColumnDatum {
  label: string;
  value: number;
  /** Per-column target in the same unit (drawn as a dashed tick). */
  target?: number;
}

interface Props {
  title: string;
  data: ColumnDatum[];
  format: (n: number) => string;
  /** e.g. the planned units per week */
  reference?: { label: string; value: number };
  /** Name of the label column in the table view, e.g. "Month". */
  labelHeader: string;
  valueHeader: string;
  /** Name of the per-column target, e.g. "Plan for the week (units)"; shows the key and a table column. */
  targetLabel?: string;
  height?: number;
  testId?: string;
}

const SERIES = "#257de0"; // validated on the white card surface (dataviz palette slot 1)
const GRID = "rgba(17,17,17,0.10)";
const TEXT2 = "#555555";

function niceStep(range: number) {
  const raw = range / 4;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

/** Short tick text: 1,20,000 -> 1.2L (lakh), 25,000 -> 25K. */
function compact(n: number, units: { lakh: string; thousand: string }) {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 100000) return `${sign}${+(a / 100000).toFixed(1)}${units.lakh}`;
  if (a >= 1000) return `${sign}${+(a / 1000).toFixed(1)}${units.thousand}`;
  return `${sign}${Math.round(a)}`;
}

export function ColumnChart({ title, data, format, reference, labelHeader, valueHeader, targetLabel, height = 220, testId }: Props) {
  const { t } = useI18n();
  const units = { lakh: t("chart.lakh"), thousand: t("chart.thousand") };
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  // drawn at its real pixel width, so text stays readable on a phone (no viewBox shrinking)
  const box = useRef<HTMLDivElement | null>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pad = { l: 52, r: 8, t: 18, b: 30 };
  const plotW = W - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;

  const { min, max, ticks } = useMemo(() => {
    const vals = [...data.map((d) => d.value), ...data.flatMap((d) => (d.target === undefined ? [] : [d.target])), 0, ...(reference ? [reference.value] : [])];
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (lo === hi) hi = lo + 1;
    const step = niceStep(hi - lo);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    const ts: number[] = [];
    for (let v = lo; v <= hi + step / 2; v += step) ts.push(Math.round(v));
    return { min: lo, max: hi, ticks: ts };
  }, [data, reference]);

  const y = (v: number) => pad.t + ((max - v) / (max - min)) * plotH;
  const band = plotW / Math.max(1, data.length);
  const barW = Math.min(24, band * 0.6);
  const zero = y(0);

  const bar = (v: number, i: number) => {
    const x = pad.l + band * i + (band - barW) / 2;
    const top = Math.min(y(v), zero);
    const h = Math.max(1, Math.abs(y(v) - zero));
    const r = Math.min(4, h, barW / 2);
    // rounded only at the data end; square at the baseline
    const up = v >= 0;
    const path = up
      ? `M${x},${zero} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${zero} Z`
      : `M${x},${zero} V${zero + h - r} Q${x},${zero + h} ${x + r},${zero + h} H${x + barW - r} Q${x + barW},${zero + h} ${x + barW},${zero + h - r} V${zero} Z`;
    return { x, path };
  };

  const tip = active === null ? null : data[active];
  const tipX = active === null ? 0 : ((pad.l + band * active + band / 2) / W) * 100;

  return (
    <figure data-testid={testId} className="w-full">
      <figcaption className="mb-1 font-bold">{title}</figcaption>
      {targetLabel && (
        <p className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="chart-key">
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: SERIES }} />
            {valueHeader}
          </span>
          <span className="inline-flex items-center gap-1">
            <svg aria-hidden width="18" height="6">
              <line x1="0" x2="18" y1="3" y2="3" stroke="#111111" strokeWidth="2" strokeDasharray="4 3" />
            </svg>
            {targetLabel}
          </span>
        </p>
      )}
      <div className="relative" ref={box}>
        <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block max-w-full" role="img" aria-labelledby={`${id}-desc`}>
          <desc id={`${id}-desc`}>{`${title}: ${data.map((d) => `${d.label} ${format(d.value)}`).join(", ")}`}</desc>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "rgba(17,17,17,0.45)" : GRID} strokeWidth={1} />
              <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill={TEXT2}>
                {compact(v, units)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const b = bar(d.value, i);
            return (
              <g
                key={d.label}
                tabIndex={0}
                role="button"
                aria-label={`${d.label}: ${format(d.value)}${d.target !== undefined && targetLabel ? `, ${targetLabel}: ${format(d.target)}` : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="outline-none"
              >
                {/* hit target larger than the mark */}
                <rect x={pad.l + band * i} y={pad.t} width={band} height={plotH} fill="transparent" />
                <path d={b.path} fill={SERIES} opacity={active === null || active === i ? 1 : 0.55} />
                {d.target !== undefined && (
                  <line
                    data-testid="target-tick"
                    x1={pad.l + band * i + band * 0.12}
                    x2={pad.l + band * (i + 1) - band * 0.12}
                    y1={y(d.target)}
                    y2={y(d.target)}
                    stroke="#111111"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />
                )}
                {(band >= 30 || i % 2 === 0) && (
                  <text x={pad.l + band * i + band / 2} y={height - 10} textAnchor="middle" fontSize={12} fill={TEXT2}>
                    {d.label}
                  </text>
                )}
              </g>
            );
          })}
          {reference && (
            <g pointerEvents="none">
              <line x1={pad.l} x2={W - pad.r} y1={y(reference.value)} y2={y(reference.value)} stroke={TEXT2} strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={W - pad.r} y={y(reference.value) - 5} textAnchor="end" fontSize={12} fill="#111111">
                {`${reference.label}: ${format(reference.value)}`}
              </text>
            </g>
          )}
        </svg>
        {tip && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border border-ink/20 bg-white px-2 py-1 text-sm shadow"
            style={{ left: `${Math.min(88, Math.max(12, tipX))}%` }}
          >
            <span className="font-semibold">{tip.label}</span>: {format(tip.value)}
            {tip.target !== undefined && targetLabel && <span>{` · ${targetLabel}: ${format(tip.target)}`}</span>}
          </div>
        )}
      </div>
      <details className="mt-1 text-sm">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold text-brand">{t("chart.table")}</summary>
        <table className="w-full text-left">
          <thead>
            <tr>
              <th className="py-1">{labelHeader}</th>
              <th className="py-1 text-right">{valueHeader}</th>
              {targetLabel && <th className="py-1 text-right">{targetLabel}</th>}
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label} className="border-t border-ink/10">
                <td className="py-1">{d.label}</td>
                <td className="py-1 text-right tabular-nums">{format(d.value)}</td>
                {targetLabel && <td className="py-1 text-right tabular-nums">{d.target === undefined ? "" : format(d.target)}</td>}
              </tr>
            ))}
            {reference && (
              <tr className="border-t border-ink/10">
                <td className="py-1">{reference.label}</td>
                <td className="py-1 text-right tabular-nums">{format(reference.value)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
