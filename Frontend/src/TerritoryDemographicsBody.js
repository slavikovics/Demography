import { memo, useEffect, useId, useMemo, useState } from 'react';
import ModelAccuracy from './ModelAccuracy';
import AgePyramidChart from './AgePyramidChart';
import { apiUrl, LAST_HISTORICAL_POPULATION_YEAR, MODELS } from './config';
import { useFetchJson, useYearlyFetchJson } from './hooks';
import { formatNumber, localizeUnit } from './format';
import RangeSlider from './RangeSlider';
import TerritoryStats from './TerritoryStats';
import TimeSeriesChart from './TimeSeriesChart';

/**
 * Four demographic sections for the territory detail view:
 *   - Overview: TerritoryStats + Population Time Series (2010–2035) with confidence band & model comparison
 *   - Age: Working-age figures, dependency ratio, area-type filter, and 17-cohort AgePyramidChart
 *   - Urban / Rural: Urbanization split + 2010–2025 Urban vs Rural dynamics chart
 *   - Scenario: Interactive cohort-component projection (fertility, mortality, and migration)
 */
const DEFAULT_SCENARIO = { fertility: 1.0, mortality: 1.0, migration: 1.0 };

const SCENARIO_PRESETS = [
  { key: 'baseline', fertility: 1.0, mortality: 1.0, migration: 1.0 },
  { key: 'highFertility', fertility: 1.2, mortality: 0.95, migration: 1.0 },
  { key: 'zeroMigration', fertility: 1.0, mortality: 1.0, migration: 0.0 },
];

const FERTILITY_TICKS = [
  { value: 0.7, label: '-30%' },
  { value: 1.0, label: '0%' },
  { value: 1.4, label: '+40%' },
];

const MORTALITY_TICKS = [
  { value: 0.7, label: '-30%' },
  { value: 1.0, label: '0%' },
  { value: 1.3, label: '+30%' },
];

const MIGRATION_TICKS = [
  { value: 0, label: '×0' },
  { value: 1.0, label: '×1.0' },
  { value: 2.0, label: '×2.0' },
];

function formatFactorPct(factor) {
  const pct = Math.round((factor - 1) * 100);
  if (pct === 0) return '0%';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

function isSameScenario(a, b) {
  return (
    Math.abs(a.fertility - b.fertility) < 0.001
    && Math.abs(a.mortality - b.mortality) < 0.001
    && Math.abs(a.migration - b.migration) < 0.001
  );
}

/**
 * Isolated scenario slider controls so continuous dragging never re-renders
 * TerritoryDemographicsBody, TimeSeriesChart, or AgePyramidChart before debounce commits.
 */
const ScenarioControls = memo(function ScenarioControls({ t, isFull, initialScenario, onCommit }) {
  const [scenario, setScenario] = useState(initialScenario);

  useEffect(() => {
    const timer = setTimeout(() => onCommit(scenario), 160);
    return () => clearTimeout(timer);
  }, [scenario, onCommit]);

  const applyPreset = (next) => {
    setScenario(next);
    onCommit(next);
  };

  return (
    <div className="scenario-controls-card">
      <div className="scenario-presets-row">
        <div className="area-pills">
          {SCENARIO_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className={`area-pill${isSameScenario(scenario, preset) ? ' is-active' : ''}`}
              onClick={() => applyPreset({
                fertility: preset.fertility,
                mortality: preset.mortality,
                migration: preset.migration,
              })}
            >
              {t(`scenario.${preset.key}`)}
            </button>
          ))}
        </div>
        {!isSameScenario(scenario, DEFAULT_SCENARIO) && (
          <button
            type="button"
            className="link-button scenario-reset-btn"
            onClick={() => applyPreset(DEFAULT_SCENARIO)}
          >
            {t('scenario.reset')}
          </button>
        )}
      </div>

      <div className="scenario-sliders">
        <RangeSlider
          label={t('scenario.fertility')}
          value={scenario.fertility}
          valueText={formatFactorPct(scenario.fertility)}
          min={0.7}
          max={1.4}
          step={0.05}
          baseline={1.0}
          ticks={FERTILITY_TICKS}
          size={isFull ? 'full' : 'compact'}
          onChange={(val) => setScenario((prev) => ({ ...prev, fertility: val }))}
        />

        <RangeSlider
          label={t('scenario.mortality')}
          value={scenario.mortality}
          valueText={formatFactorPct(scenario.mortality)}
          min={0.7}
          max={1.3}
          step={0.05}
          baseline={1.0}
          ticks={MORTALITY_TICKS}
          size={isFull ? 'full' : 'compact'}
          onChange={(val) => setScenario((prev) => ({ ...prev, mortality: val }))}
        />

        <RangeSlider
          label={t('scenario.migration')}
          value={scenario.migration}
          valueText={`×${scenario.migration.toFixed(1)}`}
          min={0}
          max={2}
          step={0.1}
          baseline={1.0}
          ticks={MIGRATION_TICKS}
          size={isFull ? 'full' : 'compact'}
          onChange={(val) => setScenario((prev) => ({ ...prev, migration: val }))}
        />
      </div>
    </div>
  );
});

