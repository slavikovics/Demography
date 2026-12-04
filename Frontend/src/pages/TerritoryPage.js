import { useEffect, useMemo } from 'react';
import PageYearControl from './PageYearControl';
import TerritoryDemographicsBody from '../TerritoryDemographicsBody';
import {
  BELARUS_ID,
  DERIVED_METRIC_MAP,
  isDerivedMetric,
  MAX_YEAR,
  MIN_YEAR,
  POPULATION,
} from '../config';
import { useIndicatorValues, useMapSummary } from '../hooks';
import {
  derivedMetricLabel,
  derivedMetricUnit,
  indicatorName,
  isSigned,
} from '../indicators';
import './FullPage.css';

export default function TerritoryPage({
  t,
  language,
  territoryId,
  section: requestedSection = 'overview',
  onSectionChange,
  year,
  onYearChange,
  minYear = MIN_YEAR,
  maxYear = MAX_YEAR,
  maxHistoricalYear,
  indicatorHistoricalYear = maxHistoricalYear,
  model,
  availableModels,
  modelMetrics = [],
  indicators = [],
  indicator = POPULATION,
  geoJson,
  regions = [],
  districtNameById,
  isCompared = false,
  compareFull = false,
  onToggleCompare,
  onBackToMap,
}) {
  const isRepublic = territoryId === BELARUS_ID;
  const derivedMode = isDerivedMetric(indicator);
  const derivedMeta = DERIVED_METRIC_MAP[indicator] || null;
  const indicatorMeta = !derivedMode ? indicators.find((item) => item.code === indicator) : null;

  const section = indicator === POPULATION ? requestedSection : 'overview';
  useEffect(() => {
    if (section !== requestedSection) onSectionChange?.(section);
  }, [section, requestedSection, onSectionChange]);

  const overview = section === 'overview';
  const isForecast = overview && year > indicatorHistoricalYear;
  const sourceLabel = section === 'scenario'
    ? t('scenario.cohortModel')
    : t(isForecast ? 'source.forecast' : 'source.historical');

  const extData = useIndicatorValues(overview && !derivedMode ? indicator : null, year, model);
  const mapSummary = useMapSummary(overview && derivedMode && indicator !== POPULATION, year, model, 'all');
  const signed = isSigned(indicator);

  const regionIds = useMemo(
    () => (geoJson?.features || []).map((f) => f.properties?.regionId).filter(Boolean),
    [geoJson]
  );

  const activeValues = useMemo(() => {
    if (!derivedMode) return extData.values;
    if (!derivedMeta || indicator === POPULATION) return {};
    const out = {};
    const field = derivedMeta.field;
    mapSummary.rows.forEach((row) => {
      if (row[field] !== null && row[field] !== undefined) {
        out[row.id] = row[field];
      }
    });
    return out;
  }, [derivedMode, derivedMeta, indicator, extData.values, mapSummary.rows]);

  const indicatorInfo = useMemo(() => {
    if (!overview || indicator === POPULATION) return null;
    if (derivedMode) {
      return {
        code: indicator,
        name: derivedMetricLabel(indicator, t),
        unit: derivedMetricUnit(indicator, language),
        values: activeValues,
        noData: !mapSummary.loading && Object.keys(activeValues).length === 0,
        loading: mapSummary.loading,
        error: mapSummary.error,
        signed,
        isDerived: true,
      };
    }
    return {
      code: indicator,
      name: indicatorName(indicatorMeta, language),
      unit: extData.unit,
      values: extData.values,
      noData: extData.noData || Boolean(extData.error),
      loading: extData.loading,
      error: extData.error,
      signed,
      isDerived: false,
    };
  }, [overview, indicator, derivedMode, t, language, activeValues, mapSummary.loading, mapSummary.error, signed, indicatorMeta, extData]);

  const territoryTitle = useMemo(() => {
    if (isRepublic) return t('common.republic');
    if (districtNameById?.has(territoryId)) return districtNameById.get(territoryId);
    const region = regions.find((r) => r.id === territoryId);
    if (region) return language === 'english' ? (region.name_en || region.name_ru) : (region.name_ru || region.name_en);
    return `${t('common.regionId')} ${territoryId}`;
  }, [isRepublic, territoryId, districtNameById, regions, language, t]);

  const isDistrictOnMap = districtNameById?.has(territoryId);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onBackToMap(isDistrictOnMap ? territoryId : null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBackToMap, isDistrictOnMap, territoryId]);



  return (
    <div className="full-page territory-page">
      <div className="full-page__container">
        <header className="full-page__header">
          <div className="full-page__header-left">
            <button
              type="button"
              className="full-page__back-btn"
              onClick={() => onBackToMap(isDistrictOnMap ? territoryId : null)}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M10 3.5L5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{t('nav.backToMap')}</span>
            </button>
            <div className="full-page__titles">
              <h2 className="full-page__title">{territoryTitle}</h2>
              <div className="full-page__meta">
                <span>{t('common.regionId')}: <strong>{territoryId}</strong></span>
                <span className={`badge badge--inline${isForecast || section === 'scenario' ? ' badge--forecast' : ''}`}>
                  {sourceLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="full-page__header-right">
            {section !== 'scenario' && (
              <PageYearControl t={t} year={year} minYear={minYear} maxYear={maxYear} onChange={onYearChange} />
            )}
            {isDistrictOnMap && onToggleCompare && (
              <button
                type="button"
                className={`compare-toggle-btn${isCompared ? ' is-active' : ''}`}
                disabled={!isCompared && compareFull}
                title={!isCompared && compareFull ? t('compare.limitReached') : undefined}
                onClick={() => onToggleCompare(territoryId)}
              >
                {isCompared ? t('compare.added') : t('compare.add')}
              </button>
            )}
          </div>
        </header>

        <div className="territory-page__content">
          <TerritoryDemographicsBody
            key={territoryId}
            t={t}
            language={language}
            territoryId={territoryId}
            year={year}
            indicatorHistoricalYear={indicatorHistoricalYear}
            maxHistoricalYear={maxHistoricalYear}
            model={model}
            availableModels={availableModels}
            modelMetrics={modelMetrics}
            indicatorInfo={indicatorInfo}
            regionIds={regionIds}
            activeTab={section}
            onTabChange={onSectionChange}
            layout="full"
          />
        </div>
      </div>
    </div>
  );
}
