import { useEffect, useId, useMemo, useState } from 'react';
import ModelAccuracy from '../ModelAccuracy';
import AgePyramidChart from '../AgePyramidChart';
import TimeSeriesChart from '../TimeSeriesChart';
import { COMPARE_COLORS, MAX_COMPARE } from '../ComparePanel';
import { apiUrl, isDerivedMetric, LAST_HISTORICAL_POPULATION_YEAR, MAX_YEAR, MIN_YEAR, POPULATION } from '../config';
import { formatNumber, formatSigned, localizeUnit } from '../format';
import { useIndicatorValues, useYearlyFetchJson } from '../hooks';
import { derivedMetricLabel, derivedMetricUnit, indicatorName, isSigned } from '../indicators';
import Select from '../Select';
import PageYearControl from './PageYearControl';
import './FullPage.css';

function useComparisonData(urls, delay = 0) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!urls.length) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const responses = await Promise.allSettled(urls.map(async ([id, url]) => {
        const response = await fetch(url, { signal: controller.signal });
        if (response.status === 404) return [id, null];
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return [id, await response.json()];
      }));
      if (controller.signal.aborted) return;
      setResult({
        urls,
        data: Object.fromEntries(responses.filter((item) => item.status === 'fulfilled').map((item) => item.value)),
        error: responses.some((item) => item.status === 'rejected'),
      });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [urls, delay]);

  const settled = result?.urls === urls;
  return { data: settled ? result.data : {}, loading: urls.length > 0 && !settled, error: settled && result.error };
}

function ComparisonLoading({ t }) {
  return <div className="skeleton skeleton--chart" role="status" aria-label={t('common.loading')} />;
}

