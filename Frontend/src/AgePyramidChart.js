import React, { useMemo, useState } from 'react';

/**
 * Horizontal two-sided SVG population pyramid (Males left, Females right).
 * Expects cohorts ordered from youngest (0-4) to oldest (80+).
 */
export default function AgePyramidChart({ cohorts, t, wide = false }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const ordered = useMemo(() => [...(cohorts || [])].reverse(), [cohorts]);
  const maxVal = useMemo(() => {
    let m = 1;
    ordered.forEach((c) => {
      if (c.males > m) m = c.males;
      if (c.females > m) m = c.females;
    });
    return m;
  }, [ordered]);

  const totalPop = useMemo(
    () => ordered.reduce((acc, c) => acc + (c.total || c.males + c.females), 0),
    [ordered]
  );

  if (!ordered.length) {
    return <div className="empty-note">{t('panel.noBreakdown')}</div>;
  }

  const rowH = wide ? 17 : 14;
  const barH = wide ? 12 : 10;
  const padTop = 20;
  const padBottom = 10;
  const labelW = wide ? 54 : 42;
  const sideW = wide ? 290 : 165;
  const width = sideW * 2 + labelW;
  const height = padTop + ordered.length * rowH + padBottom;
  const centerLeft = sideW;
  const centerRight = sideW + labelW;

  const active = hoveredIdx !== null ? ordered[hoveredIdx] : null;

  return (
    <div className="pyramid-wrapper">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="pyramid-svg"
        role="img"
        aria-label={t('panel.agePyramid')}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <text
          x={centerLeft - 6}
          y="11"
          textAnchor="end"
          fontSize="9.5"
          fontWeight="700"
          fill="#2563eb"
        >
          {t('panel.male')}
        </text>
        <text
          x={centerRight + 6}
          y="11"
          textAnchor="start"
          fontSize="9.5"
          fontWeight="700"
          fill="#db2777"
        >
          {t('panel.female')}
        </text>

        {ordered.map((cohort, idx) => {
          const y = padTop + idx * rowH;
          const mW = (cohort.males / maxVal) * (sideW - 8);
          const fW = (cohort.females / maxVal) * (sideW - 8);
          const isHovered = hoveredIdx === idx;

          return (
            <g
              key={cohort.age_group}
              onMouseEnter={() => setHoveredIdx(idx)}
              style={{ cursor: 'pointer' }}
            >
              {isHovered && (
                <rect
                  x={0}
                  y={y - 1}
                  width={width}
                  height={rowH}
                  fill="#f1f5f9"
                  rx="3"
                />
              )}
              <rect
                x={centerLeft - mW}
                y={y + (rowH - barH) / 2}
                width={Math.max(1, mW)}
                height={barH}
                fill={isHovered ? '#1d4ed8' : '#3b82f6'}
                rx="2"
              />
              <text
                x={centerLeft + labelW / 2}
                y={y + rowH / 2 + 3}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight={isHovered ? '700' : '600'}
                fill="#334155"
              >
                {cohort.label}
              </text>
              <rect
                x={centerRight}
                y={y + (rowH - barH) / 2}
                width={Math.max(1, fW)}
                height={barH}
                fill={isHovered ? '#be185d' : '#ec4899'}
                rx="2"
              />
            </g>
          );
        })}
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
            ({totalPop > 0 ? (((active.males + active.females) / totalPop) * 100).toFixed(1) : 0}%)
          </>
        ) : (
          <span>
            {t('panel.total')}: <strong>{totalPop.toLocaleString()}</strong>
          </span>
        )}
      </div>
    </div>
  );
}
