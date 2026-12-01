import React, { useMemo, useState } from "react";
import { getModelLabel } from "./i18n/translations";

const MODEL_COLORS = {
  historical: "#1e3a8a",
  prophet: "#0ea5e9",
  linear: "#f59e0b",
  exponential: "#10b981",
};

const COMPARE_PALETTE = ["#2563eb", "#dc2626", "#16a34a", "#9333ea"];

function formatCompact(val, isRelative) {
  if (val === null || val === undefined) return "—";
  if (isRelative) return `${val.toFixed(1)}%`;
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 1_000) return `${Math.round(val / 1_000)}k`;
  return String(Math.round(val));
}

/**
 * Clean responsive SVG line chart supporting:
 * 1) Single-territory historical + selected model (or all models) + confidence band
 * 2) Multi-territory comparison (absolute or indexed to base year = 100%)
 */
export default function TimeSeriesChart({
  seriesList,
  selectedYear,
  maxHistoricalYear = 2024,
  isRelative = false,
  t,
}) {
  const [hoveredYear, setHoveredYear] = useState(null);

  const width = 420;
  const height = 210;
  const pad = { top: 16, right: 16, bottom: 28, left: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const { allYears, minY, maxY, normalizedSeries } = useMemo(() => {
    const yearSet = new Set();
    let lo = Infinity;
    let hi = -Infinity;

    const prepared = (seriesList || []).map((s, idx) => {
      const sorted = [...(s.points || [])].sort((a, b) => a.year - b.year);
      const baseVal = sorted.find((p) => p.people > 0)?.people || 1;
      const pts = sorted.map((p) => {
        const y = isRelative ? (p.people / baseVal) * 100 : p.people;
        const yLo =
          !isRelative && p.people_lower != null ? p.people_lower : null;
        const yHi =
          !isRelative && p.people_upper != null ? p.people_upper : null;
        yearSet.add(p.year);
        if (y < lo) lo = y;
        if (y > hi) hi = y;
        if (yLo !== null && yLo < lo) lo = yLo;
        if (yHi !== null && yHi > hi) hi = yHi;
        return { ...p, value: y, lower: yLo, upper: yHi };
      });
      return {
        ...s,
        color:
          s.color ||
          MODEL_COLORS[s.key] ||
          COMPARE_PALETTE[idx % COMPARE_PALETTE.length],
        points: pts,
      };
    });

    const years = Array.from(yearSet).sort((a, b) => a - b);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = 0;
      hi = 100;
    }
    const span = hi - lo || Math.max(Math.abs(hi) * 0.1, 1);
    return {
      allYears: years,
      minY: Math.max(0, lo - span * 0.08),
      maxY: hi + span * 0.08,
      normalizedSeries: prepared,
    };
  }, [seriesList, isRelative]);

  if (allYears.length === 0) {
    return <div className="chart-empty">{t.noData}</div>;
  }

  const minYear = allYears[0];
  const maxYear = allYears[allYears.length - 1];
  const yearSpan = Math.max(1, maxYear - minYear);
  const ySpan = Math.max(1e-6, maxY - minY);

  const xScale = (yr) => pad.left + ((yr - minYear) / yearSpan) * innerW;
  const yScale = (val) => pad.top + innerH - ((val - minY) / ySpan) * innerH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minY + f * ySpan);
  const xTickStep = Math.max(1, Math.ceil(yearSpan / 6));
  const xTicks = allYears.filter(
    (yr, i) => i === 0 || i === allYears.length - 1 || (yr - minYear) % xTickStep === 0
  );

  const buildPath = (pts) =>
    pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${xScale(p.year).toFixed(1)},${yScale(p.value).toFixed(1)}`)
      .join(" ");

  const buildBandPath = (pts) => {
    const withBounds = pts.filter((p) => p.lower !== null && p.upper !== null);
    if (withBounds.length < 2) return null;
    const top = withBounds
      .map((p, i) => `${i === 0 ? "M" : "L"}${xScale(p.year).toFixed(1)},${yScale(p.upper).toFixed(1)}`)
      .join(" ");
    const bottom = [...withBounds]
      .reverse()
      .map((p) => `L${xScale(p.year).toFixed(1)},${yScale(p.lower).toFixed(1)}`)
      .join(" ");
    return `${top} ${bottom} Z`;
  };

  const activeYear = hoveredYear ?? selectedYear;
  const forecastBoundaryX =
    maxHistoricalYear >= minYear && maxHistoricalYear < maxYear
      ? xScale(maxHistoricalYear)
      : null;

  return (
    <div className="timeseries-chart-wrapper">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="timeseries-svg"
        role="img"
        aria-label={t.dynamicsTitle}
        onMouseLeave={() => setHoveredYear(null)}
      >
        {/* Horizontal grid lines */}
        {yTicks.map((tick, idx) => {
          const y = yScale(tick);
          return (
            <g key={idx}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray="2 3"
              />
              <text
                x={pad.left - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill="#64748b"
              >
                {formatCompact(tick, isRelative)}
              </text>
            </g>
          );
        })}

        {/* Forecast background shading */}
        {forecastBoundaryX !== null && (
          <>
            <rect
              x={forecastBoundaryX}
              y={pad.top}
              width={Math.max(0, width - pad.right - forecastBoundaryX)}
              height={innerH}
              fill="#f1f5f9"
              opacity="0.7"
            />
            <line
              x1={forecastBoundaryX}
              x2={forecastBoundaryX}
              y1={pad.top}
              y2={pad.top + innerH}
              stroke="#94a3b8"
              strokeDasharray="4 3"
              strokeWidth="1.2"
            />
          </>
        )}

        {/* Confidence bands */}
        {normalizedSeries.map((s) => {
          const band = buildBandPath(s.points);
          if (!band) return null;
          return (
            <path
              key={`${s.key}-band`}
              d={band}
              fill={s.color}
              opacity="0.16"
            />
          );
        })}

        {/* Lines */}
        {normalizedSeries.map((s) => (
          <path
            key={s.key}
            d={buildPath(s.points)}
            fill="none"
            stroke={s.color}
            strokeWidth={s.isPrimary ? 2.4 : 1.8}
            strokeDasharray={s.dashed ? "5 3" : undefined}
          />
        ))}

        {/* Active / selected year vertical indicator */}
        {activeYear >= minYear && activeYear <= maxYear && (
          <line
            x1={xScale(activeYear)}
            x2={xScale(activeYear)}
            y1={pad.top}
            y2={pad.top + innerH}
            stroke="#334155"
            strokeWidth="1"
            strokeDasharray="2 2"
            opacity="0.6"
          />
        )}

        {/* Active year points */}
        {normalizedSeries.map((s) => {
          const pt = s.points.find((p) => p.year === activeYear);
          if (!pt) return null;
          return (
            <circle
              key={`${s.key}-dot`}
              cx={xScale(pt.year)}
              cy={yScale(pt.value)}
              r="3.5"
              fill={s.color}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          );
        })}

        {/* X axis ticks */}
        {xTicks.map((yr) => (
          <text
            key={yr}
            x={xScale(yr)}
            y={height - 6}
            textAnchor="middle"
            fontSize="9"
            fill="#64748b"
          >
            {yr}
          </text>
        ))}

        {/* Invisible hover columns for smooth year inspection */}
        {allYears.map((yr) => {
          const colW = innerW / Math.max(1, allYears.length);
          return (
            <rect
              key={`hover-${yr}`}
              x={xScale(yr) - colW / 2}
              y={pad.top}
              width={colW}
              height={innerH}
              fill="transparent"
              onMouseEnter={() => setHoveredYear(yr)}
            />
          );
        })}
      </svg>

      {/* Legend & readout for active year */}
      <div className="chart-legend">
        <span className="chart-active-year">{activeYear}:</span>
        {normalizedSeries.map((s) => {
          const pt = s.points.find((p) => p.year === activeYear);
          const valText = pt
            ? isRelative
              ? `${pt.value.toFixed(1)}%`
              : pt.people.toLocaleString()
            : "—";
          return (
            <span key={s.key} className="chart-legend-item">
              <span
                className="chart-legend-swatch"
                style={{ backgroundColor: s.color }}
              />
              <span className="chart-legend-label">
                {s.label || getModelLabel(s.key, t)}:
              </span>
              <strong>{valText}</strong>
            </span>
          );
        })}
      </div>
    </div>
  );
}
