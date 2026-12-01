import React, { useEffect, useMemo, useState } from "react";
import AgePyramidChart from "./AgePyramidChart";
import {
  fetchDemographics,
  fetchTimeseries,
  fetchUrbanRuralTimeseries,
} from "./api/demographyApi";
import { getModelLabel, getTerritoryName, getTranslations } from "./i18n/translations";
import TimeSeriesChart from "./TimeSeriesChart";
import "./DistrictDetailsPanel.css";

const MODELS = ["prophet", "linear", "exponential"];

export default function DistrictDetailsPanel({
  selectedFeature,
  summaryRecord,
  areaKm2,
  year,
  maxHistoricalYear,
  selectedModel,
  language,
  compareIds,
  compareRecordsMap,
  onToggleCompare,
  onClearCompare,
  onClose,
}) {
  const t = getTranslations(language);
  const [activeTab, setActiveTab] = useState("dynamics"); // 'dynamics' | 'age' | 'urban'
  const [areaType, setAreaType] = useState("By all types");
  const [timeseries, setTimeseries] = useState([]);
  const [demographics, setDemographics] = useState(null);
  const [urbanRuralTs, setUrbanRuralTs] = useState([]);
  const [compareSeriesMap, setCompareSeriesMap] = useState({});
  const [loadingTs, setLoadingTs] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [compareAllModels, setCompareAllModels] = useState(false);
  const [relativeCompare, setRelativeCompare] = useState(true);

  const regionId = selectedFeature?.properties?.regionId;
  const isHistoricalYear = year <= maxHistoricalYear;

  // Reset area type filter when switching district
  useEffect(() => {
    setAreaType("By all types");
  }, [regionId]);

  useEffect(() => {
    if (!regionId) {
      setTimeseries([]);
      setUrbanRuralTs([]);
      return undefined;
    }
    const controller = new AbortController();
    setLoadingTs(true);
    fetchTimeseries(regionId, { gender: "Total" }, controller.signal)
      .then((data) => {
        setTimeseries(data);
        setLoadingTs(false);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.error("Failed to fetch timeseries:", err);
          setTimeseries([]);
          setLoadingTs(false);
        }
      });

    fetchUrbanRuralTimeseries(regionId, controller.signal)
      .then((rows) => setUrbanRuralTs(rows))
      .catch((err) => {
        if (err.name !== "AbortError") {
          setUrbanRuralTs([]);
        }
      });

    return () => controller.abort();
  }, [regionId]);

  useEffect(() => {
    if (!regionId || (activeTab !== "age" && activeTab !== "urban")) {
      return undefined;
    }
    const controller = new AbortController();
    setLoadingDemo(true);
    fetchDemographics(regionId, year, areaType, controller.signal)
      .then((data) => {
        setDemographics(data);
        setLoadingDemo(false);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.error("Failed to fetch demographics:", err);
          setDemographics(null);
          setLoadingDemo(false);
        }
      });
    return () => controller.abort();
  }, [regionId, year, areaType, activeTab]);

  useEffect(() => {
    if (!compareIds || compareIds.length === 0) {
      setCompareSeriesMap({});
      return undefined;
    }
    const controller = new AbortController();
    Promise.all(
      compareIds.map((id) =>
        fetchTimeseries(id, { gender: "Total", model: selectedModel }, controller.signal)
          .then((pts) => [id, pts])
          .catch(() => [id, []])
      )
    ).then((entries) => {
      if (!controller.signal.aborted) {
        setCompareSeriesMap(Object.fromEntries(entries));
      }
    });
    return () => controller.abort();
  }, [compareIds, selectedModel]);

  const chartSeries = useMemo(() => {
    if (!timeseries.length) return [];
    const histPoints = timeseries
      .filter((p) => p.model === "historical")
      .sort((a, b) => a.year - b.year);
    const lastHist = histPoints[histPoints.length - 1];

    const list = [
      {
        key: "historical",
        label: t.historicalBadge,
        points: histPoints,
        isPrimary: true,
        dashed: false,
      },
    ];

    const modelsToShow = compareAllModels ? MODELS : [selectedModel];
    for (const mdl of modelsToShow) {
      const fPts = timeseries
        .filter((p) => p.model === mdl)
        .sort((a, b) => a.year - b.year);
      if (fPts.length > 0) {
        const joined = lastHist ? [lastHist, ...fPts] : fPts;
        list.push({
          key: mdl,
          label: getModelLabel(mdl, t),
          points: joined,
          isPrimary: mdl === selectedModel,
          dashed: true,
        });
      }
    }
    return list;
  }, [timeseries, compareAllModels, selectedModel, t]);

  const urbanRuralSeries = useMemo(() => {
    if (!urbanRuralTs.length) return [];
    const list = [];
    if (urbanRuralTs.some((p) => p.urban > 0)) {
      list.push({
        key: "urban",
        label: t.urban,
        color: "#4338ca",
        isPrimary: true,
        dashed: false,
        points: urbanRuralTs.map((p) => ({ year: p.year, people: p.urban })),
      });
    }
    if (urbanRuralTs.some((p) => p.rural > 0)) {
      list.push({
        key: "rural",
        label: t.rural,
        color: "#16a34a",
        isPrimary: true,
        dashed: false,
        points: urbanRuralTs.map((p) => ({ year: p.year, people: p.rural })),
      });
    }
    return list;
  }, [urbanRuralTs, t]);

  const comparisonChartSeries = useMemo(() => {
    if (!compareIds || compareIds.length === 0) return [];
    return compareIds
      .map((id) => {
        const pts = compareSeriesMap[id] || [];
        const byYear = new Map();
        pts.forEach((p) => {
          if (p.model === "historical" || p.model === selectedModel) {
            byYear.set(p.year, p);
          }
        });
        const merged = Array.from(byYear.values()).sort((a, b) => a.year - b.year);
        const rec = compareRecordsMap[id];
        return {
          key: `cmp-${id}`,
          label: getTerritoryName(rec, language) || `#${id}`,
          points: merged,
          isPrimary: id === regionId,
          dashed: false,
        };
      })
      .filter((s) => s.points.length > 0);
  }, [compareIds, compareSeriesMap, compareRecordsMap, selectedModel, language, regionId]);

  if (!selectedFeature && (!compareIds || compareIds.length === 0)) {
    return null;
  }

  const title = selectedFeature
    ? getTerritoryName(selectedFeature.properties, language)
    : t.comparisonTitle;

  const people = summaryRecord?.people ?? 0;
  const males = summaryRecord?.males ?? 0;
  const females = summaryRecord?.females ?? 0;
  const femaleShare = summaryRecord?.female_share;
  const growth = summaryRecord?.growth;
  const growthPct = summaryRecord?.growth_pct;
  const density = areaKm2 > 0 && people > 0 ? (people / areaKm2).toFixed(1) : null;
  const isInCompare = regionId ? compareIds.includes(regionId) : false;

  const areaLabel = (type) => {
    if (type === "Urban area") return t.areaUrban;
    if (type === "Rural area") return t.areaRural;
    return t.areaAll;
  };

  return (
    <aside className="details-panel" aria-label={title}>
      <div className="details-panel-header">
        <div>
          <h3>{title}</h3>
          <div className="details-panel-meta">
            <span className={`data-badge ${isHistoricalYear ? "badge-hist" : "badge-forecast"}`}>
              {isHistoricalYear
                ? t.historicalBadge
                : `${t.forecastBadge}: ${getModelLabel(selectedModel, t)}`}
            </span>
            <span className="details-year">{year}</span>
          </div>
        </div>
        <button
          type="button"
          className="details-close-btn"
          onClick={onClose}
          aria-label={t.close}
        >
          ×
        </button>
      </div>

      {selectedFeature && (
        <div className="details-tabs">
          <button
            type="button"
            className={activeTab === "dynamics" ? "active" : ""}
            onClick={() => setActiveTab("dynamics")}
          >
            {t.tabDynamics}
          </button>
          <button
            type="button"
            className={activeTab === "age" ? "active" : ""}
            onClick={() => setActiveTab("age")}
          >
            {t.tabAge}
          </button>
          <button
            type="button"
            className={activeTab === "urban" ? "active" : ""}
            onClick={() => setActiveTab("urban")}
          >
            {t.tabUrbanRural}
          </button>
        </div>
      )}

      <div className="details-panel-body">
        {selectedFeature && activeTab === "dynamics" && summaryRecord && (
          <>
            <div className="details-stats-grid">
              <div className="details-stat-card">
                <div className="details-stat-value">{people.toLocaleString()}</div>
                <div className="details-stat-label gender-total">{t.total}</div>
              </div>
              <div className="details-stat-card">
                <div
                  className={`details-stat-value ${
                    growth > 0 ? "val-pos" : growth < 0 ? "val-neg" : ""
                  }`}
                >
                  {growth !== null && growth !== undefined
                    ? `${growth > 0 ? "+" : ""}${growth.toLocaleString()} (${
                        growthPct > 0 ? "+" : ""
                      }${growthPct}%)`
                    : "—"}
                </div>
                <div className="details-stat-label">{t.yoyChange}</div>
              </div>
              <div className="details-stat-card">
                <div className="details-stat-value gender-male">{males.toLocaleString()}</div>
                <div className="details-stat-label">{t.male}</div>
              </div>
              <div className="details-stat-card">
                <div className="details-stat-value gender-female">{females.toLocaleString()}</div>
                <div className="details-stat-label">
                  {t.female} {femaleShare ? `(${femaleShare}%)` : ""}
                </div>
              </div>
              {density && (
                <div className="details-stat-card details-stat-wide">
                  <div className="details-stat-value">
                    {density} {t.peoplePerKm2}
                  </div>
                  <div className="details-stat-label">
                    {t.density} · {areaKm2.toLocaleString()} {t.km2}
                  </div>
                </div>
              )}
            </div>

            <div className="details-actions">
              <button
                type="button"
                className={`details-btn ${compareAllModels ? "active" : ""}`}
                onClick={() => setCompareAllModels((prev) => !prev)}
              >
                {t.compareModels}
              </button>
              {regionId && (
                <button
                  type="button"
                  className={`details-btn ${isInCompare ? "active" : ""}`}
                  onClick={() => onToggleCompare(regionId)}
                >
                  {isInCompare ? t.removeFromCompare : t.addToCompare}
                </button>
              )}
            </div>

            <div className="details-chart-section">
              <div className="details-section-title">{t.dynamicsTitle}</div>
              {loadingTs ? (
                <div className="chart-empty">{t.loading}</div>
              ) : (
                <TimeSeriesChart
                  seriesList={chartSeries}
                  selectedYear={year}
                  maxHistoricalYear={maxHistoricalYear}
                  t={t}
                />
              )}
            </div>
          </>
        )}

        {selectedFeature && activeTab === "age" && (
          <div className="demographics-tab">
            {demographics && demographics.effective_year !== year && (
              <div className="breakdown-note">
                {t.breakdownYearNote}: <strong>{demographics.effective_year}</strong>
              </div>
            )}

            {demographics?.available_area_types?.length > 1 && (
              <div className="area-pills">
                {demographics.available_area_types.map((at) => (
                  <button
                    key={at}
                    type="button"
                    className={`details-btn-sm ${areaType === at ? "active" : ""}`}
                    onClick={() => setAreaType(at)}
                  >
                    {areaLabel(at)}
                  </button>
                ))}
              </div>
            )}

            {loadingDemo ? (
              <div className="chart-empty">{t.loading}</div>
            ) : demographics?.age_pyramid?.length > 0 ? (
              <>
                {demographics.working_groups && (
                  <div className="working-groups-block">
                    <div className="details-section-title">{t.workingGroupsTitle}</div>
                    <div className="stacked-bar">
                      <div
                        className="bar-seg seg-youth"
                        style={{ width: `${demographics.working_groups.under_working_pct || 0}%` }}
                        title={`${t.underWorking}: ${demographics.working_groups.under_working_pct}%`}
                      />
                      <div
                        className="bar-seg seg-working"
                        style={{ width: `${demographics.working_groups.working_age_pct || 0}%` }}
                        title={`${t.workingAge}: ${demographics.working_groups.working_age_pct}%`}
                      />
                      <div
                        className="bar-seg seg-senior"
                        style={{ width: `${demographics.working_groups.over_working_pct || 0}%` }}
                        title={`${t.overWorking}: ${demographics.working_groups.over_working_pct}%`}
                      />
                    </div>
                    <div className="working-legend">
                      <span>
                        <i className="dot seg-youth" /> {t.underWorking}:{" "}
                        <strong>{demographics.working_groups.under_working_pct}%</strong>
                      </span>
                      <span>
                        <i className="dot seg-working" /> {t.workingAge}:{" "}
                        <strong>{demographics.working_groups.working_age_pct}%</strong>
                      </span>
                      <span>
                        <i className="dot seg-senior" /> {t.overWorking}:{" "}
                        <strong>{demographics.working_groups.over_working_pct}%</strong>
                      </span>
                    </div>
                    {demographics.working_groups.dependency_ratio !== null && (
                      <div className="dependency-badge">
                        {t.dependencyRatio}:{" "}
                        <strong>{demographics.working_groups.dependency_ratio}</strong>{" "}
                        {t.dependencyUnit}
                      </div>
                    )}
                  </div>
                )}

                <div className="details-chart-section">
                  <div className="details-section-title">{t.agePyramidTitle}</div>
                  <AgePyramidChart cohorts={demographics.age_pyramid} t={t} />
                </div>
              </>
            ) : (
              <div className="chart-empty">{t.noBreakdownData}</div>
            )}
          </div>
        )}

        {selectedFeature && activeTab === "urban" && (
          <div className="demographics-tab">
            {demographics && demographics.effective_year !== year && (
              <div className="breakdown-note">
                {t.breakdownYearNote}: <strong>{demographics.effective_year}</strong>
              </div>
            )}

            {loadingDemo ? (
              <div className="chart-empty">{t.loading}</div>
            ) : demographics?.urban_rural ? (
              <>
                <div className="details-stats-grid">
                  <div className="details-stat-card">
                    <div className="details-stat-value" style={{ color: "#4338ca" }}>
                      {demographics.urban_rural.urban.toLocaleString()}
                    </div>
                    <div className="details-stat-label">
                      {t.urban} ({demographics.urban_rural.urban_share}%)
                    </div>
                  </div>
                  <div className="details-stat-card">
                    <div className="details-stat-value" style={{ color: "#15803d" }}>
                      {demographics.urban_rural.rural.toLocaleString()}
                    </div>
                    <div className="details-stat-label">
                      {t.rural} ({demographics.urban_rural.rural_share}%)
                    </div>
                  </div>
                </div>

                <div className="stacked-bar">
                  <div
                    className="bar-seg seg-urban"
                    style={{ width: `${demographics.urban_rural.urban_share || 0}%` }}
                  />
                  <div
                    className="bar-seg seg-rural"
                    style={{ width: `${demographics.urban_rural.rural_share || 0}%` }}
                  />
                </div>

                <div className="details-chart-section">
                  <div className="details-section-title">{t.urbanRuralDynamics}</div>
                  <TimeSeriesChart
                    seriesList={urbanRuralSeries}
                    selectedYear={Math.min(year, maxHistoricalYear)}
                    maxHistoricalYear={maxHistoricalYear}
                    t={t}
                  />
                </div>
              </>
            ) : (
              <div className="chart-empty">{t.noBreakdownData}</div>
            )}
          </div>
        )}

        {compareIds && compareIds.length > 0 && (
          <div className="details-chart-section compare-section">
            <div className="details-section-header">
              <div className="details-section-title">
                {t.comparisonTitle} ({compareIds.length}/4)
              </div>
              <div className="compare-controls">
                <button
                  type="button"
                  className="details-btn-sm"
                  onClick={() => setRelativeCompare((prev) => !prev)}
                >
                  {relativeCompare ? t.absoluteValues : t.relativeToBase}
                </button>
                <button
                  type="button"
                  className="details-btn-sm"
                  onClick={onClearCompare}
                >
                  {t.clearComparison}
                </button>
              </div>
            </div>
            <TimeSeriesChart
              seriesList={comparisonChartSeries}
              selectedYear={year}
              maxHistoricalYear={maxHistoricalYear}
              isRelative={relativeCompare}
              t={t}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
