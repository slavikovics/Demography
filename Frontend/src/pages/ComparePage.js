import { useEffect, useMemo, useState } from 'react';
import AgePyramidChart from '../AgePyramidChart';
import TimeSeriesChart from '../TimeSeriesChart';
import { COMPARE_COLORS, MAX_COMPARE } from '../ComparePanel';
import {
  apiUrl,
  isDerivedMetric,
  LAST_HISTORICAL_POPULATION_YEAR,
  MAX_YEAR,
  MIN_YEAR,
  POPULATION,
} from '../config';
import { formatNumber, formatSigned, localizeUnit } from '../format';
import { useFetchJson, useIndicatorValues } from '../hooks';
import {
  derivedMetricLabel,
  derivedMetricUnit,
  indicatorName,
  isSigned,
} from '../indicators';
import './FullPage.css';

function computeGrowthSeries(points) {
  const out = [];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    if (prev.people > 0 && curr.year === prev.year + 1) {
      out.push({
        year: curr.year,
        people: Number((((curr.people - prev.people) / prev.people) * 100).toFixed(2)),
      });
    }
  }
  return out;
}

export default function ComparePage({
  t,
  language,
  compareIds,
  nameById,
  year,
  onYearChange,
  minYear = MIN_YEAR,
  maxYear = MAX_YEAR,
  maxHistoricalYear = LAST_HISTORICAL_POPULATION_YEAR,
  model,
  indicators = [],
  indicator = POPULATION,
  onAdd,
  onRemove,
  onClear,
  onOpenTerritory,
  onBack,
}) {
  const [isRelative, setIsRelative] = useState(true);
  const [seriesById, setSeriesById] = useState({});
  const [indicatorSeriesById, setIndicatorSeriesById] = useState({});
  const [urbanSeriesById, setUrbanSeriesById] = useState({});
  const [demoById, setDemoById] = useState({});
  const [loading, setLoading] = useState(false);

  const derivedMode = isDerivedMetric(indicator);
  const indicatorMeta = !derivedMode ? indicators.find((item) => item.code === indicator) : null;
  const signed = isSigned(indicator);

  const summaryUrl = compareIds.length >= 2
    ? `${apiUrl}/map/summary/?year=${year}&model=${model}&level=district`
    : null;
  const summary = useFetchJson(summaryUrl);
  const extValues = useIndicatorValues(
    !derivedMode && compareIds.length >= 2 ? indicator : null,
    year,
    model
  );

  const metricTitle = derivedMode
    ? derivedMetricLabel(indicator, t)
    : indicatorName(indicatorMeta, language);
  const metricUnit = derivedMode
    ? derivedMetricUnit(indicator, language)
    : localizeUnit(extValues.unit, language);

  // Whether the chart plots the selected indicator directly vs population fallback
  const chartMode = !derivedMode
    ? 'indicator'
    : indicator === 'urban_share'
      ? 'urban_share'
      : indicator === 'growth_pct'
        ? 'growth_pct'
        : 'population';

  const supportsIndexMode =
    chartMode === 'population'
    || (chartMode === 'indicator' && !signed && metricUnit !== '%');
  const effectiveRelative = supportsIndexMode && isRelative;

  const idsKey = compareIds.join(',');

  // Fetch population timeseries & demographics for compared districts
  useEffect(() => {
    if (compareIds.length === 0) {
      setSeriesById({});
      setDemoById({});
      setLoading(false);
      return undefined;
    }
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
  }, [idsKey, year]);

  // Fetch external indicator series or urban/rural series when selected
  useEffect(() => {
    if (compareIds.length === 0) {
      setIndicatorSeriesById({});
      setUrbanSeriesById({});
      return undefined;
    }
    if (chartMode !== 'indicator' && chartMode !== 'urban_share') {
      return undefined;
    }

    const controller = new AbortController();

    if (chartMode === 'urban_share') {
      Promise.all(
        compareIds.map(async (id) => {
          const res = await fetch(
            `${apiUrl}/population/urban_rural_timeseries/?territory_id=${id}`,
            { signal: controller.signal }
          );
          const rows = res.ok ? await res.json() : [];
          return [id, rows];
        })
      )
        .then((results) => {
          const next = {};
          results.forEach(([id, rows]) => { next[id] = rows; });
          setUrbanSeriesById(next);
        })
        .catch(() => {});
    } else {
      Promise.all(
        compareIds.map(async (id) => {
          const base = `${apiUrl}/indicators/${indicator}/series/?territory_id=${id}`;
          const [histRes, fcRes] = await Promise.all([
            fetch(`${base}&model=historical`, { signal: controller.signal }),
            fetch(`${base}&model=${model}`, { signal: controller.signal }),
          ]);
          const hist = histRes.ok ? await histRes.json() : [];
          const fc = fcRes.ok ? await fcRes.json() : [];
          const byYear = new Map();
          hist.forEach((p) => {
            if (p.value !== null && p.value !== undefined) {
              byYear.set(p.year, { year: p.year, people: p.value });
            }
          });
          fc.forEach((p) => {
            if (p.value !== null && p.value !== undefined && !byYear.has(p.year)) {
              byYear.set(p.year, { year: p.year, people: p.value });
            }
          });
          const merged = Array.from(byYear.values()).sort((a, b) => a.year - b.year);
          return [id, merged];
        })
      )
        .then((results) => {
          const next = {};
          results.forEach(([id, rows]) => { next[id] = rows; });
          setIndicatorSeriesById(next);
        })
        .catch(() => {});
    }

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, chartMode, indicator, model]);

  const chartSeries = useMemo(() => (
    compareIds.map((id, idx) => {
      let points = [];
      if (chartMode === 'indicator') {
        points = indicatorSeriesById[id] || [];
      } else if (chartMode === 'urban_share') {
        const rows = urbanSeriesById[id] || [];
        points = rows
          .filter((r) => (r.urban || 0) + (r.rural || 0) > 0)
          .map((r) => ({
            year: r.year,
            people: Number(((r.urban / (r.urban + r.rural)) * 100).toFixed(1)),
          }))
          .sort((a, b) => a.year - b.year);
      } else {
        const rows = seriesById[id] || [];
        const hist = rows
          .filter((p) => p.model === 'historical')
          .sort((a, b) => a.year - b.year);
        const forecast = rows
          .filter((p) => p.model === model)
          .sort((a, b) => a.year - b.year);
        const combined = [...hist, ...forecast];
        points = chartMode === 'growth_pct' ? computeGrowthSeries(combined) : combined;
      }

      return {
        key: String(id),
        label: nameById.get(id) || String(id),
        color: COMPARE_COLORS[idx % COMPARE_COLORS.length],
        isPrimary: true,
        dashed: false,
        points,
      };
    }).filter((s) => s.points.length > 0)
  ), [compareIds, chartMode, indicatorSeriesById, urbanSeriesById, seriesById, model, nameById]);

  const chartTitle = chartMode === 'population'
    ? t('panel.populationDynamics')
    : `${metricTitle}${metricUnit && !metricTitle.includes(metricUnit) ? ` (${metricUnit})` : ''}`;

  const chartValueSuffix = chartMode === 'urban_share' || chartMode === 'growth_pct'
    ? '%'
    : chartMode === 'indicator'
      ? metricUnit
      : '';

  const summaryById = useMemo(() => {
    const map = new Map();
    (summary.data || []).forEach((row) => map.set(row.id, row));
    return map;
  }, [summary.data]);

  const addableDistricts = useMemo(() => {
    const selected = new Set(compareIds);
    return Array.from(nameById.entries())
      .filter(([id]) => !selected.has(id))
      .sort((a, b) => a[1].localeCompare(b[1], language === 'english' ? 'en' : 'ru'));
  }, [nameById, compareIds, language]);

  const yearsList = useMemo(
    () => Array.from({ length: Math.max(1, maxYear - minYear + 1) }, (_, i) => minYear + i),
    [minYear, maxYear]
  );

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  const formatExtVal = (val) => {
    if (val === null || val === undefined) return '—';
    const fn = signed ? formatSigned : formatNumber;
    return `${fn(val, language)}${metricUnit === '%' ? '%' : ''}`;
  };

  return (
    <div className="full-page compare-page">
      <div className="full-page__container">
        <header className="full-page__header">
          <div className="full-page__header-left">
            <button type="button" className="full-page__back-btn" onClick={onBack}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M10 3.5L5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{t('nav.back')}</span>
            </button>
            <div className="full-page__titles">
              <h2 className="full-page__title">{t('compare.title')}</h2>
              <div className="full-page__meta">
                <span>{metricTitle}</span>
                <span>·</span>
                <span>{t('common.year')}: <strong>{year}</strong></span>
                <span>·</span>
                <span>{t(`model.${model}`)}</span>
              </div>
            </div>
          </div>

          <div className="full-page__header-right">
            <div className="year-stepper" aria-label={t('slider.label')}>
              <button
                type="button"
                className="year-stepper__btn"
                disabled={year <= minYear}
                onClick={() => onYearChange(Math.max(minYear, year - 1))}
                aria-label={t('slider.prev')}
              >
                ‹
              </button>
              <select
                className="year-stepper__select"
                value={year}
                aria-label={t('common.year')}
                onChange={(e) => onYearChange(Number(e.target.value))}
              >
                {yearsList.map((yr) => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>
              <button
                type="button"
                className="year-stepper__btn"
                disabled={year >= maxYear}
                onClick={() => onYearChange(Math.min(maxYear, year + 1))}
                aria-label={t('slider.next')}
              >
                ›
              </button>
            </div>

            {compareIds.length > 0 && onClear && (
              <button type="button" className="compare-btn compare-btn--ghost" onClick={onClear}>
                {t('compare.clear')}
              </button>
            )}
          </div>
        </header>

        <section className="full-page__card">
          <div className="compare-page__toolbar">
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
            </div>

            {compareIds.length < MAX_COMPARE && onAdd && (
              <select
                className="compare-page__picker"
                value=""
                aria-label={t('compare.addDistrict')}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  if (id) onAdd(id);
                }}
              >
                <option value="">+ {t('compare.addDistrict')}</option>
                {addableDistricts.map(([id, label]) => (
                  <option key={id} value={id}>{label}</option>
                ))}
              </select>
            )}
          </div>

          {compareIds.length < 2 ? (
            <div className="compare-page__empty">
              <h3>{t('compare.emptyTitle')}</h3>
              <p>{t('compare.emptyHint')}</p>
            </div>
          ) : (
            <div className="compare-page__body">
              <section className="compare-section">
                <div className="compare-section__head">
                  <h3>{chartTitle}</h3>
                  {supportsIndexMode && (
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
                  )}
                </div>
                {loading && chartSeries.length === 0 ? (
                  <div className="skeleton skeleton--chart" />
                ) : (
                  <TimeSeriesChart
                    seriesList={chartSeries}
                    selectedYear={year}
                    maxHistoricalYear={maxHistoricalYear}
                    isRelative={effectiveRelative}
                    valueSuffix={chartValueSuffix}
                    width={960}
                    height={280}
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
                        <th scope="col" className="compare-table__col-name">{t('table.name')}</th>
                        {!derivedMode && (
                          <th
                            scope="col"
                            className="compare-table__col-active"
                            title={`${metricTitle}${metricUnit ? `, ${metricUnit}` : ''}`}
                          >
                            {metricTitle}
                          </th>
                        )}
                        <th scope="col" className={indicator === POPULATION ? 'compare-table__col-active' : undefined}>
                          {t('table.population')}
                        </th>
                        <th
                          scope="col"
                          className={indicator === 'growth_pct' ? 'compare-table__col-active' : undefined}
                          title={t('indicator.growth_pct')}
                        >
                          {t('compare.growthPct')}
                        </th>
                        <th
                          scope="col"
                          className={indicator === 'urban_share' ? 'compare-table__col-active' : undefined}
                          title={t('indicator.urban_share')}
                        >
                          {t('table.urbanShare')}
                        </th>
                        <th
                          scope="col"
                          className={indicator === 'over_working_share' ? 'compare-table__col-active' : undefined}
                          title={t('indicator.over_working_share')}
                        >
                          {t('table.overWorkingShare')}
                        </th>
                        <th
                          scope="col"
                          className={indicator === 'dependency_ratio' ? 'compare-table__col-active' : undefined}
                          title={t('indicator.dependency_ratio')}
                        >
                          {t('table.dependencyRatio')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {compareIds.map((id, idx) => {
                        const row = summaryById.get(id);
                        return (
                          <tr key={id}>
                            <td className="compare-table__name" data-label={t('table.name')}>
                              <div className="compare-table__name-inner">
                                <span
                                  className="compare-chip__dot"
                                  style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
                                />
                                {onOpenTerritory ? (
                                  <button
                                    type="button"
                                    className="compare-table__link"
                                    onClick={() => onOpenTerritory(id)}
                                  >
                                    {nameById.get(id) || id}
                                  </button>
                                ) : (
                                  <span>{nameById.get(id) || id}</span>
                                )}
                              </div>
                            </td>
                            {!derivedMode && (
                              <td className="compare-table__col-active" data-label={metricTitle}>
                                {formatExtVal(extValues.values?.[id])}
                              </td>
                            )}
                            <td
                              className={indicator === POPULATION ? 'compare-table__col-active' : undefined}
                              data-label={t('table.population')}
                            >
                              {row?.people != null ? formatNumber(row.people, language, 0) : '—'}
                            </td>
                            <td
                              className={indicator === 'growth_pct' ? 'compare-table__col-active' : undefined}
                              data-label={t('compare.growthPct')}
                            >
                              {row?.growth_pct != null ? `${formatSigned(row.growth_pct, language, 2)}%` : '—'}
                            </td>
                            <td
                              className={indicator === 'urban_share' ? 'compare-table__col-active' : undefined}
                              data-label={t('table.urbanShare')}
                            >
                              {row?.urban_share != null ? `${row.urban_share}%` : '—'}
                            </td>
                            <td
                              className={indicator === 'over_working_share' ? 'compare-table__col-active' : undefined}
                              data-label={t('table.overWorkingShare')}
                            >
                              {row?.over_working_share != null ? `${row.over_working_share}%` : '—'}
                            </td>
                            <td
                              className={indicator === 'dependency_ratio' ? 'compare-table__col-active' : undefined}
                              data-label={t('table.dependencyRatio')}
                            >
                              {row?.dependency_ratio != null ? row.dependency_ratio : '—'}
                            </td>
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
                        ) : (
                          <div className="empty-note">{loading ? t('common.loading') : t('panel.noBreakdown')}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
