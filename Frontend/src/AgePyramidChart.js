import React, { memo, useMemo, useState } from 'react';

const PAD_TOP = 20;
const PAD_BOTTOM = 10;

const StaticPyramidBars = memo(function StaticPyramidBars({
  rows,
  centerLeft,
  centerRight,
  labelW,
  rowH,
  barH,
  maleLabel,
  femaleLabel,
}) {
  return (
    <>
      <text
        x={centerLeft - 6}
        y="11"
        textAnchor="end"
        fontSize="9.5"
        fontWeight="700"
        fill="#2563eb"
      >
        {maleLabel}
      </text>
      <text
        x={centerRight + 6}
        y="11"
        textAnchor="start"
        fontSize="9.5"
        fontWeight="700"
        fill="#db2777"
      >
        {femaleLabel}
      </text>

      {rows.map((row) => (
        <g key={row.key}>
          <rect
            x={row.mX}
            y={row.barY}
            width={row.mW}
            height={barH}
            fill="#3b82f6"
            rx="2"
          />
          <text
            x={centerLeft + labelW / 2}
            y={row.y + rowH / 2 + 3}
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="600"
            fill="#334155"
          >
            {row.label}
          </text>
          <rect
            x={centerRight}
            y={row.barY}
            width={row.fW}
            height={barH}
            fill="#ec4899"
            rx="2"
          />
        </g>
      ))}
    </>
  );
});

const PyramidHitTargets = memo(function PyramidHitTargets({ rows, width, rowH, onHoverIdx }) {
  return (
    <>
      {rows.map((row, idx) => (
        <rect
          key={`hit-${row.key}`}
          x={0}
          y={row.y - 1}
          width={width}
          height={rowH}
          fill="transparent"
          style={{ cursor: 'pointer' }}
          onMouseEnter={() => onHoverIdx(idx)}
        />
      ))}
    </>
  );
});

/**
 * Horizontal two-sided SVG population pyramid (Males left, Females right).
 * Expects cohorts ordered from youngest (0-4) to oldest (80+).
 */
function AgePyramidChart({ cohorts, t, wide = false }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const geometry = useMemo(() => {
    const ordered = [...(cohorts || [])].reverse();
    if (!ordered.length) return null;

    let maxVal = 1;
    let totalPop = 0;
    ordered.forEach((c) => {
      if (c.males > maxVal) maxVal = c.males;
      if (c.females > maxVal) maxVal = c.females;
      totalPop += c.total || c.males + c.females;
    });

    const rowH = wide ? 17 : 14;
    const barH = wide ? 12 : 10;
    const labelW = wide ? 54 : 42;
    const sideW = wide ? 290 : 165;
    const width = sideW * 2 + labelW;
    const height = PAD_TOP + ordered.length * rowH + PAD_BOTTOM;
    const centerLeft = sideW;
    const centerRight = sideW + labelW;

    const rows = ordered.map((cohort, idx) => {
      const y = PAD_TOP + idx * rowH;
      const mW = Math.max(1, (cohort.males / maxVal) * (sideW - 8));
      const fW = Math.max(1, (cohort.females / maxVal) * (sideW - 8));
      return {
        key: cohort.age_group,
        label: cohort.label,
        y,
        barY: y + (rowH - barH) / 2,
        mX: centerLeft - mW,
        mW,
        fW,
        cohort,
      };
    });

    return {
      rows,
      totalPop,
      rowH,
      barH,
      labelW,
      width,
      height,
      centerLeft,
      centerRight,
    };
  }, [cohorts, wide]);

  if (!geometry) {
    return <div className="empty-note">{t('panel.noBreakdown')}</div>;
  }

  const activeRow = hoveredIdx !== null ? geometry.rows[hoveredIdx] || null : null;
  const active = activeRow?.cohort || null;

  return (
    <div className="pyramid-wrapper">
      <svg
        viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        className="pyramid-svg"
        role="img"
        aria-label={t('panel.agePyramid')}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {activeRow && (
          <rect
            x={0}
            y={activeRow.y - 1}
            width={geometry.width}
            height={geometry.rowH}
            fill="#f1f5f9"
            rx="3"
          />
        )}

        <StaticPyramidBars
          rows={geometry.rows}
          centerLeft={geometry.centerLeft}
          centerRight={geometry.centerRight}
          labelW={geometry.labelW}
          rowH={geometry.rowH}
          barH={geometry.barH}
          maleLabel={t('panel.male')}
          femaleLabel={t('panel.female')}
        />

        {activeRow && (
          <g pointerEvents="none">
            <rect
              x={activeRow.mX}
              y={activeRow.barY}
              width={activeRow.mW}
              height={geometry.barH}
              fill="#1d4ed8"
              rx="2"
            />
            <rect
              x={geometry.centerRight}
              y={activeRow.barY}
              width={activeRow.fW}
              height={geometry.barH}
              fill="#be185d"
              rx="2"
            />
          </g>
        )}

        <PyramidHitTargets
          rows={geometry.rows}
          width={geometry.width}
          rowH={geometry.rowH}
          onHoverIdx={setHoveredIdx}
        />
      </svg>

      <div className="pyramid-readout">
        {active ? (
          <>
            <strong>{active.label}:</strong>{' '}
            <span className="gender-male">
              {t('panel.male')}: {active.males.toLocaleString()}
            </span>{' '}
            ·{' '}
            <span className="gender-female">
              {t('panel.female')}: {active.females.toLocaleString()}
            </span>{' '}
            ({geometry.totalPop > 0 ? (((active.males + active.females) / geometry.totalPop) * 100).toFixed(1) : 0}%)
          </>
        ) : (
          <span>
            {t('panel.total')}: <strong>{geometry.totalPop.toLocaleString()}</strong>
          </span>
        )}
      </div>
    </div>
  );
}

export default memo(AgePyramidChart);
