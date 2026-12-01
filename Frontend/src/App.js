import "./App.css";
import "./Scrollbars.css";
import React, { useEffect, useState } from "react";
import { fetchMetadata } from "./api/demographyApi";
import belarusGeoJson from "./belarus-districts.json";
import BelarusDistrictTable from "./BelarusDistrictTable";
import Header from "./Header";
import BelarusDistrictMap from "./Map";
import YearSlider from "./YearSlider";

function readInitialParam(key, fallback) {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get(key) || fallback;
  } catch {
    return fallback;
  }
}

function App() {
  const [metadata, setMetadata] = useState({
    min_year: 2010,
    max_historical_year: 2024,
    max_year: 2034,
    forecast_models: ["prophet", "linear", "exponential"],
    country_id: 699961,
    regions: [],
    model_metrics: [],
  });

  const [year, setYear] = useState(() => {
    const parsed = parseInt(readInitialParam("year", "2024"), 10);
    return Number.isNaN(parsed) ? 2024 : parsed;
  });
  const [selectedLanguage, setSelectedLanguage] = useState(() =>
    readInitialParam("lang", "russian")
  );
  const [selectedModel, setSelectedModel] = useState(() =>
    readInitialParam("model", "prophet")
  );
  const [selectedTab, setSelectedTab] = useState(() =>
    readInitialParam("tab", "map")
  );
  const [tableMode, setTableMode] = useState("all"); // 'total', 'gender', 'all'
  const [mapMetric, setMapMetric] = useState(() =>
    readInitialParam("metric", "people")
  );
  const [selectedRegionId, setSelectedRegionId] = useState(() => {
    const raw = readInitialParam("region", "");
    const parsed = parseInt(raw, 10);
    return Number.isNaN(parsed) ? null : parsed;
  });

  useEffect(() => {
    const controller = new AbortController();
    fetchMetadata(controller.signal)
      .then((data) => {
        setMetadata(data);
        setYear((prev) =>
          Math.min(data.max_year, Math.max(data.min_year, prev))
        );
        if (data.forecast_models && data.forecast_models.length > 0) {
          setSelectedModel((prev) =>
            data.forecast_models.includes(prev) ? prev : data.forecast_models[0]
          );
        }
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.error("Failed to fetch metadata:", err);
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams();
      params.set("tab", selectedTab);
      params.set("year", String(year));
      params.set("model", selectedModel);
      params.set("lang", selectedLanguage);
      if (selectedTab === "map" && mapMetric !== "people") {
        params.set("metric", mapMetric);
      }
      if (selectedRegionId) {
        params.set("region", String(selectedRegionId));
      }
      const nextUrl = `${window.location.pathname}?${params.toString()}`;
      window.history.replaceState(null, "", nextUrl);
    } catch {
      // Ignore history API restrictions in non-browser test environments
    }
  }, [selectedTab, year, selectedModel, selectedLanguage, mapMetric, selectedRegionId]);

  const handleLanguageChange = (event) => setSelectedLanguage(event.target.value);
  const handleModelChange = (event) => setSelectedModel(event.target.value);
  const handleTabChange = (event) => setSelectedTab(event.target.value);
  const handleTableModeChange = (mode) => setTableMode(mode);

  const handleSelectTerritoryFromTable = (territoryId) => {
    setSelectedRegionId(territoryId);
    setSelectedTab("map");
  };

  const isHistoricalYear = year <= metadata.max_historical_year;

  return (
    <div className="App">
      <Header
        selectedLanguage={selectedLanguage}
        onLanguageChange={handleLanguageChange}
        selectedModel={selectedModel}
        onModelChange={handleModelChange}
        availableModels={metadata.forecast_models}
        isHistoricalYear={isHistoricalYear}
        selectedTab={selectedTab}
        onTabChange={handleTabChange}
      />
      <div className="map-container">
        {selectedTab === "map" ? (
          <BelarusDistrictMap
            geoJson={belarusGeoJson}
            year={year}
            maxHistoricalYear={metadata.max_historical_year}
            countryId={metadata.country_id}
            selectedModel={selectedModel}
            language={selectedLanguage}
            selectedRegionId={selectedRegionId}
            onSelectRegion={setSelectedRegionId}
            metric={mapMetric}
            onMetricChange={setMapMetric}
          />
        ) : (
          <BelarusDistrictTable
            mode={tableMode}
            onModeChange={handleTableModeChange}
            selectedLanguage={selectedLanguage}
            year={year}
            maxHistoricalYear={metadata.max_historical_year}
            selectedModel={selectedModel}
            regions={metadata.regions}
            onSelectTerritory={handleSelectTerritoryFromTable}
          />
        )}
      </div>
      <footer className="year-slider-footer">
        <YearSlider
          year={year}
          onYearChange={setYear}
          minYear={metadata.min_year}
          maxHistoricalYear={metadata.max_historical_year}
          maxYear={metadata.max_year}
          language={selectedLanguage}
        />
      </footer>
    </div>
  );
}

export default App;
