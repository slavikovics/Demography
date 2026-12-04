import React, { memo, useMemo, useState } from 'react';

const MODEL_COLORS = {
  historical: '#1e3a8a',
  prophet: '#0ea5e9',
  linear: '#f59e0b',
  exponential: '#10b981',
};

const COMPARE_PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#9333ea'];
const PAD = { top: 14, right: 16, bottom: 26, left: 48 };

function formatCompact(val, isRelative, valueSuffix = '') {
  if (val === null || val === undefined) return '—';
  if (isRelative || valueSuffix === '%') return `${val.toFixed(1)}%`;
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 1_000) return `${Math.round(val / 1_000)}k`;
  if (Math.abs(val) < 100 && !Number.isInteger(val)) return val.toFixed(1);
  return String(Math.round(val));
}

function formatLegendVal(pt, isRelative, valueSuffix = '') {
  if (!pt) return '—';
  if (isRelative) return `${pt.value.toFixed(1)}%`;
  if (valueSuffix === '%') return `${pt.value.toFixed(1)}%`;
  const numStr = Math.abs(pt.value) < 100 && !Number.isInteger(pt.value)
    ? pt.value.toFixed(1)
    : Math.round(pt.value).toLocaleString();
  return valueSuffix ? `${numStr} ${valueSuffix}` : numStr;
}

const StaticTimeSeriesLayer = memo(function StaticTimeSeriesLayer({
  width,
  height,
  innerH,
  yTicks,
  xTicks,
  zeroY,
  forecastBoundaryX,
  seriesGeometry,
}) {
  return (
    <>
      {yTicks.map((tick, idx) => (
        <g key={idx}>
          <line
            x1={PAD.left}
            x2={width - PAD.right}
            y1={tick.y}
            y2={tick.y}
            stroke="#e2e8f0"
            strokeDasharray="2 3"
          />
          <text
            x={PAD.left - 6}
            y={tick.y + 3}
            textAnchor="end"
            fontSize="9"
            fill="#64748b"
          >
            {tick.label}
          </text>
        </g>
      ))}

      {zeroY !== null && (
        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={zeroY}
          y2={zeroY}
          stroke="#94a3b8"
          strokeWidth="1.1"
        />
      )}

      {forecastBoundaryX !== null && (
        <>
          <rect
            x={forecastBoundaryX}
            y={PAD.top}
            width={Math.max(0, width - PAD.right - forecastBoundaryX)}
            height={innerH}
            fill="#f1f5f9"
            opacity="0.7"
          />
          <line
            x1={forecastBoundaryX}
            x2={forecastBoundaryX}
            y1={PAD.top}
            y2={PAD.top + innerH}
            stroke="#94a3b8"
            strokeDasharray="4 3"
            strokeWidth="1.2"
          />
        </>
      )}

      {seriesGeometry.map((s) => (
        s.bandPath ? <path key={`${s.key}-band`} d={s.bandPath} fill={s.color} opacity="0.16" /> : null
      ))}

      {seriesGeometry.map((s) => (
        <path
          key={s.key}
          d={s.linePath}
          fill="none"
          stroke={s.color}
          strokeWidth={s.isPrimary ? 2.4 : 1.8}
          strokeDasharray={s.dashed ? '5 3' : undefined}
        />
      ))}

      {seriesGeometry.flatMap((series) => series.isolatedPoints.map((point) => (
        <circle key={`${series.key}-${point.year}`} cx={point.cx} cy={point.cy}
          r="2.5" fill={series.color} />
      )))}

      {xTicks.map((tick) => (
        <text
          key={tick.yr}
          x={tick.x}
          y={height - 6}
          textAnchor="middle"
          fontSize="9"
          fill="#64748b"
        >
          {tick.yr}
        </text>
      ))}
    </>
  );
});

const HoverColumnsLayer = memo(function HoverColumnsLayer({ columns, innerH, onHoverYear }) {
  return (
    <>
      {columns.map((col) => (
        <rect
          key={`hover-${col.yr}`}
          x={col.x}
          y={PAD.top}
          width={col.width}
          height={innerH}
          fill="transparent"
          onMouseEnter={() => onHoverYear(col.yr)}
        />
      ))}
    </>
  );
});

