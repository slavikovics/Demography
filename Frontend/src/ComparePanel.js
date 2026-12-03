import { useEffect, useMemo, useState } from 'react';
import AgePyramidChart from './AgePyramidChart';
import TimeSeriesChart from './TimeSeriesChart';
import { apiUrl, LAST_HISTORICAL_POPULATION_YEAR } from './config';
import { formatNumber, formatSigned } from './format';
import { useFetchJson } from './hooks';
import './ComparePanel.css';

export const COMPARE_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea'];
export const MAX_COMPARE = 4;

export function buildDistrictNameMap(geoJson, language) {
  const map = new Map();
  (geoJson?.features || []).forEach((feat) => {
    const props = feat.properties || {};
    if (props.regionId) {
      const label = language === 'russian' && props.shapeNameRu
        ? props.shapeNameRu
        : (props.shapeName || props.shapeNameRu || String(props.regionId));
      map.set(props.regionId, label);
    }
  });
  return map;
}

export function CompareBar({
  t,
  compareIds,
  nameById,
  onRemove,
  onClear,
  onOpen,
}) {
  if (!compareIds.length) return null;

  return (
    <div className="compare-bar" role="region" aria-label={t('compare.title')}>
      <div className="compare-bar__chips">
        {compareIds.map((id, idx) => (
          <span key={id} className="compare-chip">
            <span
              className="compare-chip__dot"
              style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
            />
            <span className="compare-chip__label">{nameById.get(id) || id}</span>
            <button
              type="button"
              className="compare-chip__remove"
              onClick={() => onRemove(id)}
              aria-label={t('compare.remove')}
            >
              ×
            </button>
          </span>
        ))}
        {compareIds.length < 2 && (
          <span className="compare-bar__hint">{t('compare.needTwo')}</span>
        )}
      </div>
      <div className="compare-bar__actions">
        <button
          type="button"
          className="compare-btn compare-btn--primary"
          disabled={compareIds.length < 2}
          onClick={onOpen}
        >
          {t('compare.open', { count: compareIds.length })}
        </button>
        <button
          type="button"
          className="compare-btn compare-btn--ghost"
          onClick={onClear}
        >
          {t('compare.clear')}
        </button>
      </div>
    </div>
  );
}

