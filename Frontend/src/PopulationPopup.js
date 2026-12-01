import React from "react";
import { Popup } from "react-leaflet";
import { getModelLabel, getTerritoryName, getTranslations } from "./i18n/translations";
import { getFeatureCentroid } from "./utils/geoUtils";

export default function PopulationPopup({
  selectedFeature,
  populationData,
  loading,
  year,
  maxHistoricalYear = 2024,
  onClose,
  language = "russian",
  selectedModel = "prophet",
}) {
  if (!selectedFeature) return null;

  const t = getTranslations(language);
  const position = getFeatureCentroid(selectedFeature);
  const isHistorical = year <= maxHistoricalYear;

  const totalPopulation =
    populationData
      ?.filter((r) => r.gender === "Total" || r.gender === "Total Population")
      ?.reduce((sum, r) => sum + r.people, 0) || 0;

  const malePopulation =
    populationData
      ?.filter((r) => r.gender === "Males" || r.gender === "Male")
      ?.reduce((sum, r) => sum + r.people, 0) || 0;

  const femalePopulation =
    populationData
      ?.filter((r) => r.gender === "Females" || r.gender === "Female")
      ?.reduce((sum, r) => sum + r.people, 0) || 0;

  const femaleShare =
    totalPopulation > 0 ? ((femalePopulation / totalPopulation) * 100).toFixed(1) : null;

  return (
    <Popup position={position} onClose={onClose} className="custom-popup">
      <div className="population-popup">
        <div className="population-popup-header">
          <h3>{getTerritoryName(selectedFeature.properties, language)}</h3>
          <div className="population-popup-meta">
            <div className="meta-item">
              <strong>{t.year}:</strong> {year}
            </div>
            <div className="meta-item">
              <strong>{t.model}:</strong>{" "}
              {isHistorical ? t.historicalBadge : getModelLabel(selectedModel, t)}
            </div>
          </div>
        </div>

        <div className="population-popup-content">
          {loading ? (
            <div className="loading-state">
              <div className="loading-spinner" />
              <p>{t.loading}</p>
            </div>
          ) : populationData ? (
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-value">{totalPopulation.toLocaleString()}</div>
                <div className="stat-label gender-total">{t.total}</div>
              </div>
              <div className="stat-card">
                <div className="stat-value">
                  {femaleShare !== null ? `${femaleShare}%` : "—"}
                </div>
                <div className="stat-label">{t.femaleShare}</div>
              </div>
              <div className="stat-card">
                <div className="stat-value">{malePopulation.toLocaleString()}</div>
                <div className="stat-label gender-male">{t.male}</div>
              </div>
              <div className="stat-card">
                <div className="stat-value">{femalePopulation.toLocaleString()}</div>
                <div className="stat-label gender-female">{t.female}</div>
              </div>
            </div>
          ) : (
            <div className="no-data-state">
              <p>{t.noData}</p>
            </div>
          )}
        </div>
      </div>
    </Popup>
  );
}
