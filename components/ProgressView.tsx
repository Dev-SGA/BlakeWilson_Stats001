"use client";

import { useId, useState } from "react";
import { formatCount, progressMetrics, type MatchStats, type ProgressMetric } from "@/lib/stats";

type Focus = "volume" | "rate";
type Pt = [number, number];

const COLORS: Record<Focus, string> = { volume: "#5aa2e0", rate: "#3fb56b" };
const PHASE_LABEL = { "build-up": "Build-Up", defensive: "Defensive Phase" } as const;
const NICE_STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200, 250, 500, 1000];
const INK = "#04141f";

/** Base chart width; grows when there are too many matches to fit comfortably. */
const BASE_W = 900;
const COL_MIN = 52;
const H = 330;
const TICKS = 4;

/** Axis maximum with TICKS evenly spaced "round" gridlines. */
function niceScale(max: number): { top: number; step: number } {
  const target = Math.max(max, 1) * 1.12;
  const step = NICE_STEPS.find((candidate) => candidate * TICKS >= target) ?? Math.ceil(target / TICKS);
  return { top: step * TICKS, step };
}

function pctLabel(value: number): string {
  return `${Math.round(value)}%`;
}

function countLabel(value: number): string {
  return formatCount(Math.round(value * 10) / 10);
}