export function CompareModal({
  t,
  language,
  isOpen,
  compareIds,
  nameById,
  year,
  maxHistoricalYear = LAST_HISTORICAL_POPULATION_YEAR,
  model,
  onRemove,
  onClose,
}) {
  const [isRelative, setIsRelative] = useState(true);
  const [seriesById, setSeriesById] = useState({});
  const [demoById, setDemoById] = useState({});
  const [loading, setLoading] = useState(false);

  const summaryUrl = isOpen && compareIds.length >= 2
    ? `${apiUrl}/map/summary/?year=${year}&model=${model}&level=district`
    : null;
  const summary = useFetchJson(summaryUrl);

  const idsKey = compareIds.join(',');

  useEffect(() => {
    if (!isOpen || compareIds.length === 0) return undefined;
    const controller = new AbortController();
    setLoading(true);

    Promise.all(
      compareIds.map(async (id) => {
        const [tsRes, demoRes] = await Promise.all([
          fetch(`${apiUrl}/population/timeseries/?territory_id=${id}&gender=Total`, {
            signal: controller.signal,
          }),
          fetch(
            `${apiUrl}/population/demographics/?territory_id=${id}&year=${year}&area_type=${encodeURIComponent('By all types')}`,
            { signal: controller.signal }
          ),
        ]);
        const tsJson = tsRes.ok ? await tsRes.json() : [];
        const demoJson = demoRes.ok ? await demoRes.json() : null;
        return [id, tsJson, demoJson];
      })
    )
      .then((results) => {
        const nextSeries = {};
        const nextDemo = {};
        results.forEach(([id, tsJson, demoJson]) => {
          nextSeries[id] = tsJson;
          nextDemo[id] = demoJson;
        });
        setSeriesById(nextSeries);
        setDemoById(nextDemo);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setLoading(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, idsKey, year]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const chartSeries = useMemo(() => (
    compareIds.map((id, idx) => {
      const rows = seriesById[id] || [];
      const hist = rows
        .filter((p) => p.model === 'historical')
        .sort((a, b) => a.year - b.year);
      const forecast = rows
        .filter((p) => p.model === model)
        .sort((a, b) => a.year - b.year);
      const combined = [...hist, ...forecast];
      return {
        key: String(id),
        label: nameById.get(id) || String(id),
        color: COMPARE_COLORS[idx % COMPARE_COLORS.length],
        isPrimary: true,
        dashed: false,
        points: combined,
      };
    }).filter((s) => s.points.length > 0)
  ), [compareIds, seriesById, model, nameById]);

  const summaryById = useMemo(() => {
    const map = new Map();
    (summary.data || []).forEach((row) => map.set(row.id, row));
    return map;
  }, [summary.data]);

  if (!isOpen) return null;

  return (
    <div
      className="compare-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('compare.title')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="compare-modal">
        <header className="compare-modal__header">
          <div>
            <h2 className="compare-modal__title">{t('compare.title')}</h2>
            <p className="compare-modal__sub">
              {t('common.year')}: <strong>{year}</strong> · {t(`model.${model}`)}
            </p>
          </div>
          <button
            type="button"
            className="card-header__close"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="compare-modal__body">
          <div className="compare-bar__chips">
            {compareIds.map((id, idx) => (
              <span key={id} className="compare-chip">
                <span
                  className="compare-chip__dot"
                  style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
                />
                <span className="compare-chip__label">{nameById.get(id) || id}</span>
                {compareIds.length > 2 && (
                  <button
                    type="button"
                    className="compare-chip__remove"
                    onClick={() => onRemove(id)}
                    aria-label={t('compare.remove')}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>

          <section className="compare-section">
            <div className="compare-section__head">
              <h3>{t('panel.populationDynamics')}</h3>
              <div className="area-pills">
                <button
                  type="button"
                  className={`area-pill${isRelative ? ' is-active' : ''}`}
                  onClick={() => setIsRelative(true)}
                >
                  {t('compare.modeIndex')}
                </button>
                <button
                  type="button"
                  className={`area-pill${!isRelative ? ' is-active' : ''}`}
                  onClick={() => setIsRelative(false)}
                >
                  {t('compare.modeAbsolute')}
                </button>
              </div>
            </div>
            {loading && chartSeries.length === 0 ? (
              <div className="skeleton skeleton--chart" />
            ) : (
              <TimeSeriesChart
                seriesList={chartSeries}
                selectedYear={year}
                maxHistoricalYear={maxHistoricalYear}
                isRelative={isRelative}
                t={t}
              />
            )}
          </section>

          <section className="compare-section">
            <h3>{t('compare.metrics', { year })}</h3>
            <div className="compare-table-wrap">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th>{t('table.name')}</th>
                    <th>{t('table.population')}</th>
                    <th>{t('compare.growthPct')}</th>
                    <th>{t('table.urbanShare')}</th>
                    <th>{t('table.overWorkingShare')}</th>
                    <th>{t('table.dependencyRatio')}</th>
                  </tr>
                </thead>
                <tbody>
                  {compareIds.map((id, idx) => {
                    const row = summaryById.get(id);
                    return (
                      <tr key={id}>
                        <td className="compare-table__name">
                          <span
                            className="compare-chip__dot"
                            style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
                          />
                          {nameById.get(id) || id}
                        </td>
                        <td>{row?.people != null ? formatNumber(row.people, language, 0) : '—'}</td>
                        <td>{row?.growth_pct != null ? `${formatSigned(row.growth_pct, language, 2)}%` : '—'}</td>
                        <td>{row?.urban_share != null ? `${row.urban_share}%` : '—'}</td>
                        <td>{row?.over_working_share != null ? `${row.over_working_share}%` : '—'}</td>
                        <td>{row?.dependency_ratio != null ? row.dependency_ratio : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="compare-section">
            <h3>{t('compare.pyramids')}</h3>
            <div className="compare-pyramids-grid">
              {compareIds.map((id, idx) => {
                const demo = demoById[id];
                return (
                  <div key={id} className="compare-pyramid-card">
                    <div className="compare-pyramid-card__head">
                      <span
                        className="compare-chip__dot"
                        style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
                      />
                      <strong>{nameById.get(id) || id}</strong>
                      {demo?.effective_year && (
                        <span className="compare-pyramid-card__yr">{demo.effective_year}</span>
                      )}
                    </div>
                    {demo?.age_pyramid?.length > 0 ? (
                      <AgePyramidChart cohorts={demo.age_pyramid} t={t} />
                    ) : loading ? (
                      <div className="skeleton skeleton--chart" />
                    ) : (
                      <div className="empty-note">{t('panel.noBreakdown')}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
