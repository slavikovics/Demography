import { useEffect, useMemo, useState } from 'react';
import AgePyramidChart from './AgePyramidChart';
import { apiUrl, LAST_HISTORICAL_POPULATION_YEAR } from './config';
import { useFetchJson } from './hooks';
import { getTranslations } from './i18n/translations';
import TerritoryStats from './TerritoryStats';
import TimeSeriesChart from './TimeSeriesChart';

function Badge({ source }) {
  return <span className={`badge${source.isForecast ? ' badge--forecast' : ''}`}>{source.label}</span>;
}

// Боковая панель выбранного района (обзор, половозрастная пирамида и город/село)
export default function DistrictPanel({
  t, language, feature, year, model, indicatorInfo, regionIds, source, onClose,
}) {
  const [panelTab, setPanelTab] = useState('overview'); // 'overview' | 'age' | 'urban'
  const [areaType, setAreaType] = useState('By all types');

  const regionId = feature?.properties?.regionId ?? null;

  useEffect(() => {
    setAreaType('By all types');
  }, [regionId]);

  const demoUrl = regionId && (panelTab === 'age' || panelTab === 'urban')
    ? `${apiUrl}/population/demographics/?territory_id=${regionId}&year=${year}&area_type=${encodeURIComponent(areaType)}`
    : null;
  const urbanTsUrl = regionId && panelTab === 'urban'
    ? `${apiUrl}/population/urban_rural_timeseries/?territory_id=${regionId}`
    : null;

  const demographics = useFetchJson(demoUrl);
  const urbanTs = useFetchJson(urbanTsUrl);

  const chartT = useMemo(() => getTranslations(language), [language]);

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

  if (!feature) return null;
  const { shapeName, shapeNameRu } = feature.properties;
  const title = language === 'russian' && shapeNameRu ? shapeNameRu : shapeName;

  const areaLabel = (value) => {
    if (value === 'Urban area') return t('panel.areaUrban');
    if (value === 'Rural area') return t('panel.areaRural');
    return t('panel.areaAll');
  };

  const demoData = demographics.data;

  return (
    <aside className="side-panel" aria-label={title}>
      <header className="card-header">
        <div className="card-header__main">
          <h2 className="card-header__title">{title}</h2>
          <div className="card-header__meta">
            <span>{t('common.year')}: <strong>{year}</strong></span>
            <span>{t('common.regionId')}: <strong>{regionId}</strong></span>
          </div>
          <Badge source={source} />
        </div>
        <button type="button" className="card-header__close" onClick={onClose}
                aria-label={t('common.close')} title={t('common.close')}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="panel-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={panelTab === 'overview'}
                className={`panel-tabs__btn${panelTab === 'overview' ? ' is-active' : ''}`}
                onClick={() => setPanelTab('overview')}>
          {t('panel.tabOverview')}
        </button>
        <button type="button" role="tab" aria-selected={panelTab === 'age'}
                className={`panel-tabs__btn${panelTab === 'age' ? ' is-active' : ''}`}
                onClick={() => setPanelTab('age')}>
          {t('panel.tabAge')}
        </button>
        <button type="button" role="tab" aria-selected={panelTab === 'urban'}
                className={`panel-tabs__btn${panelTab === 'urban' ? ' is-active' : ''}`}
                onClick={() => setPanelTab('urban')}>
          {t('panel.tabUrban')}
        </button>
      </div>

      <div className="card-body">
        {panelTab === 'overview' && (
          <TerritoryStats t={t} language={language} territoryId={regionId} year={year} model={model}
                          indicatorInfo={indicatorInfo} regionIds={regionIds} showTrend />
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
                  <AgePyramidChart cohorts={demoData.age_pyramid} t={chartT} />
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
                      selectedYear={Math.min(year, LAST_HISTORICAL_POPULATION_YEAR)}
                      maxHistoricalYear={LAST_HISTORICAL_POPULATION_YEAR}
                      t={chartT}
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
    </aside>
  );
}
