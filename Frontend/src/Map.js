import React, { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { fetchMapSummary } from "./api/demographyApi";
import CountryOverview from "./CountryOverview";
import DistrictDetailsPanel from "./DistrictDetailsPanel";
import DistrictLayer from "./DistrictLayer";
import MapLegend from "./MapLegend";
import { getFeatureAreaKm2, getFeatureCentroid } from "./utils/geoUtils";

function MapFocusController({ feature }) {
  const map = useMap();
  useEffect(() => {
    if (!feature) return;
    const center = getFeatureCentroid(feature);
    if (center) {
      map.flyTo(center, Math.max(map.getZoom(), 8), { duration: 0.6 });
    }
  }, [feature, map]);
  return null;
}

export default function BelarusDistrictMap({
  geoJson,
  year,
  maxHistoricalYear,
  countryId,
  language,
  selectedModel,
  selectedRegionId,
  onSelectRegion,
  metric,
  onMetricChange,
}) {
  const [summaryMap, setSummaryMap] = useState({});
  const [compareIds, setCompareIds] = useState([]);

  const featureById = useMemo(() => {
    const map = {};
    (geoJson?.features || []).forEach((ft) => {
      const rid = ft?.properties?.regionId;
      if (rid) map[rid] = ft;
    });
    return map;
  }, [geoJson]);

  const areaMap = useMemo(() => {
    const map = {};
    (geoJson?.features || []).forEach((ft) => {
      const rid = ft?.properties?.regionId;
      if (rid) map[rid] = getFeatureAreaKm2(ft);
    });
    return map;
  }, [geoJson]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchMapSummary(year, selectedModel, "district", controller.signal)
        .then((rows) => {
          const map = {};
          rows.forEach((row) => {
            map[row.id] = row;
          });
          setSummaryMap(map);
        })
        .catch((err) => {
          if (err.name !== "AbortError") {
            console.error("Failed to fetch map summary:", err);
          }
        });
    }, 80);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [year, selectedModel]);

  const selectedFeature = selectedRegionId ? featureById[selectedRegionId] || null : null;

  const handleFeatureSelect = (feature) => {
    const rid = feature?.properties?.regionId || null;
    onSelectRegion(rid);
  };

  const handleToggleCompare = (regionId) => {
    setCompareIds((prev) => {
      if (prev.includes(regionId)) {
        return prev.filter((id) => id !== regionId);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), regionId];
      }
      return [...prev, regionId];
    });
  };

  const handleClosePanel = () => {
    onSelectRegion(null);
    setCompareIds([]);
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <MapContainer
        center={[53.6, 28.0]}
        zoom={7}
        style={{
          width: "100%",
          height: "100%",
          position: "absolute",
          top: 0,
          left: 0,
        }}
        zoomControl={true}
        attributionControl={true}
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution="&copy; OpenStreetMap contributors"
        />

        <DistrictLayer
          geoJson={geoJson}
          summaryMap={summaryMap}
          areaMap={areaMap}
          metric={metric}
          language={language}
          selectedRegionId={selectedRegionId}
          compareIds={compareIds}
          onFeatureSelect={handleFeatureSelect}
        />

        <MapFocusController feature={selectedFeature} />
      </MapContainer>

      <CountryOverview
        year={year}
        maxHistoricalYear={maxHistoricalYear}
        countryId={countryId}
        language={language}
        selectedModel={selectedModel}
      />

      <MapLegend
        metric={metric}
        onMetricChange={onMetricChange}
        language={language}
      />

      <DistrictDetailsPanel
        selectedFeature={selectedFeature}
        summaryRecord={selectedRegionId ? summaryMap[selectedRegionId] : null}
        areaKm2={selectedRegionId ? areaMap[selectedRegionId] || 0 : 0}
        year={year}
        maxHistoricalYear={maxHistoricalYear}
        selectedModel={selectedModel}
        language={language}
        compareIds={compareIds}
        compareRecordsMap={summaryMap}
        onToggleCompare={handleToggleCompare}
        onClearCompare={() => setCompareIds([])}
        onClose={handleClosePanel}
      />
    </div>
  );
}
