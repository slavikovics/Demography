import React from "react";
import { getTranslations } from "./i18n/translations";
import { getLegendBuckets } from "./utils/geoUtils";

export default function MapLegend({ metric, onMetricChange, language }) {
  const t = getTranslations(language);
  const buckets = getLegendBuckets(metric);

  return (
    <div className="map-controls-overlay">
      <select
        aria-label={t.legendTitle}
        className="map-metric-select"
        value={metric}
        onChange={(e) => onMetricChange(e.target.value)}
      >
        <option value="people">{t.metricPopulation}</option>
        <option value="growth_pct">{t.metricGrowth}</option>
        <option value="density">{t.metricDensity}</option>
        <option value="female_share">{t.metricFemaleShare}</option>
        <option value="urban_share">{t.metricUrbanShare}</option>
        <option value="over_working_share">{t.metricOverWorking}</option>
        <option value="dependency_ratio">{t.metricDependency}</option>
      </select>
      <div className="map-legend-items">
        {buckets.map((bucket) => (
          <div key={bucket.label} className="map-legend-item">
            <span
              className="map-legend-color"
              style={{ backgroundColor: bucket.color }}
            />
            <span>{bucket.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
