import React, { useEffect, useState } from "react";
import { fetchPopulation } from "./api/demographyApi";
import { getModelLabel, getTranslations } from "./i18n/translations";
import "./CountryOverview.css";

export default function CountryOverview({
  year,
  maxHistoricalYear = 2024,
  countryId = 699961,
  language = "russian",
  selectedModel = "prophet",
}) {
  const [countryData, setCountryData] = useState(null);
  const [loading, setLoading] = useState(false);

  const t = getTranslations(language);
  const isHistorical = year <= maxHistoricalYear;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      fetchPopulation(countryId, year, selectedModel, controller.signal)
        .then((data) => {
          setCountryData(data);
          setLoading(false);
        })
        .catch((err) => {
          if (err.name !== "AbortError") {
            console.error("Error fetching country data:", err);
            setCountryData(null);
            setLoading(false);
          }
        });
    }, 80);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [countryId, year, selectedModel]);

  const totalPopulation =
    countryData
      ?.filter((r) => r.gender === "Total" || r.gender === "Total Population")
      ?.reduce((sum, r) => sum + r.people, 0) || 0;

  const malePopulation =
    countryData
      ?.filter((r) => r.gender === "Males" || r.gender === "Male")
      ?.reduce((sum, r) => sum + r.people, 0) || 0;

  const femalePopulation =
    countryData
      ?.filter((r) => r.gender === "Females" || r.gender === "Female")
      ?.reduce((sum, r) => sum + r.people, 0) || 0;

  const femaleShare =
    totalPopulation > 0 ? ((femalePopulation / totalPopulation) * 100).toFixed(1) : null;

  return (
    <div className="country-overview-container">
      <div className="country-overview-popup">
        <div className="country-overview-header">
          <h4>{t.countryName}</h4>
          <div className="country-overview-meta">
            <div className="meta-item">
              <strong>{t.year}:</strong> {year}
            </div>
            <div className="meta-item">
              <span className={`data-badge ${isHistorical ? "badge-hist" : "badge-forecast"}`}>
                {isHistorical ? t.historicalBadge : getModelLabel(selectedModel, t)}
              </span>
            </div>
          </div>
        </div>

        <div className="country-overview-content">
          {loading ? (
            <div className="loading-state">
              <div className="loading-spinner" />
              <p>{t.loading}</p>
            </div>
          ) : countryData ? (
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
    </div>
  );
}