export default function ComparePage({
  t, language, compareIds, nameById, year, onYearChange,
  minYear = MIN_YEAR, maxYear = MAX_YEAR,
  maxHistoricalYear = LAST_HISTORICAL_POPULATION_YEAR,
  model, modelMetrics = [], indicators = [], indicator = POPULATION,
  onAdd, onRemove, onClear, onOpenTerritory, onBack,
}) {
  const [tab, setTab] = useState('overview');
  const [isRelative, setIsRelative] = useState(false);
  const tabsId = useId();
  const population = indicator === POPULATION;
  const derived = isDerivedMetric(indicator);
  const section = population ? tab : 'overview';
  const ready = compareIds.length >= 2;
  const overview = ready && section === 'overview';
  const summary = useYearlyFetchJson(overview && derived
    ? `${apiUrl}/map/summary/?year=${year}&model=${model}&level=district`
    : null);
  const ext = useIndicatorValues(overview && !derived ? indicator : null, year, model);
  const metricTitle = derived
    ? derivedMetricLabel(indicator, t)
    : indicatorName(indicators.find((item) => item.code === indicator), language) || indicator;
  const metricUnit = derived ? derivedMetricUnit(indicator, language) : localizeUnit(ext.unit, language);
  const signed = isSigned(indicator);
  const supportsIndex = section === 'overview' && !signed && metricUnit !== '%' && indicator !== 'dependency_ratio';

  const chartUrls = useMemo(() => {
    if (!ready || section === 'age') return [];
    return compareIds.map((id) => {
      if (section === 'urban') return [id, `${apiUrl}/population/urban_rural_timeseries/?territory_id=${id}`];
      if (population) return [id, `${apiUrl}/population/timeseries/?territory_id=${id}&gender=Total`];
      if (derived) return [id, `${apiUrl}/population/derived_series/?territory_id=${id}&indicator=${indicator}`];
      return [id, `${apiUrl}/indicators/${indicator}/series/?territory_id=${id}&model=all`];
    });
  }, [ready, section, compareIds, population, derived, indicator]);
  const demographicsUrls = useMemo(() => ready && section !== 'overview' ? compareIds.map((id) => [
    id, `${apiUrl}/population/demographics/?territory_id=${id}&year=${year}&area_type=By%20all%20types`,
  ]) : [], [ready, section, compareIds, year]);
  const chart = useComparisonData(chartUrls);
  const demographics = useComparisonData(demographicsUrls, 150);
  const summaryById = new Map((summary.data || []).map((row) => [row.id, row]));
  const series = compareIds.flatMap((id, index) => {
    const rows = chart.data[id] || [];
    const key = String(id);
    const label = nameById.get(id) || key;
    const color = COMPARE_COLORS[index % COMPARE_COLORS.length];
    if (section === 'urban') {
      return ['urban', 'rural'].map((area) => ({
        key: `${id}-${area}`, label: `${label} · ${t(`panel.${area}`)}`, color,
        dashed: area === 'rural',
        points: rows.filter((row) => row[area] != null).map((row) => ({ year: row.year, people: row[area] })),
      }));
    }
    const byYear = new Map();
    for (const point of rows) {
      const people = point.people ?? point.value;
      if (people == null || (point.model !== 'historical' && point.model !== model)) continue;
      if (point.model === 'historical' || !byYear.has(point.year)) {
        byYear.set(point.year, { ...point, people });
      }
    }
    return [{ key, label, color, isPrimary: true, points: [...byYear.values()].sort((a, b) => a.year - b.year) }];
  }).filter((line) => line.points.length);

  const addableDistricts = useMemo(() => {
    const selected = new Set(compareIds);
    return Array.from(nameById.entries())
      .filter(([id]) => !selected.has(id))
      .sort((a, b) => a[1].localeCompare(b[1], language === 'english' ? 'en' : 'ru'));
  }, [nameById, compareIds, language]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  const heading = section === 'age' ? t('territory.ageSnapshot')
    : section === 'urban' ? t('territory.urbanSnapshot')
      : t('territory.snapshot', { indicator: metricTitle, year });
  const statsLoading = section === 'overview' ? (derived ? summary.loading : ext.loading) : demographics.loading;
  const statsError = section === 'overview' ? (derived ? summary.error : ext.error) : demographics.error;
  const number = (value, decimals = 2) => formatNumber(value, language, decimals);
  const percent = (value) => value == null ? '—' : `${number(value)}%`;

  return (
    <div className="full-page territory-page compare-page">
      <div className="full-page__container">
        <header className="full-page__header">
          <div className="full-page__header-left">
            <button type="button" className="full-page__back-btn" onClick={onBack}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M10 3.5L5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{t('nav.back')}</span>
            </button>
            <h2 className="full-page__title">{t('compare.title')}</h2>
          </div>
          <div className="full-page__header-right">
            <PageYearControl t={t} year={year} minYear={minYear} maxYear={maxYear} onChange={onYearChange} />
            {compareIds.length > 0 && onClear && (
              <button type="button" className="compare-btn compare-btn--ghost" onClick={onClear}>
                {t('compare.clear')}
              </button>
            )}
          </div>
        </header>

        <section className="territory-page__content">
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
              <Select className="compare-page__picker" menuAlign="right"
                label={t('compare.addDistrict')} placeholder={t('compare.addDistrict')}
                options={addableDistricts.map(([value, label]) => ({ value, label }))}
                disabled={!addableDistricts.length} onChange={onAdd} />
            )}
          </div>

          {!ready ? (
            <div className="compare-page__empty">
              <h3>{t('compare.emptyTitle')}</h3>
              <p>{t('compare.emptyHint')}</p>
            </div>
          ) : (
            <>
              {population && (
                <div className="panel-tabs" role="tablist" aria-label={t('compare.title')}>
                  {[
                    ['overview', 'panel.tabOverview'],
                    ['age', 'panel.tabAge'],
                    ['urban', 'panel.tabUrban'],
                  ].map(([value, label]) => (
                    <button key={value} type="button" role="tab" id={`${tabsId}-${value}`}
                      aria-selected={section === value} aria-controls={tabsId}
                      className={`panel-tabs__btn${section === value ? ' is-active' : ''}`}
                      onClick={() => setTab(value)}>
                      {t(label)}
                    </button>
                  ))}
                </div>
              )}
              <div id={tabsId} className="territory-page__body"
                role={population ? 'tabpanel' : undefined}
                aria-labelledby={population ? `${tabsId}-${section}` : undefined}>
                <div className="territory-detail-columns">
                  <section className="demographics-col territory-snapshot">
                    <h3 className="territory-section__title">{heading}</h3>
                    {statsLoading ? <ComparisonLoading t={t} /> : (
                      <div className="compare-region-grid">
                        {compareIds.map((id, index) => {
                          const demo = demographics.data[id];
                          const row = summaryById.get(id);
                          const groups = demo?.working_groups;
                          const split = demo?.urban_rural;
                          const value = derived ? row?.[population ? 'people' : indicator] : ext.values?.[id];
                          const formatted = signed ? formatSigned(value, language, 2) : number(value, population ? 0 : 2);
                          let facts = [];
                          if (section === 'overview' && population && value != null) {
                            facts = [['panel.male', number(row.males, 0)], ['panel.female', number(row.females, 0)]];
                          } else if (section === 'age' && groups) {
                            facts = [
                              ['panel.underWorking', percent(groups.under_working_pct)],
                              ['panel.workingAge', percent(groups.working_age_pct)],
                              ['panel.overWorking', percent(groups.over_working_pct)],
                              ['panel.dependencyRatio', number(groups.dependency_ratio)],
                            ];
                          } else if (section === 'urban' && split) {
                            facts = [
                              ['panel.urban', `${number(split.urban, 0)} (${percent(split.urban_share)})`],
                              ['panel.rural', `${number(split.rural, 0)} (${percent(split.rural_share)})`],
                            ];
                          }
                          const name = nameById.get(id) || id;
                          return (
                            <section className="compare-stat" key={id}>
                              <div className="compare-table__name-inner">
                                <span className="compare-chip__dot" style={{ backgroundColor: COMPARE_COLORS[index] }} />
                                {onOpenTerritory ? (
                                  <button type="button" className="compare-table__link" onClick={() => onOpenTerritory(id, section)}>
                                    {name}
                                  </button>
                                ) : <strong>{name}</strong>}
                              </div>
                              {demo?.effective_year != null && demo.effective_year !== year && (
                                <p className="territory-section__scope">{t('common.year')}: {demo.effective_year}</p>
                              )}
                              {section === 'overview' && (
                                value == null && statsError
                                  ? <p className="empty-note">{t('common.error')}</p>
                                  : <div className="indicator-card__value">
                                    {formatted}{value != null && metricUnit === '%' ? '%' : ''}
                                    {value != null && metricUnit && metricUnit !== '%' && !population && (
                                      <span className="indicator-card__unit">{metricUnit}</span>
                                    )}
                                  </div>
                              )}
                              {facts.length > 0 && (
                                <dl className="indicator-card__facts">
                                  {facts.map(([label, fact]) => (
                                    <div key={label}><dt>{t(label)}</dt><dd>{fact}</dd></div>
                                  ))}
                                </dl>
                              )}
                              {section !== 'overview' && facts.length === 0 && (
                                <p className="empty-note">{t(statsError && !demo ? 'common.error' : 'panel.noBreakdown')}</p>
                              )}
                            </section>
                          );
                        })}
                      </div>
                    )}
                    {population && section === 'overview' && (
                      <ModelAccuracy t={t} language={language} metrics={modelMetrics} model={model} />
                    )}
                  </section>

                  <section className="demographics-col">
                    {section === 'age' ? (
                      <>
                        <h3 className="territory-section__title">{t('panel.agePyramid')}</h3>
                        {demographics.loading ? <ComparisonLoading t={t} /> : (
                          <div className="compare-pyramids-grid compare-region-grid">
                            {compareIds.map((id) => {
                              const cohorts = demographics.data[id]?.age_pyramid;
                              return (
                                <section key={id} className="demographics-col">
                                  <h4 className="territory-section__title">{nameById.get(id) || id}</h4>
                                  {cohorts?.length ? <AgePyramidChart cohorts={cohorts} t={t} /> : (
                                    <div className="empty-note">{t(demographics.error && !demographics.data[id] ? 'common.error' : 'panel.noBreakdown')}</div>
                                  )}
                                </section>
                              );
                            })}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {supportsIndex && (
                          <div className="area-pills">
                            {[false, true].map((relative) => (
                              <button key={String(relative)} type="button" aria-pressed={isRelative === relative}
                                className={`area-pill${isRelative === relative ? ' is-active' : ''}`}
                                onClick={() => setIsRelative(relative)}>
                                {t(relative ? 'compare.modeIndex' : 'compare.modeAbsolute')}
                              </button>
                            ))}
                          </div>
                        )}
                        {chart.loading ? <ComparisonLoading t={t} /> : series.length ? (
                          <TimeSeriesChart seriesList={series} selectedYear={year}
                            maxHistoricalYear={section === 'urban' ? Infinity : maxHistoricalYear} chartLabel={section === 'urban' ? heading : metricTitle}
                            isRelative={supportsIndex && isRelative} valueSuffix={section === 'overview' ? metricUnit : ''}
                            hideSelectedYearLabel width={960} height={390} t={t} />
                        ) : (
                          <div className="empty-note">{t(chart.error ? 'common.error' : 'panel.trendEmpty')}</div>
                        )}
                      </>
                    )}
                  </section>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