function TimeSeriesChart({
  seriesList,
  selectedYear,
  maxHistoricalYear = 2025,
  isRelative = false,
  valueSuffix = '',
  chartLabel,
  hideSelectedYearLabel = false,
  width = 420,
  height = 200,
  t,
}) {
  const [hoveredYear, setHoveredYear] = useState(null);

  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;

  const geometry = useMemo(() => {
    const yearSet = new Set();
    let lo = Infinity;
    let hi = -Infinity;

    const prepared = (seriesList || []).map((s, idx) => {
      const sorted = [...(s.points || [])].sort((a, b) => a.year - b.year);
      const baseVal = sorted.find((p) => p.people > 0)?.people || 1;
      const pts = sorted.map((p) => {
        const y = isRelative ? (p.people / baseVal) * 100 : p.people;
        const yLo = !isRelative && p.people_lower != null ? p.people_lower : null;
        const yHi = !isRelative && p.people_upper != null ? p.people_upper : null;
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

    const allYears = Array.from(yearSet).sort((a, b) => a - b);
    if (allYears.length === 0) return null;

    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = 0;
      hi = 100;
    }
    const span = hi - lo || Math.max(Math.abs(hi) * 0.1, 1);
    const minY = lo < 0 ? lo - span * 0.08 : Math.max(0, lo - span * 0.08);
    const maxY = hi + span * 0.08;
    const minYear = allYears[0];
    const maxYear = allYears[allYears.length - 1];
    const yearSpan = Math.max(1, maxYear - minYear);
    const ySpan = Math.max(1e-6, maxY - minY);

    const xScale = (yr) => PAD.left + ((yr - minYear) / yearSpan) * innerW;
    const yScale = (val) => PAD.top + innerH - ((val - minY) / ySpan) * innerH;

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const val = minY + f * ySpan;
      return { y: yScale(val), label: formatCompact(val, isRelative, valueSuffix) };
    });
    const zeroY = minY < 0 && maxY > 0 ? yScale(0) : null;

    const xTickStep = Math.max(1, Math.ceil(yearSpan / 6));
    const xTicks = allYears
      .filter((yr, i) => i === 0 || i === allYears.length - 1 || (yr - minYear) % xTickStep === 0)
      .map((yr) => ({ yr, x: xScale(yr) }));

    const seriesGeometry = prepared.map((s) => {
      const pointByYear = new Map();
      const linePath = s.points
        .map((p, idx) => {
          const cx = xScale(p.year);
          const cy = yScale(p.value);
          pointByYear.set(p.year, { ...p, cx, cy });
          return `${idx === 0 || p.year - s.points[idx - 1].year > 1 ? 'M' : 'L'}${cx.toFixed(1)},${cy.toFixed(1)}`;
        })
        .join(' ');

      const withBounds = s.points.filter((p) => p.lower !== null && p.upper !== null);
      let bandPath = null;
      if (withBounds.length >= 2) {
        const top = withBounds
          .map((p, i) => `${i === 0 ? 'M' : 'L'}${xScale(p.year).toFixed(1)},${yScale(p.upper).toFixed(1)}`)
          .join(' ');
        const bottom = [...withBounds]
          .reverse()
          .map((p) => `L${xScale(p.year).toFixed(1)},${yScale(p.lower).toFixed(1)}`)
          .join(' ');
        bandPath = `${top} ${bottom} Z`;
      }

      return {
        key: s.key,
        label: s.label,
        color: s.color,
        isPrimary: s.isPrimary,
        dashed: s.dashed,
        linePath,
        bandPath,
        pointByYear,
        isolatedPoints: [...pointByYear.values()].filter((point) =>
          !pointByYear.has(point.year - 1) && !pointByYear.has(point.year + 1)),
      };
    });

    const colW = innerW / Math.max(1, allYears.length);
    const hoverColumns = allYears.map((yr) => ({
      yr,
      x: xScale(yr) - colW / 2,
      width: colW,
    }));

    const forecastBoundaryX =
      maxHistoricalYear >= minYear && maxHistoricalYear < maxYear
        ? xScale(maxHistoricalYear)
        : null;

    return {
      minYear,
      maxYear,
      xScale,
      yTicks,
      xTicks,
      zeroY,
      seriesGeometry,
      hoverColumns,
      forecastBoundaryX,
    };
  }, [seriesList, isRelative, valueSuffix, innerW, innerH, maxHistoricalYear]);

  if (!geometry) {
    return <div className="empty-note">{t('panel.trendEmpty')}</div>;
  }

  const activeYear = hoveredYear ?? selectedYear;
  const activeX =
    activeYear >= geometry.minYear && activeYear <= geometry.maxYear
      ? geometry.xScale(activeYear)
      : null;

  return (
    <div className="timeseries-chart-wrapper">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="timeseries-svg"
        role="img"
        aria-label={chartLabel ?? t('panel.populationDynamics')}
        onMouseLeave={() => setHoveredYear(null)}
      >
        <StaticTimeSeriesLayer
          width={width}
          height={height}
          innerH={innerH}
          yTicks={geometry.yTicks}
          xTicks={geometry.xTicks}
          zeroY={geometry.zeroY}
          forecastBoundaryX={geometry.forecastBoundaryX}
          seriesGeometry={geometry.seriesGeometry}
        />

        {activeX !== null && (
          <line
            x1={activeX}
            x2={activeX}
            y1={PAD.top}
            y2={PAD.top + innerH}
            stroke="#334155"
            strokeWidth="1"
            strokeDasharray="2 2"
            opacity="0.6"
          />
        )}

        {geometry.seriesGeometry.map((s) => {
          const pt = s.pointByYear.get(activeYear);
          if (!pt) return null;
          return (
            <circle
              key={`${s.key}-dot`}
              cx={pt.cx}
              cy={pt.cy}
              r="3.5"
              fill={s.color}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          );
        })}

        <HoverColumnsLayer
          columns={geometry.hoverColumns}
          innerH={innerH}
          onHoverYear={setHoveredYear}
        />
      </svg>

      <div className="chart-legend">
        {(!hideSelectedYearLabel || hoveredYear != null) && (
          <span className="chart-active-year">{activeYear}:</span>
        )}
        {geometry.seriesGeometry.map((s) => {
          const pt = s.pointByYear.get(activeYear);
          const valText = formatLegendVal(pt, isRelative, valueSuffix);
          return (
            <span key={s.key} className="chart-legend-item">
              <span className="chart-legend-swatch" style={{ backgroundColor: s.color }} />
              <span>{s.label || t(`model.${s.key}`)}:</span>
              <strong>{valText}</strong>
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default memo(TimeSeriesChart);
