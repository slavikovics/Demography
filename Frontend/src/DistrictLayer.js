import React, { useMemo } from "react";
import { GeoJSON } from "react-leaflet";
import { getTerritoryName, getTranslations } from "./i18n/translations";
import { getChoroplethColor } from "./utils/geoUtils";

export default function DistrictLayer({
  geoJson,
  summaryMap,
  areaMap,
  metric,
  language,
  selectedRegionId,
  compareIds,
  onFeatureSelect,
}) {
  const t = getTranslations(language);

  const getMetricValue = (regionId) => {
    const rec = summaryMap[regionId];
    if (!rec) return null;
    if (metric === "growth_pct") return rec.growth_pct;
    if (metric === "female_share") return rec.female_share;
    if (metric === "urban_share") return rec.urban_share;
    if (metric === "over_working_share") return rec.over_working_share;
    if (metric === "dependency_ratio") return rec.dependency_ratio;
    if (metric === "density") {
      const area = areaMap[regionId];
      return area > 0 ? rec.people / area : null;
    }
    return rec.people;
  };

  const styleFeature = (feature) => {
    const regionId = feature.properties.regionId;
    const isSelected = regionId === selectedRegionId;
    const isCompared = compareIds?.includes(regionId);
    const val = getMetricValue(regionId);
    return {
      color: isSelected ? "#0f172a" : isCompared ? "#7c3aed" : "#334155",
      weight: isSelected ? 3 : isCompared ? 2.5 : 1,
      fillColor: getChoroplethColor(metric, val),
      fillOpacity: isSelected ? 0.85 : 0.68,
    };
  };

  const formatTooltipValue = (regionId) => {
    const rec = summaryMap[regionId];
    if (!rec) return t.noData;
    if (metric === "growth_pct") {
      return rec.growth_pct !== null && rec.growth_pct !== undefined
        ? `${rec.growth_pct > 0 ? "+" : ""}${rec.growth_pct}%`
        : "—";
    }
    if (metric === "female_share") {
      return rec.female_share !== null && rec.female_share !== undefined
        ? `${rec.female_share}%`
        : "—";
    }
    if (metric === "urban_share") {
      return rec.urban_share !== null && rec.urban_share !== undefined
        ? `${rec.urban_share}%`
        : "—";
    }
    if (metric === "over_working_share") {
      return rec.over_working_share !== null && rec.over_working_share !== undefined
        ? `${rec.over_working_share}%`
        : "—";
    }
    if (metric === "dependency_ratio") {
      return rec.dependency_ratio !== null && rec.dependency_ratio !== undefined
        ? `${rec.dependency_ratio} ${t.dependencyUnit}`
        : "—";
    }
    if (metric === "density") {
      const area = areaMap[regionId];
      return area > 0 ? `${(rec.people / area).toFixed(1)} ${t.peoplePerKm2}` : "—";
    }
    return rec.people.toLocaleString();
  };

  const onEachDistrict = (feature, layer) => {
    const regionId = feature.properties.regionId;
    const name = getTerritoryName(feature.properties, language);
    const valueStr = formatTooltipValue(regionId);

    layer.on({
      mouseover: (e) => {
        e.target.setStyle({
          weight: 2.5,
          fillOpacity: 0.88,
        });
      },
      mouseout: (e) => {
        e.target.setStyle(styleFeature(feature));
      },
      click: () => {
        if (regionId) {
          onFeatureSelect(feature);
        }
      },
    });

    if (name) {
      layer.bindTooltip(`<strong>${name}</strong><br/>${valueStr}`, {
        permanent: false,
        direction: "center",
        className: "district-label",
      });
    }
  };

  // Remount GeoJSON cleanly when language/metric/summary key changes so tooltips & colors stay synchronized
  const layerKey = useMemo(() => {
    const sampleKeys = Object.keys(summaryMap).length;
    const firstVal = Object.values(summaryMap)[0]?.people || 0;
    return `${language}-${metric}-${selectedRegionId || "none"}-${(compareIds || []).join(",")}-${sampleKeys}-${firstVal}`;
  }, [language, metric, selectedRegionId, compareIds, summaryMap]);

  return (
    <GeoJSON
      key={layerKey}
      data={geoJson}
      style={styleFeature}
      onEachFeature={onEachDistrict}
    />
  );
}