/** Monotone cubic curve (Fritsch–Carlson): smooth, but never overshoots the recorded values. */
function smoothPath(pts: Pt[]): string {
  if (pts.length < 3) return pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ");
  const n = pts.length;
  const dx = pts.slice(0, -1).map((p, i) => pts[i + 1][0] - p[0]);
  const slope = pts.slice(0, -1).map((p, i) => (pts[i + 1][1] - p[1]) / dx[i]);
  const m = pts.map((_, i) =>
    i === 0 ? slope[0] : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2,
  );
  for (let i = 0; i < n - 1; i += 1) {
    if (slope[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i];
    const b = m[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < n - 1; i += 1) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    d += ` C${x0 + dx[i] / 3} ${y0 + (m[i] * dx[i]) / 3} ${x1 - dx[i] / 3} ${y1 - (m[i + 1] * dx[i]) / 3} ${x1} ${y1}`;
  }
  return d;
}

/** Average and best match of a series. */
function seriesStats(values: number[]) {
  const n = values.length;
  const avg = n > 0 ? values.reduce((sum, value) => sum + value, 0) / n : 0;
  const best = values.indexOf(Math.max(...values));
  return { avg, best };
}

function Delta({ value, unit, tone }: { value: number; unit: string; tone: "neutral" | "rate" }) {
  const rounded = Math.round(value * 10) / 10;
  const direction = rounded === 0 ? "flat" : rounded > 0 ? "up" : "down";
  const arrow = direction === "up" ? "▲" : direction === "down" ? "▼" : "■";
  const sign = rounded > 0 ? "+" : "";
  const toneClass = tone === "rate" && direction !== "flat" ? ` prog-delta--${direction}` : "";
  return (
    <span className={`prog-delta${toneClass}`}>
      <span aria-hidden="true">{arrow}</span> {sign}
      {formatCount(rounded)}
      {unit}
    </span>
  );
}

function TrendChart({ metric, focus }: { metric: ProgressMetric; focus: Focus }) {
  const uid = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);

  const { points } = metric;
  const count = points.length;
  const hasRate = metric.rateLabel != null;
  const emphasized: Focus = hasRate ? focus : "volume";
  const W = Math.max(BASE_W, count * COL_MIN + 90);

  const margin = { top: 24, right: hasRate ? 42 : 12, bottom: 56, left: 36 };
  const innerW = W - margin.left - margin.right;
  const innerH = H - margin.top - margin.bottom;
  const baseY = margin.top + innerH;
  const padX = count > 1 ? Math.min(22, innerW / (count * 2)) : 0;
  const colW = count > 1 ? (innerW - 2 * padX) / (count - 1) : innerW;

  const { top: volumeTop, step } = niceScale(Math.max(...points.map((point) => point.volume)));
  const xAt = (index: number) =>
    count === 1 ? margin.left + innerW / 2 : margin.left + padX + (index * (innerW - 2 * padX)) / (count - 1);
  const yVolume = (value: number) => margin.top + innerH * (1 - value / volumeTop);
  const yRate = (value: number) => margin.top + innerH * (1 - value / 100);

  const series = [
    { key: "volume" as const, values: points.map((point) => point.volume), y: yVolume, format: countLabel },
    ...(hasRate
      ? [{ key: "rate" as const, values: points.map((point) => point.rate ?? 0), y: yRate, format: pctLabel }]
      : []),
  ];
  const strongSeries = series.find((s) => s.key === emphasized) ?? series[0];
  const drawOrder = [...series].sort((a, b) => Number(a.key === emphasized) - Number(b.key === emphasized));
  const avg = strongSeries.values.reduce((sum, value) => sum + value, 0) / Math.max(count, 1);
  const avgY = strongSeries.y(avg);
  const strongColor = COLORS[emphasized];
  /** Pick the gap (and small vertical offset) where the AVG pill sits clear of every curve and value label. */
  const avgSpot = (() => {
    if (count < 2) return { x: margin.left + 33, y: avgY };
    let best = { x: (xAt(0) + xAt(1)) / 2, y: avgY, score: -Infinity };
    for (let i = 0; i < count - 1; i += 1) {
      for (const offset of [0, 14, -14, 26]) {
        const pillY = avgY + offset;
        if (pillY < margin.top + 8 || pillY > baseY - 8) continue;
        const clearance = Math.min(
          ...series.flatMap((s) => {
            const a = s.y(s.values[i]) - pillY;
            const b = s.y(s.values[i + 1]) - pillY;
            if (a * b <= 0) return [0];
            const labels = s.key === emphasized ? [Math.abs(a - 19), Math.abs(b - 19)] : [];
            return [Math.abs(a), Math.abs(b), ...labels];
          }),
        );
        const score = Math.min(clearance, 24) - (offset === 0 ? 0 : 3);
        if (score > best.score) best = { x: (xAt(i) + xAt(i + 1)) / 2, y: pillY, score };
      }
    }
    return best;
  })();

  const eventSpans = points.reduce<{ event: string; from: number; to: number }[]>((spans, point, index) => {
    if (!point.event) return spans;
    const last = spans[spans.length - 1];
    if (last && last.event === point.event && last.to === index - 1) last.to = index;
    else spans.push({ event: point.event, from: index, to: index });
    return spans;
  }, []);

  const hovered = hover != null ? points[hover] : null;
  const tipFlip = hover != null && xAt(hover) > W * 0.55;

  return (
    <div className={`prog-chart${W > BASE_W ? " prog-chart--scroll" : ""}`}>
      <div className="prog-chart__inner" style={W > BASE_W ? { minWidth: W } : undefined}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="prog-chart__svg"
        role="img"
        aria-label={`${metric.title} by match`}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`${uid}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COLORS[s.key]} stopOpacity={0.34} />
              <stop offset="70%" stopColor={COLORS[s.key]} stopOpacity={0.06} />
              <stop offset="100%" stopColor={COLORS[s.key]} stopOpacity={0} />
            </linearGradient>
          ))}
          <linearGradient id={`${uid}-event`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e0a82e" stopOpacity={0.1} />
            <stop offset="100%" stopColor="#e0a82e" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id={`${uid}-band`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity={0} />
            <stop offset="100%" stopColor="#ffffff" stopOpacity={0.07} />
          </linearGradient>
        </defs>

        {eventSpans.map((span) => {
          const x1 = Math.max(margin.left, xAt(span.from) - colW / 2);
          const x2 = Math.min(W - margin.right, xAt(span.to) + colW / 2);
          return (
            <g key={`${span.event}-${span.from}`} pointerEvents="none">
              <rect x={x1} y={margin.top - 14} width={x2 - x1} height={innerH + 14 + 58} rx={10} fill={`url(#${uid}-event)`} />
              <rect x={x1} y={margin.top - 14} width={x2 - x1} height={1.5} fill="#e0a82e" opacity={0.55} />
              <text x={(x1 + x2) / 2} y={margin.top - 3} textAnchor="middle" className="prog-event" fill="#e0a82e">
                {span.event}
              </text>
            </g>
          );
        })}

        {hover != null ? (
          <rect
            x={Math.max(margin.left, xAt(hover) - colW / 2)}
            y={margin.top}
            width={Math.min(xAt(hover) + colW / 2, W - margin.right) - Math.max(margin.left, xAt(hover) - colW / 2)}
            height={innerH}
            fill={`url(#${uid}-band)`}
          />
        ) : null}

        {Array.from({ length: TICKS + 1 }, (_, tick) => {
          const y = baseY - (innerH / TICKS) * tick;
          return (
            <g key={tick}>
              <line
                x1={margin.left}
                x2={W - margin.right}
                y1={y}
                y2={y}
                stroke="#ffffff"
                strokeOpacity={tick === 0 ? 0.22 : 0.06}
              />
              <text
                x={margin.left - 9}
                y={y}
                dy="0.35em"
                textAnchor="end"
                className="prog-axis"
                fill={COLORS.volume}
                opacity={emphasized === "volume" ? 0.9 : 0.4}
              >
                {formatCount(step * tick)}
              </text>
              {hasRate ? (
                <text
                  x={W - margin.right + 9}
                  y={y}
                  dy="0.35em"
                  textAnchor="start"
                  className="prog-axis"
                  fill={COLORS.rate}
                  opacity={emphasized === "rate" ? 0.9 : 0.4}
                >
                  {tick * 25}%
                </text>
              ) : null}
            </g>
          );
        })}

        <line
          x1={margin.left}
          x2={W - margin.right}
          y1={avgY}
          y2={avgY}
          stroke={strongColor}
          strokeOpacity={0.55}
          strokeDasharray="2 6"
          strokeLinecap="round"
        />

        {hover != null ? (
          <line
            x1={xAt(hover)}
            x2={xAt(hover)}
            y1={margin.top - 6}
            y2={baseY}
            stroke="#ffffff"
            strokeOpacity={0.28}
            strokeDasharray="3 4"
          />
        ) : null}

        {drawOrder.map((s) => {
          const strong = s.key === emphasized;
          const color = COLORS[s.key];
          const pts: Pt[] = s.values.map((value, index) => [xAt(index), s.y(value)]);
          const line = smoothPath(pts);
          const area = `${line} L${pts[pts.length - 1][0]} ${baseY} L${pts[0][0]} ${baseY} Z`;
          return (
            <g key={s.key}>
              {strong ? <path d={area} fill={`url(#${uid}-${s.key})`} /> : null}
              {strong ? (
                <path d={line} fill="none" stroke={color} strokeWidth={9} strokeOpacity={0.14} strokeLinecap="round" />
              ) : null}
              <path
                d={line}
                fill="none"
                stroke={color}
                strokeWidth={strong ? 3 : 1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={strong ? undefined : "4 7"}
                strokeOpacity={strong ? 1 : 0.3}
              />
              {pts.map(([px, py], index) => {
                const isLast = index === count - 1;
                const isHover = hover === index;
                if (!strong) {
                  return (
                    <circle
                      key={index}
                      cx={px}
                      cy={py}
                      r={isHover ? 4.5 : 2.5}
                      fill={INK}
                      stroke={color}
                      strokeOpacity={isHover ? 1 : 0.35}
                      strokeWidth={1.5}
                    />
                  );
                }
                const lit = isLast || isHover;
                const labelBelow = py - 18 < margin.top - 8;
                return (
                  <g key={index}>
                    {lit ? <circle cx={px} cy={py} r={12} fill={color} opacity={0.16} /> : null}
                    <circle
                      cx={px}
                      cy={py}
                      r={isHover ? 6.5 : isLast ? 5.5 : 4.5}
                      fill={lit ? color : INK}
                      stroke={lit ? "#ffffff" : color}
                      strokeWidth={lit ? 2.25 : 2.5}
                    />
                    <text
                      x={px}
                      y={labelBelow ? py + 22 : py - 15}
                      textAnchor="middle"
                      className={`prog-value${lit ? " prog-value--strong" : ""}`}
                      fill={lit ? "#ffffff" : color}
                      stroke={INK}
                      strokeWidth={4}
                      paintOrder="stroke"
                    >
                      {s.format(s.values[index])}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}

        <g transform={`translate(${avgSpot.x - 29} ${avgSpot.y - 8})`}>
          <rect width={58} height={16} rx={8} fill={INK} stroke={strongColor} strokeOpacity={0.45} />
          <text x={29} y={8} dy="0.35em" textAnchor="middle" className="prog-avg" fill={strongColor}>
            AVG {strongSeries.format(avg)}
          </text>
        </g>

        {points.map((point, index) => {
          const cx = xAt(index);
          const active = hover === index;
          return (
            <g key={point.id}>
              <line x1={cx} x2={cx} y1={baseY} y2={baseY + 5} stroke="#ffffff" strokeOpacity={0.25} />
              <circle
                cx={cx}
                cy={baseY + 29}
                r={20}
                fill={active ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.045)"}
                stroke={active ? strongColor : "rgba(255,255,255,0.1)"}
                strokeWidth={active ? 1.5 : 1}
              />
              {point.logo ? (
                <image
                  href={point.logo}
                  x={cx - 13}
                  y={baseY + 16}
                  width={26}
                  height={26}
                  preserveAspectRatio="xMidYMid meet"
                  opacity={hover == null || active ? 1 : 0.5}
                />
              ) : null}
              {point.minutes != null && point.minutes < 90 ? (
                <text
                  x={cx + 15}
                  y={baseY + 15}
                  textAnchor="middle"
                  className="prog-minutes"
                  fill="#e0a82e"
                  opacity={hover == null || active ? 1 : 0.5}
                >
                  *
                </text>
              ) : null}
              <rect
                data-hit=""
                x={cx - colW / 2}
                y={margin.top - 10}
                width={colW}
                height={H - margin.top + 10}
                fill="transparent"
                onPointerEnter={() => setHover(index)}
                onPointerDown={() => setHover(index)}
              >
                <title>{point.label}</title>
              </rect>
            </g>
          );
        })}
      </svg>

      {hovered && hover != null ? (
        <div
          className={`prog-tip${tipFlip ? " prog-tip--flip" : ""}`}
          style={{ left: `${(xAt(hover) / W) * 100}%` }}
          role="status"
        >
          <div className="prog-tip__head">
            {hovered.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={hovered.logo} alt="" className="prog-tip__logo" />
            ) : null}
            <div>
              <p className="prog-tip__title">{hovered.label}</p>
              <p className="prog-tip__sub">
                Match {hover + 1} of {count}
                {hovered.minutes != null && hovered.minutes < 90 ? ` · played ${hovered.minutes}'` : ""}
              </p>
            </div>
          </div>
          {series.map((s) => {
            const value = s.values[hover];
            const diff = value - seriesStats(s.values).avg;
            const tone = Math.abs(diff) < 0.05 ? "flat" : diff > 0 ? "up" : "down";
            return (
              <p key={s.key} className={`prog-tip__row${s.key === emphasized ? " is-strong" : ""}`}>
                <span className="prog-tip__dot" style={{ background: COLORS[s.key] }} />
                {s.key === "volume" ? metric.volumeLabel : metric.rateLabel}
                <strong>{s.format(value)}</strong>
                <span className={`prog-tip__vs prog-tip__vs--${tone}`}>
                  {diff >= 0 ? "+" : "−"}
                  {s.key === "rate" ? `${Math.abs(Math.round(diff))} pts` : countLabel(Math.abs(diff))}
                </span>
              </p>
            );
          })}
          <p className="prog-tip__detail">
            {hovered.rateDetail ? `${hovered.rateDetail} · ` : ""}± vs average
          </p>
        </div>
      ) : null}
      </div>
    </div>
  );
}

function MetricCard({
  metric,
  focus,
  onFocus,
  expanded,
  onToggle,
}: {
  metric: ProgressMetric;
  focus: Focus;
  onFocus: (focus: Focus) => void;
  expanded: boolean;
  onToggle: () => void;
}) {
  const hasRate = metric.rateLabel != null;
  const emphasized: Focus = hasRate ? focus : "volume";
  const isRate = emphasized === "rate";
  const { points } = metric;
  const last = points[points.length - 1];
  const previous = points.length > 1 ? points[points.length - 2] : null;
  const values = points.map((point) => (isRate ? point.rate ?? 0 : point.volume));
  const format = isRate ? pctLabel : countLabel;
  const stats = seriesStats(values);
  const bestPoint = points[stats.best];

  const delta = previous
    ? isRate
      ? { value: Math.round(last.rate ?? 0) - Math.round(previous.rate ?? 0), unit: " pts", tone: "rate" as const }
      : { value: last.volume - previous.volume, unit: "", tone: "neutral" as const }
    : null;
  return (
    <article className={`prog-card prog-card--${metric.phase}${expanded ? " is-open" : ""}`}>
      <header className="prog-card__head">
        <div>
          <p className="prog-card__phase">{PHASE_LABEL[metric.phase]}</p>
          <h3 className="prog-card__title">{metric.title}</h3>
        </div>
        <div className="prog-card__kpi" aria-live="polite">
          <span className="prog-card__kpi-value" style={{ color: COLORS[emphasized] }}>
            {format(values[values.length - 1])}
          </span>
          <span className="prog-card__kpi-meta">
            <span className="prog-card__kpi-label">
              {last.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={last.logo} alt={last.label} title={last.label} className="prog-card__kpi-logo" />
              ) : null}
              Last match
            </span>
            {delta ? <Delta value={delta.value} unit={delta.unit} tone={delta.tone} /> : null}
          </span>
        </div>
      </header>

      <dl className="prog-stats">
        <div className="prog-stat">
          <dt>Average</dt>
          <dd>{format(stats.avg)}</dd>
        </div>
        <div className="prog-stat">
          <dt>Best</dt>
          <dd>
            {format(values[stats.best])}
            {bestPoint?.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={bestPoint.logo} alt={bestPoint.label} title={bestPoint.label} className="prog-stat__logo" />
            ) : null}
          </dd>
        </div>
      </dl>

      <div className="prog-card__bar">
        {hasRate ? (
          <div className="prog-legend" role="group" aria-label={`${metric.title} highlight`}>
            {(["volume", "rate"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`prog-legend__item${emphasized === key ? " is-active" : ""}`}
                aria-pressed={emphasized === key}
                onClick={() => onFocus(key)}
              >
                <span className={`prog-legend__swatch prog-legend__swatch--${key}`} />
                {key === "volume" ? metric.volumeLabel : `${metric.rateLabel} %`}
              </button>
            ))}
          </div>
        ) : (
          <div className="prog-legend">
            <span className="prog-legend__item is-active is-static">
              <span className="prog-legend__swatch prog-legend__swatch--volume" />
              {metric.volumeLabel}
            </span>
          </div>
        )}
        <button
          type="button"
          className="prog-card__toggle"
          aria-expanded={expanded}
          aria-controls={`prog-chart-${metric.id}`}
          onClick={onToggle}
        >
          {expanded ? "Hide chart" : "Show chart"}
          <span className="prog-card__chevron" aria-hidden="true" />
        </button>
      </div>

      {expanded ? (
        <div id={`prog-chart-${metric.id}`}>
          <TrendChart metric={metric} focus={focus} />
        </div>
      ) : null}
    </article>
  );
}

export function ProgressView({ matches, initialFocus = "volume" }: { matches: MatchStats[]; initialFocus?: Focus }) {
  const [focus, setFocus] = useState<Focus>(initialFocus);
  const metrics = progressMetrics(matches);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const allOpen = metrics.length > 0 && metrics.every((metric) => expanded.has(metric.id));
  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className="progress" aria-label="Progress across matches">
      <div className="progress__toolbar">
        <div>
          <h2 className="board__heading">Progress</h2>
          <p className="progress__sub">
            Match-by-match trend · {matches.length} {matches.length === 1 ? "match" : "matches"}
          </p>
        </div>
        <div className="progress__focus" role="group" aria-label="Highlight">
          <span className="progress__focus-label">Highlight</span>
          <div className="match-nav__pills">
            {(["volume", "rate"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`match-nav__pill${focus === key ? " is-active" : ""}`}
                aria-pressed={focus === key}
                onClick={() => setFocus(key)}
              >
                {key === "volume" ? "Volume" : "Rate"}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setExpanded(allOpen ? new Set() : new Set(metrics.map((metric) => metric.id)))}
          >
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        </div>
      </div>

      <div className="progress__grid">
        {metrics.map((metric) => (
          <MetricCard
            key={metric.id}
            metric={metric}
            focus={focus}
            onFocus={setFocus}
            expanded={expanded.has(metric.id)}
            onToggle={() => toggle(metric.id)}
          />
        ))}
      </div>

      <p className="progress__note">
        Volume is the raw count per match; rate is the percentage split (success rate or share of the total).
        The dotted line marks the average of the highlighted series. Only metrics recorded in every match are
        shown. <span className="progress__note-star">*</span> played fewer than 90 minutes.
      </p>
    </section>
  );
}
