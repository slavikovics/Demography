import { useCallback, useEffect, useMemo } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, ZoomControl, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import CountryCard from './CountryCard';
import DistrictLayer from './DistrictLayer';
import DistrictPanel from './DistrictPanel';
import IndicatorLegend from './IndicatorLegend';
import { DERIVED_METRIC_MAP, isDerivedMetric, POPULATION } from './config';
import { useIndicatorValues, useMapSummary } from './hooks';
import {
  buildColorScale,
  derivedMetricLabel,
  derivedMetricUnit,
  indicatorName,
  isSigned,
} from './indicators';
import { getFeatureCentroid } from './utils/geoUtils';
import './Map.css';

// Границы Беларуси: карта сразу показывает страну целиком в любом размере окна
const BELARUS_BOUNDS = [[51.2, 23.1], [56.2, 32.8]];

function FocusSelectedFeature({ feature }) {
  const map = useMap();
  useEffect(() => {
    if (!feature) return;
    const center = getFeatureCentroid(feature);
    if (center) {
      map.flyTo(center, Math.max(map.getZoom(), 7.5), { duration: 0.55 });
    }
  }, [feature, map]);
  return null;
}

export default function BelarusDistrictMap({
  t,
  geoJson,
  year,
  onYearChange,
  availableYears = null,
  maxHistoricalYear,
  model,
  availableModels,
  modelMetrics = [],
  language,
  indicators,
  indicator,
  source,
  selectedRegionId,
  onSelectRegion,
  compareIds = [],
  compareFull = false,
  onToggleCompare,
  onOpenTerritory,
}) {
  const derivedMode = isDerivedMetric(indicator);
  const derivedMeta = DERIVED_METRIC_MAP[indicator] || null;
  const indicatorMeta = !derivedMode ? indicators.find((item) => item.code === indicator) : null;

  const extData = useIndicatorValues(!derivedMode ? indicator : null, year, model);
  const mapSummary = useMapSummary(derivedMode, year, model, 'all');
  const signed = isSigned(indicator);

  const featureById = useMemo(() => {
    const map = {};
    geoJson.features.forEach((feature) => {
      const rid = feature.properties?.regionId;
      if (rid) map[rid] = feature;
    });
    return map;
  }, [geoJson]);

  const regionIds = useMemo(
    () => geoJson.features.map((feature) => feature.properties.regionId).filter(Boolean),
    [geoJson]
  );

  const activeValues = useMemo(() => {
    if (!derivedMode) return extData.values;
    const out = {};
    const field = derivedMeta.field;
    mapSummary.rows.forEach((row) => {
      if (row[field] !== null && row[field] !== undefined) {
        out[row.id] = row[field];
      }
    });
    return out;
  }, [derivedMode, derivedMeta, extData.values, mapSummary.rows]);

  const loading = derivedMode ? mapSummary.loading : extData.loading;
  const noData = derivedMode
    ? (!loading && Object.keys(activeValues).length === 0)
    : (extData.noData || Boolean(extData.error));

  const colorScale = useMemo(
    () => buildColorScale(activeValues, signed, regionIds),
    [activeValues, signed, regionIds]
  );

  const unit = derivedMode ? derivedMetricUnit(indicator, language) : extData.unit;
  const metricTitle = derivedMode
    ? derivedMetricLabel(indicator, t)
    : indicatorName(indicatorMeta, language);

  // Для режима «Население» показываем легенду карты, но не дублируем карточку показателя над блоком населения
  const indicatorInfo = useMemo(() => {
    if (!derivedMode && indicatorMeta) {
      return {
        code: indicator,
        name: metricTitle,
        unit,
        values: activeValues,
        noData,
        signed,
      };
    }
    if (derivedMode && indicator !== POPULATION) {
      return {
        code: indicator,
        name: metricTitle,
        unit,
        values: activeValues,
        noData,
        signed,
        isDerived: true,
      };
    }
    return null;
  }, [derivedMode, indicatorMeta, indicator, metricTitle, unit, activeValues, noData, signed]);

  // Balanced SVG viewport padding avoids clipping during pan/flyTo without 25x paint overhead
  const svgRenderer = useMemo(() => L.svg({ padding: 0.5 }), []);

  const handleFeatureSelect = useCallback(
    (feat) => onSelectRegion(feat?.properties?.regionId ?? null),
    [onSelectRegion]
  );

  const selectedFeature = selectedRegionId ? featureById[selectedRegionId] || null : null;

  return (
    <div className={`map-stage${selectedFeature ? ' map-stage--panel' : ''}`}>
      <MapContainer
        bounds={BELARUS_BOUNDS}
        boundsOptions={{ padding: [24, 24] }}
        minZoom={5}
        /* Generous margin around Belarus so border districts center cleanly at zoom 7.5 on wide screens without maxBounds snap-back */
        maxBounds={[[45, 12], [62, 44]]}
        zoomSnap={0.25}
        zoomControl={false}
        attributionControl={false}
        renderer={svgRenderer}
        className="map-canvas"
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <ZoomControl position="bottomright" />
        <DistrictLayer
          geoJson={geoJson}
          language={language}
          selectedId={selectedRegionId}
          onFeatureSelect={handleFeatureSelect}
          colorOf={colorScale.colorOf}
          values={activeValues}
          noData={noData}
          unit={unit}
          renderer={svgRenderer}
        />
        <FocusSelectedFeature feature={selectedFeature} />
      </MapContainer>

      <div className="map-overlay map-overlay--left">
        <CountryCard
          t={t}
          language={language}
          year={year}
          model={model}
          indicatorInfo={indicatorInfo}
          source={source}
          onOpenDetails={onOpenTerritory}
        />
        {!loading && (
          <IndicatorLegend
            t={t}
            language={language}
            name={metricTitle}
            unit={unit}
            buckets={colorScale.buckets}
            noData={noData}
            year={year}
            availableYears={availableYears}
            onYearChange={onYearChange}
            signed={signed}
          />
        )}
      </div>

      {selectedFeature ? (
        <div className="map-overlay map-overlay--right">
          <DistrictPanel
            t={t}
            language={language}
            feature={selectedFeature}
            year={year}
            model={model}
            indicatorInfo={indicatorInfo}
            regionIds={regionIds}
            source={source}
            isCompared={compareIds.includes(selectedFeature.properties.regionId)}
            compareFull={compareFull}
            onToggleCompare={onToggleCompare}
            onOpenDetails={onOpenTerritory}
            onClose={() => onSelectRegion(null)}
          />
        </div>
      ) : (
        <div className="map-hint" role="note">{t('panel.hint')}</div>
      )}
    </div>
  );
}
