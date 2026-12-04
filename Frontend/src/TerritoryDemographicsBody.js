import { useEffect, useMemo, useState } from 'react';
import AgePyramidChart from './AgePyramidChart';
import { apiUrl, LAST_HISTORICAL_POPULATION_YEAR, MODELS } from './config';
import { useFetchJson } from './hooks';
import RangeSlider from './RangeSlider';
import TerritoryStats from './TerritoryStats';
import TimeSeriesChart from './TimeSeriesChart';

/**
 * Shared 4-tab body used by both CountryCard (Republic of Belarus) and DistrictPanel (selected district):
 *   - Overview: TerritoryStats + Population Time Series (2010–2035) with confidence band & model comparison
 *   - Age: Working-age stacked bar, dependency ratio, area-type filter, and 17-cohort AgePyramidChart
 *   - Urban / Rural: Urbanization split + 2010–2025 Urban vs Rural dynamics chart
 *   - Scenario: Interactive cohort-component projection (fertility, mortality, migration sliders & projected pyramid)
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

export default function TerritoryDemographicsBody({
  t,
  language,
  territoryId,
  year,
  maxHistoricalYear = LAST_HISTORICAL_POPULATION_YEAR,
  model,
  availableModels = MODELS,
  modelMetrics = [],
  indicatorInfo,
  regionIds,
  showTrend = false,
  activeTab,
  onTabChange,
  layout = 'compact',
}) {
  const [internalTab, setInternalTab] = useState('overview'); // 'overview' | 'age' | 'urban' | 'scenario'
  const panelTab = activeTab ?? internalTab;
  const setPanelTab = (next) => {
    if (onTabChange) onTabChange(next);
    else setInternalTab(next);
  };
  const isFull = layout === 'full';
  const [areaType, setAreaType] = useState('By all types');
  const [compareModels, setCompareModels] = useState(false);
  const [scenario, setScenario] = useState(DEFAULT_SCENARIO);
  const [debouncedScenario, setDebouncedScenario] = useState(DEFAULT_SCENARIO);
  const [pyramidYear, setPyramidYear] = useState(null);

  useEffect(() => {
    setAreaType('By all types');
  }, [territoryId]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedScenario(scenario), 160);
    return () => clearTimeout(timer);
  }, [scenario]);

  const popTsUrl = territoryId && (panelTab === 'overview' || panelTab === 'scenario')
    ? `${apiUrl}/population/timeseries/?territory_id=${territoryId}&gender=Total`
    : null;
  const demoUrl = territoryId && (panelTab === 'age' || panelTab === 'urban')
    ? `${apiUrl}/population/demographics/?territory_id=${territoryId}&year=${year}&area_type=${encodeURIComponent(areaType)}`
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
  const demographics = useFetchJson(demoUrl);
  const urbanTs = useFetchJson(urbanTsUrl);
  const cohort = useFetchJson(cohortUrl);

  const popSeries = useMemo(() => {
    const rows = popTs.data || [];
    if (!rows.length) return [];

    const histPoints = rows
      .filter((p) => p.model === 'historical')
      .sort((a, b) => a.year - b.year);
    const lastHist = histPoints[histPoints.length - 1];

    const list = [
      {
        key: 'historical',
        label: t('panel.trendHistory'),
        points: histPoints,
        isPrimary: true,
        dashed: false,
      },
    ];

    const modelsToPlot = compareModels ? availableModels : [model];
    modelsToPlot.forEach((mdl) => {
      const fPts = rows
        .filter((p) => p.model === mdl)
        .sort((a, b) => a.year - b.year);
      if (fPts.length > 0) {
        list.push({
          key: mdl,
          label: t(`model.${mdl}`),
          points: lastHist ? [lastHist, ...fPts] : fPts,
          isPrimary: mdl === model,
          dashed: true,
        });
      }
    });
    return list;
  }, [popTs.data, compareModels, availableModels, model, t]);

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
    const lastHist = histPoints[histPoints.length - 1];

    if (histPoints.length > 0) {
      list.push({
        key: 'historical',
        label: t('panel.trendHistory'),
        points: histPoints,
        isPrimary: true,
        dashed: false,
      });
    }

    const statPoints = rows
      .filter((p) => p.model === model)
      .sort((a, b) => a.year - b.year);
    if (statPoints.length > 0) {
      list.push({
        key: model,
        label: t(`model.${model}`),
        points: lastHist ? [lastHist, ...statPoints] : statPoints,
        isPrimary: false,
        dashed: true,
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
  }, [cohortData, popTs.data, model, t]);

  const availablePyramidYears = useMemo(() => {
    if (!cohortData?.pyramids) return [];
    return Object.keys(cohortData.pyramids).sort();
  }, [cohortData]);

  const effectivePyramidYear =
    pyramidYear && cohortData?.pyramids?.[pyramidYear]
      ? pyramidYear
      : availablePyramidYears[availablePyramidYears.length - 1] || null;

  const projectedEndPoint = useMemo(() => {
    const series = cohortData?.annual_series;
    if (!series?.length) return null;
    const base = series[0];
    const end = series[series.length - 1];
    const deltaPct = base.people > 0 ? ((end.people - base.people) / base.people) * 100 : 0;
    return { ...end, deltaPct };
  }, [cohortData]);

  const isPresetActive = (preset) =>
    Math.abs(scenario.fertility - preset.fertility) < 0.001
    && Math.abs(scenario.mortality - preset.mortality) < 0.001
    && Math.abs(scenario.migration - preset.migration) < 0.001;

  const { sortedMetrics, bestMetricModel, activeMetric } = useMemo(() => {
    const valid = modelMetrics.filter((m) => typeof m?.mape === 'number');
    const sorted = [...valid].sort((a, b) => a.mape - b.mape);
    return {
      sortedMetrics: sorted,
      bestMetricModel: sorted[0]?.model || null,
      activeMetric: valid.find((m) => m.model === model) || null,
    };
  }, [modelMetrics, model]);

  const formatMetricInt = (val) => (
    typeof val === 'number'
      ? Math.round(val).toLocaleString(language === 'english' ? 'en-US' : 'ru-RU')
      : '—'
  );

  const demoData = demographics.data;

  return (
    <>
      <div className="panel-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={panelTab === 'overview'}
          className={`panel-tabs__btn${panelTab === 'overview' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('overview')}
        >
          {t('panel.tabOverview')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={panelTab === 'age'}
          className={`panel-tabs__btn${panelTab === 'age' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('age')}
        >
          {t('panel.tabAge')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={panelTab === 'urban'}
          className={`panel-tabs__btn${panelTab === 'urban' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('urban')}
        >
          {t('panel.tabUrban')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={panelTab === 'scenario'}
          className={`panel-tabs__btn${panelTab === 'scenario' ? ' is-active' : ''}`}
          onClick={() => setPanelTab('scenario')}
        >
          {t('panel.tabScenario')}
        </button>
      </div>

      <div className={`card-body${isFull ? ' card-body--full' : ''}`}>
        {panelTab === 'overview' && (
          <div className={`demographics-panel${isFull ? ' demographics-panel--grid' : ''}`}>
            <div className={`demographics-col${isFull ? ' demographics-card' : ''}`}>
              <TerritoryStats
                t={t}
                language={language}
                territoryId={territoryId}
                year={year}
                model={model}
                indicatorInfo={indicatorInfo}
                regionIds={regionIds}
                showTrend={showTrend}
              />
            </div>

            {popSeries.length > 0 && (
              <div className={`pop-trend-block${isFull ? ' demographics-card' : ''}`}>
                <div className="pop-trend-header">
                  <div className="section-label">{t('panel.populationDynamics')}</div>
                  {availableModels.length > 1 && (
                    <button
                      type="button"
                      className={`area-pill${compareModels ? ' is-active' : ''}`}
                      onClick={() => setCompareModels((v) => !v)}
                    >
                      {t('panel.compareModels')}
                    </button>
                  )}
                </div>
                <TimeSeriesChart
                  seriesList={popSeries}
                  selectedYear={year}
                  maxHistoricalYear={maxHistoricalYear}
                  width={isFull ? 760 : 420}
                  height={isFull ? 250 : 200}
                  t={t}
                />

                {sortedMetrics.length > 0 && (
                  <div className="model-accuracy-box">
                    <div className="model-accuracy-header">
                      <span className="model-accuracy-title">{t('model.accuracyTitle')}</span>
                      {(activeMetric?.evaluated_years || sortedMetrics[0]?.evaluated_years) && (
                        <span className="model-accuracy-period">
                          {t('model.accuracyBacktest', {
                            years: activeMetric?.evaluated_years || sortedMetrics[0].evaluated_years,
                          })}
                        </span>
                      )}
                    </div>

                    {compareModels ? (
                      <div className="model-accuracy-table-wrap">
                        <table className="model-accuracy-table">
                          <thead>
                            <tr>
                              <th scope="col">{t('controls.model')}</th>
                              <th scope="col" title={t('model.mapeHint')}>{t('model.mape')}</th>
                              <th scope="col" title={t('model.maeHint')}>{t('model.mae')}</th>
                              <th scope="col" title={t('model.rmseHint')}>{t('model.rmse')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sortedMetrics.map((m) => (
                              <tr
                                key={m.model}
                                className={m.model === model ? 'is-selected' : undefined}
                              >
                                <td className="model-accuracy-name">
                                  <div className="model-accuracy-name__inner">
                                    <span>{t(`model.${m.model}`)}</span>
                                    {m.model === bestMetricModel && (
                                      <span className="model-best-pill">{t('model.best')}</span>
                                    )}
                                  </div>
                                </td>
                                <td className="model-accuracy-num">{m.mape.toFixed(2)}%</td>
                                <td className="model-accuracy-num">{formatMetricInt(m.mae)}</td>
                                <td className="model-accuracy-num">{formatMetricInt(m.rmse)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : activeMetric && (
                      <div className="model-accuracy-single">
                        <span className="model-accuracy-stat">
                          <span>{t('model.mape')}</span>
                          <strong>{activeMetric.mape.toFixed(2)}%</strong>
                        </span>
                        <span className="model-accuracy-stat">
                          <span>{t('model.mae')}</span>
                          <strong>{formatMetricInt(activeMetric.mae)}</strong>
                        </span>
                        <span className="model-accuracy-stat">
                          <span>{t('model.rmse')}</span>
                          <strong>{formatMetricInt(activeMetric.rmse)}</strong>
                        </span>
                        {activeMetric.model === bestMetricModel && (
                          <span className="model-best-pill">{t('model.best')}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {panelTab === 'age' && (
          <div className={`demographics-panel${isFull ? ' demographics-panel--stack' : ''}`}>
            <div className={isFull ? 'demographics-card demographics-summary-bar' : 'demographics-col'}>
              {demoData && demoData.effective_year !== year && (
                <div className="breakdown-note">
                  {t('panel.breakdownYearNote')}: <strong>{demoData.effective_year}</strong>
                </div>
              )}

              {demoData?.available_area_types?.length > 1 && (
                <div className="area-pills">
                  {demoData.available_area_types.map((at) => (
                    <button
                      key={at}
                      type="button"
                      className={`area-pill${areaType === at ? ' is-active' : ''}`}
                      onClick={() => setAreaType(at)}
                    >
                      {areaLabel(at)}
                    </button>
                  ))}
                </div>
              )}

              {demographics.loading ? (
                <div className="skeleton-group" aria-busy="true">
                  <div className="skeleton skeleton--title" />
                  <div className="skeleton skeleton--chart" />
                </div>
              ) : demoData?.age_pyramid?.length > 0 ? (
                demoData.working_groups && (
                  <div className="working-block">
                    <div className="section-label">{t('panel.workingStructure')}</div>
                    <div className="stacked-bar">
                      <div className="bar-seg seg-youth" style={{ width: `${demoData.working_groups.under_working_pct || 0}%` }} />
                      <div className="bar-seg seg-working" style={{ width: `${demoData.working_groups.working_age_pct || 0}%` }} />
                      <div className="bar-seg seg-senior" style={{ width: `${demoData.working_groups.over_working_pct || 0}%` }} />
                    </div>
                    <div className="working-legend">
                      <span><i className="dot seg-youth" /> {t('panel.underWorking')}: <strong>{demoData.working_groups.under_working_pct}%</strong></span>
                      <span><i className="dot seg-working" /> {t('panel.workingAge')}: <strong>{demoData.working_groups.working_age_pct}%</strong></span>
                      <span><i className="dot seg-senior" /> {t('panel.overWorking')}: <strong>{demoData.working_groups.over_working_pct}%</strong></span>
                    </div>
                    {demoData.working_groups.dependency_ratio !== null && (
                      <div className="dependency-badge">
                        {t('panel.dependencyRatio')}: <strong>{demoData.working_groups.dependency_ratio}</strong> {t('panel.dependencyUnit')}
                      </div>
                    )}
                  </div>
                )
              ) : (
                <div className="empty-note">{t('panel.noBreakdown')}</div>
              )}
            </div>

            {!demographics.loading && demoData?.age_pyramid?.length > 0 && (
              <div className={isFull ? 'demographics-card' : undefined}>
                <div className="section-label">{t('panel.agePyramid')}</div>
                <AgePyramidChart cohorts={demoData.age_pyramid} wide={isFull} t={t} />
              </div>
            )}
          </div>
        )}

        {panelTab === 'urban' && (
          <div className={`demographics-panel${isFull ? ' demographics-panel--stack' : ''}`}>
            <div className={isFull ? 'demographics-card demographics-summary-bar' : 'demographics-col'}>
              {demoData && demoData.effective_year !== year && (
                <div className="breakdown-note">
                  {t('panel.breakdownYearNote')}: <strong>{demoData.effective_year}</strong>
                </div>
              )}

              {demographics.loading ? (
                <div className="skeleton-group" aria-busy="true">
                  <div className="skeleton skeleton--title" />
                  <div className="skeleton skeleton--chart" />
                </div>
              ) : demoData?.urban_rural ? (
                <>
                  <div className="urban-split-cards">
                    <div className="urban-stat">
                      <span className="urban-stat__label">{t('panel.urban')}</span>
                      <strong className="urban-stat__value urban-stat__value--urban">
                        {demoData.urban_rural.urban.toLocaleString()}
                      </strong>
                      <span className="urban-stat__share">{demoData.urban_rural.urban_share}%</span>
                    </div>
                    <div className="urban-stat">
                      <span className="urban-stat__label">{t('panel.rural')}</span>
                      <strong className="urban-stat__value urban-stat__value--rural">
                        {demoData.urban_rural.rural.toLocaleString()}
                      </strong>
                      <span className="urban-stat__share">{demoData.urban_rural.rural_share}%</span>
                    </div>
                  </div>

                  <div className="stacked-bar">
                    <div className="bar-seg seg-urban" style={{ width: `${demoData.urban_rural.urban_share || 0}%` }} />
                    <div className="bar-seg seg-rural" style={{ width: `${demoData.urban_rural.rural_share || 0}%` }} />
                  </div>
                </>
              ) : (
                <div className="empty-note">{t('panel.noBreakdown')}</div>
              )}
            </div>

            {!demographics.loading && demoData?.urban_rural && urbanSeries.length > 0 && (
              <div className={isFull ? 'demographics-card' : undefined}>
                <div className="section-label">{t('panel.urbanDynamics')}</div>
                <TimeSeriesChart
                  seriesList={urbanSeries}
                  selectedYear={Math.min(year, maxHistoricalYear)}
                  maxHistoricalYear={maxHistoricalYear}
                  width={isFull ? 960 : 420}
                  height={isFull ? 280 : 200}
                  t={t}
                />
              </div>
            )}
          </div>
        )}

        {panelTab === 'scenario' && (
          <div className={`demographics-panel scenario-panel${isFull ? ' demographics-panel--grid' : ''}`}>
            <div className="demographics-col">
              <div className={isFull ? 'demographics-card scenario-controls-card' : 'scenario-controls-card'}>
                <div className="scenario-presets-row">
                  <div className="area-pills">
                    {SCENARIO_PRESETS.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        className={`area-pill${isPresetActive(preset) ? ' is-active' : ''}`}
                        onClick={() => setScenario({
                          fertility: preset.fertility,
                          mortality: preset.mortality,
                          migration: preset.migration,
                        })}
                      >
                        {t(`scenario.${preset.key}`)}
                      </button>
                    ))}
                  </div>
                  {!isPresetActive(SCENARIO_PRESETS[0]) && (
                    <button
                      type="button"
                      className="link-button scenario-reset-btn"
                      onClick={() => setScenario(DEFAULT_SCENARIO)}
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

              {cohortData && projectedEndPoint && (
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
                      {projectedEndPoint.deltaPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="scenario-kpi">
                    <span className="scenario-kpi__label">{t('scenario.seniorShare')}</span>
                    <strong className="scenario-kpi__value">{projectedEndPoint.over_working_pct}%</strong>
                    <span className="scenario-kpi__sub">
                      {t('panel.dependencyRatio')}: {projectedEndPoint.dependency_ratio ?? '—'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="demographics-col">
              {cohort.loading && !cohortData ? (
                <div className="skeleton-group" aria-busy="true">
                  <div className="skeleton skeleton--title" />
                  <div className="skeleton skeleton--chart" />
                </div>
              ) : cohort.error && !cohortData ? (
                <div className="empty-note">{t('scenario.unavailable')}</div>
              ) : cohortData ? (
                <>
                  {scenarioSeries.length > 0 && (
                    <div className={isFull ? 'demographics-card' : undefined}>
                      <div className="section-label">{t('panel.populationDynamics')}</div>
                      <TimeSeriesChart
                        seriesList={scenarioSeries}
                        selectedYear={Math.max(year, cohortData.base_year)}
                        maxHistoricalYear={cohortData.base_year}
                        width={isFull ? 760 : 420}
                        height={isFull ? 240 : 200}
                        t={t}
                      />
                    </div>
                  )}

                  {effectivePyramidYear && cohortData.pyramids?.[effectivePyramidYear] && (
                    <div className={isFull ? 'demographics-card' : undefined}>
                      <div className="pop-trend-header">
                        <div className="section-label">{t('scenario.pyramidYear')}</div>
                        <div className="area-pills">
                          {availablePyramidYears.map((yr) => (
                            <button
                              key={yr}
                              type="button"
                              className={`area-pill${effectivePyramidYear === yr ? ' is-active' : ''}`}
                              onClick={() => setPyramidYear(yr)}
                            >
                              {yr}
                            </button>
                          ))}
                        </div>
                      </div>
                      <AgePyramidChart
                        cohorts={cohortData.pyramids[effectivePyramidYear]}
                        wide={isFull}
                        t={t}
                      />
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