function formatShare(percent, language) {
  return percent == null ? '—' : `${formatNumber(percent, language, 2)}%`;
}

function HistoricalYear({ t, requestedYear, effectiveYear }) {
  if (effectiveYear === requestedYear) return null;
  return (
    <p className="territory-section__scope">
      {t('territory.fallbackYear', { year: effectiveYear, requested: requestedYear })}
    </p>
  );
}

function ChartLoading({ t, width, height }) {
  return (
    <div className="skeleton wide-trend-loading" style={{ aspectRatio: width / height }} role="status" aria-label={t('common.loading')} />
  );
}

export default function TerritoryDemographicsBody({
  t,
  language,
  territoryId,
  year,
  indicatorHistoricalYear,
  maxHistoricalYear = LAST_HISTORICAL_POPULATION_YEAR,
  model,
  availableModels = MODELS,
  modelMetrics = [],
  indicatorInfo,
  regionIds,
  activeTab,
  onTabChange,
  layout = 'compact',
}) {
  const [internalTab, setInternalTab] = useState('overview'); // 'overview' | 'age' | 'urban' | 'scenario'
  const panelTab = activeTab ?? internalTab;
  const populationSelected = !indicatorInfo;
  const tabsId = useId();
  const setPanelTab = (next) => {
    if (onTabChange) onTabChange(next);
    else setInternalTab(next);
  };
  const isFull = layout === 'full';
  const [narrowChart, setNarrowChart] = useState(() => window.innerWidth <= 600);
  useEffect(() => {
    const onResize = () => setNarrowChart(window.innerWidth <= 600);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const chartSize = narrowChart ? { width: 380, height: 235 } : { width: 900, height: 330 };
  const [areaType, setAreaType] = useState('By all types');
  const [debouncedScenario, setDebouncedScenario] = useState(DEFAULT_SCENARIO);

  useEffect(() => {
    setAreaType('By all types');
  }, [territoryId]);

  const popTsUrl = territoryId && ((panelTab === 'overview' && populationSelected) || panelTab === 'scenario')
    ? `${apiUrl}/population/timeseries/?territory_id=${territoryId}&gender=Total`
    : null;
  const breakdownArea = panelTab === 'age' ? areaType : 'By all types';
  const demoUrl = territoryId && (panelTab === 'age' || panelTab === 'urban')
    ? `${apiUrl}/population/demographics/?territory_id=${territoryId}&year=${year}&area_type=${encodeURIComponent(breakdownArea)}`
    : null;
  const urbanTsUrl = territoryId && panelTab === 'urban'
    ? `${apiUrl}/population/urban_rural_timeseries/?territory_id=${territoryId}`
    : null;
  const cohortUrl = territoryId && panelTab === 'scenario'
    ? `${apiUrl}/population/cohort_projection/?territory_id=${territoryId}&horizon=10`
      + `&fertility_factor=${debouncedScenario.fertility.toFixed(2)}`
      + `&mortality_factor=${debouncedScenario.mortality.toFixed(2)}`
      + `&migration_factor=${debouncedScenario.migration.toFixed(2)}`
    : null;

  const popTs = useFetchJson(popTsUrl);
  const demographics = useYearlyFetchJson(demoUrl);
  const urbanTs = useFetchJson(urbanTsUrl);
  const cohort = useFetchJson(cohortUrl);

  const availableAreas = demographics.data?.available_area_types;
  useEffect(() => {
    if (panelTab === 'age' && !demographics.loading && availableAreas?.length && !availableAreas.includes(areaType)) {
      setAreaType(availableAreas[0]);
    }
  }, [panelTab, demographics.loading, availableAreas, areaType]);

  const indicatorSeries = useFetchJson(panelTab === 'overview' && indicatorInfo
    ? indicatorInfo.isDerived
      ? `${apiUrl}/population/derived_series/?territory_id=${territoryId}&indicator=${indicatorInfo.code}`
      : `${apiUrl}/indicators/${indicatorInfo.code}/series/?territory_id=${territoryId}&model=all`
    : null);
  const trend = populationSelected ? popTs : indicatorSeries;
  const cutoff = populationSelected ? maxHistoricalYear : indicatorHistoricalYear;
  const trendSeries = useMemo(() => {
    const rows = trend.loading ? [] : trend.data || [];
    const historical = rows.filter((point) => point.model === 'historical');
    const normalize = (point) => ({ ...point, people: point.people ?? point.value });
    const last = historical.at(-1);
    const series = historical.length ? [{
      key: 'historical', label: t('panel.trendHistory'), points: historical.map(normalize),
    }] : [];
    const forecasts = new Map();
    for (const forecastModel of availableModels) {
      const points = rows.filter((point) => point.model === forecastModel).map(normalize);
      if (!points.length) continue;
      const signature = JSON.stringify(points.map(({ year, people, people_lower, people_upper }) =>
        [year, people, people_lower, people_upper]));
      if (forecasts.has(signature)) {
        const curve = forecasts.get(signature);
        curve.label += ` / ${t(`model.${forecastModel}`)}`;
        curve.models.push(forecastModel);
        curve.isPrimary ||= forecastModel === model;
      } else {
        forecasts.set(signature, {
          key: forecastModel, label: t(`model.${forecastModel}`), models: [forecastModel],
          points: last?.year + 1 === points[0].year ? [normalize(last), ...points] : points,
          dashed: true, isPrimary: forecastModel === model,
        });
      }
    }
    return [...series, ...forecasts.values()];
  }, [trend.data, trend.loading, availableModels, model, t]);

  const urbanSeries = useMemo(() => {
    const rows = urbanTs.data || [];
    if (!rows.length) return [];
    const list = [];
    if (rows.some((p) => p.urban > 0)) {
      list.push({
        key: 'urban',
        label: t('panel.urban'),
        color: '#4338ca',
        isPrimary: true,
        dashed: false,
        points: rows.map((p) => ({ year: p.year, people: p.urban })),
      });
    }
    if (rows.some((p) => p.rural > 0)) {
      list.push({
        key: 'rural',
        label: t('panel.rural'),
        color: '#16a34a',
        isPrimary: true,
        dashed: false,
        points: rows.map((p) => ({ year: p.year, people: p.rural })),
      });
    }
    return list;
  }, [urbanTs.data, t]);

  const areaLabel = (value) => {
    if (value === 'Urban area') return t('panel.areaUrban');
    if (value === 'Rural area') return t('panel.areaRural');
    return t('panel.areaAll');
  };

  const cohortData = cohort.data;

  const scenarioSeries = useMemo(() => {
    if (!cohortData?.annual_series?.length) return [];
    const list = [];
    const rows = popTs.data || [];
    const histPoints = rows
      .filter((p) => p.model === 'historical')
      .sort((a, b) => a.year - b.year);

    if (histPoints.length > 0) {
      list.push({
        key: 'historical',
        label: t('panel.trendHistory'),
        points: histPoints,
        isPrimary: true,
        dashed: false,
      });
    }

    list.push({
      key: 'cohort',
      label: t('scenario.cohortModel'),
      color: '#7c3aed',
      points: cohortData.annual_series.map((p) => ({ year: p.year, people: p.people })),
      isPrimary: true,
      dashed: true,
    });
    return list;
  }, [cohortData, popTs.data, t]);

  const projectedEndPoint = useMemo(() => {
    const series = cohortData?.annual_series;
    if (!series?.length) return null;
    const base = series[0];
    const end = series[series.length - 1];
    const deltaPct = base.people > 0 ? ((end.people - base.people) / base.people) * 100 : 0;
    return { ...end, deltaPct };
  }, [cohortData]);

  const forecastModels = new Set(trendSeries.flatMap((series) => series.models || []));
  const sortedMetrics = populationSelected
    ? modelMetrics.filter((metric) => forecastModels.has(metric.model))
    : [];

  const demoData = demographics.loading ? null : demographics.data;
  const workingGroups = demoData?.working_groups;
  const urbanYears = urbanSeries[0]?.points;
  const scenarioLoading = cohort.loading || (Boolean(cohortData) && popTs.loading);

  return (
    <>
      {populationSelected && <div className="panel-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          id={`${tabsId}-overview`}
          aria-controls={tabsId}
          aria-selected={panelTab === 'overview'}
          className={`panel-tabs__btn${panelTab === 'overview' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('overview')}
        >
          {t('panel.tabOverview')}
        </button>
        <button
          type="button"
          role="tab"
          id={`${tabsId}-age`}
          aria-controls={tabsId}
          aria-selected={panelTab === 'age'}
          className={`panel-tabs__btn${panelTab === 'age' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('age')}
        >
          {t('panel.tabAge')}
        </button>
        <button
          type="button"
          role="tab"
          id={`${tabsId}-urban`}
          aria-controls={tabsId}
          aria-selected={panelTab === 'urban'}
          className={`panel-tabs__btn${panelTab === 'urban' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('urban')}
        >
          {t('panel.tabUrban')}
        </button>
        <button
          type="button"
          role="tab"
          id={`${tabsId}-scenario`}
          aria-controls={tabsId}
          aria-selected={panelTab === 'scenario'}
          className={`panel-tabs__btn${panelTab === 'scenario' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('scenario')}
        >
          {t('panel.tabScenario')}
        </button>
      </div>}

      <div
        id={tabsId}
        className={isFull ? 'territory-page__body' : 'card-body'}
        role={populationSelected ? 'tabpanel' : undefined}
        aria-labelledby={populationSelected ? `${tabsId}-${panelTab}` : undefined}
      >
        {panelTab === 'overview' && (
          <div className="demographics-panel territory-detail-columns">
            <section className="demographics-col territory-snapshot">
              <h3 className="territory-section__title">{t('territory.snapshot', { indicator: indicatorInfo?.name || t('panel.population'), year })}</h3>
              <TerritoryStats t={t} language={language} territoryId={territoryId}
                year={year} model={model} indicatorInfo={indicatorInfo}
                regionIds={regionIds} showPopulation={populationSelected} compactPopulation={isFull} />
              <ModelAccuracy t={t} language={language} metrics={sortedMetrics} model={model} />
            </section>
            <section>
              {trend.loading ? (
                <ChartLoading t={t} {...chartSize} />
              ) : trendSeries.length ? (
                <TimeSeriesChart seriesList={trendSeries} selectedYear={year}
                  maxHistoricalYear={cutoff}
                  valueSuffix={indicatorInfo ? localizeUnit(indicatorInfo.unit || indicatorSeries.data?.[0]?.unit, language) : ''}
                  chartLabel={indicatorInfo?.name || t('panel.populationDynamics')} hideSelectedYearLabel {...chartSize} t={t} />
              ) : (
                <div className="empty-note">{t(trend.error ? 'common.error' : 'panel.trendEmpty')}</div>
              )}
            </section>
          </div>
        )}

        {panelTab === 'age' && (
          <div className="demographics-panel territory-detail-columns">
            <section className="demographics-col">
              <h3 className="territory-section__title">{t('territory.ageSnapshot')}</h3>
              {demoData && <HistoricalYear t={t} requestedYear={year} effectiveYear={demoData.effective_year} />}
              {availableAreas?.length > 1 && (
                <div className="area-pills" role="group" aria-label={t('territory.areaFilter')}>
                  {availableAreas.map((at) => (
                    <button
                      key={at}
                      type="button"
                      className={`area-pill${areaType === at ? ' is-active' : ''}`}
                      aria-pressed={areaType === at}
                      onClick={() => setAreaType(at)}
                    >
                      {areaLabel(at)}
                    </button>
                  ))}
                </div>
              )}

              {demographics.loading ? (
                <div className="skeleton-row" role="status" aria-label={t('common.loading')}>
                  <div className="skeleton" />
                  <div className="skeleton" />
                  <div className="skeleton" />
                </div>
              ) : workingGroups ? (
                <dl className="territory-age-stats">
                  {[
                    ['panel.underWorking', workingGroups.under_working_pct],
                    ['panel.workingAge', workingGroups.working_age_pct],
                    ['panel.overWorking', workingGroups.over_working_pct],
                  ].map(([label, percent]) => (
                    <div className="demographic-stat" key={label}>
                      <dt className="demographic-stat__label">{t(label)}</dt>
                      <dd className="demographic-stat__value">{formatShare(percent, language)}</dd>
                    </div>
                  ))}
                  {workingGroups.dependency_ratio != null && (
                    <div className="demographic-stat">
                      <dt className="demographic-stat__label">{t('panel.dependencyRatio')}</dt>
                      <dd className="demographic-stat__value">{formatNumber(workingGroups.dependency_ratio, language, 2)}</dd>
                      <dd className="demographic-stat__share">{t('panel.dependencyUnit')}</dd>
                    </div>
                  )}
                </dl>
              ) : (
                <div className="empty-note">{t(demographics.error ? 'common.error' : 'panel.noBreakdown')}</div>
              )}
            </section>
            <section className="demographics-col">
              <h3 className="territory-section__title">{t('panel.agePyramid')}</h3>
              {demographics.loading ? (
                <div className="pyramid-wrapper">
                  <ChartLoading t={t} width={isFull ? 634 : 372} height={isFull ? 319 : 268} />
                </div>
              ) : demoData?.age_pyramid?.length > 0 ? (
                <AgePyramidChart cohorts={demoData.age_pyramid} wide={isFull} t={t} />
              ) : workingGroups ? (
                <div className="empty-note">{t('panel.noBreakdown')}</div>
              ) : null}
            </section>
          </div>
        )}

        {panelTab === 'urban' && (
          <div className="demographics-panel territory-detail-columns">
            <section className="demographics-col">
              <h3 className="territory-section__title">{t('territory.urbanSnapshot')}</h3>
              {demoData && <HistoricalYear t={t} requestedYear={year} effectiveYear={demoData.effective_year} />}

              {demographics.loading ? (
                <div className="skeleton-row" role="status" aria-label={t('common.loading')}>
                  <div className="skeleton" />
                  <div className="skeleton" />
                </div>
              ) : demoData?.urban_rural ? (
                <div className="urban-split-cards">
                  <div className="demographic-stat">
                    <span className="demographic-stat__label">{t('panel.urban')}</span>
                    <strong className="demographic-stat__value demographic-stat__value--urban">
                      {formatNumber(demoData.urban_rural.urban, language, 0)}
                    </strong>
                    <span className="demographic-stat__share">{formatShare(demoData.urban_rural.urban_share, language)}</span>
                  </div>
                  <div className="demographic-stat">
                    <span className="demographic-stat__label">{t('panel.rural')}</span>
                    <strong className="demographic-stat__value demographic-stat__value--rural">
                      {formatNumber(demoData.urban_rural.rural, language, 0)}
                    </strong>
                    <span className="demographic-stat__share">{formatShare(demoData.urban_rural.rural_share, language)}</span>
                  </div>
                </div>
              ) : (
                <div className="empty-note">{t(demographics.error ? 'common.error' : 'panel.noBreakdown')}</div>
              )}
            </section>

            <section>
              {urbanTs.loading ? (
                <ChartLoading t={t} {...chartSize} />
              ) : urbanYears?.length > 0 ? (
                <>
                  <p className="territory-section__scope">
                    {t('territory.historicalRange', {
                      start: urbanYears[0].year,
                      end: urbanYears[urbanYears.length - 1].year,
                    })}
                  </p>
                  <TimeSeriesChart
                    seriesList={urbanSeries}
                    chartLabel={t('panel.urbanDynamics')}
                    selectedYear={demoData?.effective_year}
                    hideSelectedYearLabel={demoData?.effective_year === year}
                    maxHistoricalYear={urbanYears[urbanYears.length - 1].year}
                    {...chartSize}
                    t={t}
                  />
                </>
              ) : (
                <div className="empty-note">{t(urbanTs.error ? 'common.error' : 'panel.trendEmpty')}</div>
              )}
            </section>
          </div>
        )}

        {panelTab === 'scenario' && (
          <div className="demographics-panel scenario-panel territory-detail-columns">
            <div className="demographics-col">
              <h3 className="territory-section__title">{t('territory.scenarioAssumptions')}</h3>
              <p className="territory-section__scope">{t('territory.scenarioScope')}</p>
              {!cohort.noData && (
                <ScenarioControls
                  t={t}
                  isFull={isFull}
                  initialScenario={debouncedScenario}
                  onCommit={setDebouncedScenario}
                />
              )}

            </div>

            <div className="demographics-col">
              <h3 className="territory-section__title">{t('territory.scenarioResults')}</h3>
              {scenarioLoading ? (
                <ChartLoading t={t} {...chartSize} />
              ) : !cohortData ? (
                <div className="empty-note">{t(cohort.error ? 'common.error' : 'scenario.unavailable')}</div>
              ) : (
                <>
                  <p className="territory-section__scope">
                    {t('territory.scenarioRange', { base: cohortData.base_year, end: cohortData.end_year })}
                  </p>
                  {projectedEndPoint && (
                    <div className="scenario-kpis">
                      <div className="scenario-kpi">
                        <span className="scenario-kpi__label">
                          {t('scenario.projectedEnd', { year: projectedEndPoint.year })}
                        </span>
                        <strong className="scenario-kpi__value">
                          {projectedEndPoint.people.toLocaleString()}
                        </strong>
                        <span className={`scenario-kpi__delta${projectedEndPoint.deltaPct >= 0 ? ' is-pos' : ' is-neg'}`}>
                          {projectedEndPoint.deltaPct >= 0 ? '+' : ''}
                          {projectedEndPoint.deltaPct.toFixed(1)}% {t('territory.changeFromBaseline')}
                        </span>
                      </div>
                      <div className="scenario-kpi">
                        <span className="scenario-kpi__label">{t('territory.projectedSeniorShare', { year: projectedEndPoint.year })}</span>
                        <strong className="scenario-kpi__value">{projectedEndPoint.over_working_pct == null ? '—' : `${projectedEndPoint.over_working_pct}%`}</strong>
                        <span className="scenario-kpi__sub">
                          {t('panel.dependencyRatio')}: {projectedEndPoint.dependency_ratio ?? '—'}
                        </span>
                      </div>
                    </div>
                  )}

                  <TimeSeriesChart
                    seriesList={scenarioSeries}
                    chartLabel={t('territory.scenarioProjection')}
                    selectedYear={cohortData.end_year}
                    maxHistoricalYear={cohortData.base_year}
                    {...chartSize}
                    t={t}
                  />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
