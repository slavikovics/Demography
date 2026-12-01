import { useEffect, useMemo, useState } from 'react';
import AgePyramidChart from './AgePyramidChart';
import { apiUrl, LAST_HISTORICAL_POPULATION_YEAR, MODELS } from './config';
import { useFetchJson } from './hooks';
import TerritoryStats from './TerritoryStats';
import TimeSeriesChart from './TimeSeriesChart';

/**
 * Shared 3-tab body used by both CountryCard (Republic of Belarus) and DistrictPanel (selected district):
 *   - Overview: TerritoryStats + Population Time Series (2010–2035) with confidence band & model comparison
 *   - Age: Working-age stacked bar, dependency ratio, area-type filter, and 17-cohort AgePyramidChart
 *   - Urban / Rural: Urbanization split + 2010–2025 Urban vs Rural dynamics chart
 */
export default function TerritoryDemographicsBody({
  t,
  language,
  territoryId,
  year,
  maxHistoricalYear = LAST_HISTORICAL_POPULATION_YEAR,
  model,
  availableModels = MODELS,
  indicatorInfo,
  regionIds,
  showTrend = false,
}) {
  const [panelTab, setPanelTab] = useState('overview'); // 'overview' | 'age' | 'urban'
  const [areaType, setAreaType] = useState('By all types');
  const [compareModels, setCompareModels] = useState(false);

  useEffect(() => {
    setAreaType('By all types');
  }, [territoryId]);

  const popTsUrl = territoryId && panelTab === 'overview'
    ? `${apiUrl}/population/timeseries/?territory_id=${territoryId}&gender=Total`
    : null;
  const demoUrl = territoryId && (panelTab === 'age' || panelTab === 'urban')
    ? `${apiUrl}/population/demographics/?territory_id=${territoryId}&year=${year}&area_type=${encodeURIComponent(areaType)}`
    : null;
  const urbanTsUrl = territoryId && panelTab === 'urban'
    ? `${apiUrl}/population/urban_rural_timeseries/?territory_id=${territoryId}`
    : null;

  const popTs = useFetchJson(popTsUrl);
  const demographics = useFetchJson(demoUrl);
  const urbanTs = useFetchJson(urbanTsUrl);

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
      </div>

      <div className="card-body">
        {panelTab === 'overview' && (
          <div className="demographics-panel">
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

            {popSeries.length > 0 && (
              <div className="pop-trend-block">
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
                  t={t}
                />
              </div>
            )}
          </div>
        )}

        {panelTab === 'age' && (
          <div className="demographics-panel">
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
              <>
                {demoData.working_groups && (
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
                )}

                <div>
                  <div className="section-label">{t('panel.agePyramid')}</div>
                  <AgePyramidChart cohorts={demoData.age_pyramid} t={t} />
                </div>
              </>
            ) : (
              <div className="empty-note">{t('panel.noBreakdown')}</div>
            )}
          </div>
        )}

        {panelTab === 'urban' && (
          <div className="demographics-panel">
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

                {urbanSeries.length > 0 && (
                  <div>
                    <div className="section-label">{t('panel.urbanDynamics')}</div>
                    <TimeSeriesChart
                      seriesList={urbanSeries}
                      selectedYear={Math.min(year, maxHistoricalYear)}
                      maxHistoricalYear={maxHistoricalYear}
                      t={t}
                    />
                  </div>
                )}
              </>
            ) : (
              <div className="empty-note">{t('panel.noBreakdown')}</div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
