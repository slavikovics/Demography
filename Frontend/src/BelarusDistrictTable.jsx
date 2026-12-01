import React, { useEffect, useMemo, useState } from "react";
import {
  fetchInterestingData,
  fetchPopulationTable,
  getExportCsvUrl,
} from "./api/demographyApi";
import { getTerritoryName, getTranslations } from "./i18n/translations";
import "./BelarusDistrictTable.css";

function formatSigned(val, suffix = "") {
  if (val === null || val === undefined) return "—";
  const prefix = val > 0 ? "+" : "";
  return `${prefix}${val.toLocaleString()}${suffix}`;
}

function BelarusDistrictTable({
  mode = "all",
  onModeChange,
  selectedLanguage = "russian",
  year,
  selectedModel,
  regions = [],
  onSelectTerritory,
}) {
  const t = getTranslations(selectedLanguage);
  const [data, setData] = useState([]);
  const [sortBy, setSortBy] = useState("people");
  const [sortOrder, setSortOrder] = useState("desc");
  const [level, setLevel] = useState("district"); // 'district' | 'region'
  const [selectedRegion, setSelectedRegion] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [interesting, setInteresting] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fields = useMemo(() => {
    const nameKey = selectedLanguage === "english" ? "name_en" : "name_ru";
    const base = [
      { key: nameKey, label: t.colName },
      { key: "people", label: t.colPeople },
    ];
    if (mode === "gender") {
      return [
        ...base,
        { key: "males", label: t.colMales },
        { key: "females", label: t.colFemales },
        { key: "female_share", label: t.colFemaleShare },
      ];
    }
    if (mode === "structure") {
      return [
        ...base,
        { key: "urban_share", label: t.colUrbanShare },
        { key: "under_working", label: t.colUnderWorking },
        { key: "working_age", label: t.colWorkingAge },
        { key: "over_working_share", label: t.colOverWorkingShare },
        { key: "dependency_ratio", label: t.colDependencyRatio },
      ];
    }
    if (mode === "all") {
      return [
        ...base,
        { key: "males", label: t.colMales },
        { key: "females", label: t.colFemales },
        { key: "female_share", label: t.colFemaleShare },
        { key: "urban_share", label: t.colUrbanShare },
        { key: "over_working_share", label: t.colOverWorkingShare },
        { key: "growth", label: t.colGrowth },
        { key: "growth_pct", label: t.colGrowthPct },
      ];
    }
    return [
      ...base,
      { key: "growth", label: t.colGrowth },
      { key: "growth_pct", label: t.colGrowthPct },
    ];
  }, [mode, selectedLanguage, t]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchPopulationTable(
      {
        year,
        model: selectedModel,
        sortBy,
        sortOrder,
        level,
        parentId: level === "district" && selectedRegion ? selectedRegion : undefined,
        search: debouncedSearch || undefined,
      },
      controller.signal
    )
      .then((rows) => {
        setData(rows);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.error("Failed to fetch table:", err);
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [sortBy, sortOrder, year, selectedModel, level, selectedRegion, debouncedSearch]);

  useEffect(() => {
    const controller = new AbortController();
    fetchInterestingData(year, selectedModel, level, controller.signal)
      .then((res) => setInteresting(res))
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.error("Failed to fetch highlights:", err);
          setInteresting(null);
        }
      });

    return () => controller.abort();
  }, [year, selectedModel, level]);

  const handleSort = (fieldKey) => {
    if (sortBy === fieldKey) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(fieldKey);
      setSortOrder(fieldKey.startsWith("name") ? "asc" : "desc");
    }
  };

  const exportUrl = getExportCsvUrl({
    year,
    model: selectedModel,
    sortBy,
    sortOrder,
    level,
    parentId: level === "district" && selectedRegion ? selectedRegion : undefined,
    search: debouncedSearch || undefined,
  });

  const renderCell = (row, key) => {
    const val = row[key];
    if (val === null || val === undefined) return "—";
    if (
      key === "people" ||
      key === "males" ||
      key === "females" ||
      key === "under_working" ||
      key === "working_age"
    ) {
      return val.toLocaleString();
    }
    if (
      key === "female_share" ||
      key === "urban_share" ||
      key === "over_working_share"
    ) {
      return `${val}%`;
    }
    if (key === "growth") {
      return (
        <span className={val > 0 ? "cell-pos" : val < 0 ? "cell-neg" : ""}>
          {formatSigned(val)}
        </span>
      );
    }
    if (key === "growth_pct") {
      return (
        <span className={val > 0 ? "cell-pos" : val < 0 ? "cell-neg" : ""}>
          {formatSigned(val, "%")}
        </span>
      );
    }
    return val;
  };

  const renderHighlight = (item, formatter) => {
    if (!item) return <span>—</span>;
    return (
      <span>
        {getTerritoryName(item, selectedLanguage)}: <strong>{formatter(item)}</strong>
      </span>
    );
  };

  return (
    <div className="table-page-container">
      <div className="table-main-container">
        <aside className="table-sidebar">
          <h3>{t.interesting}</h3>
          {interesting ? (
            <>
              <div className="data-item">
                <strong>{t.max}</strong>
                {renderHighlight(interesting.max_population, (i) =>
                  i.people.toLocaleString()
                )}
              </div>
              <div className="data-item">
                <strong>{t.min}</strong>
                {renderHighlight(interesting.min_population, (i) =>
                  i.people.toLocaleString()
                )}
              </div>
              <div className="data-item data-item-pos">
                <strong>{t.highGrowth}</strong>
                {renderHighlight(interesting.highest_growth, (i) =>
                  formatSigned(i.growth)
                )}
              </div>
              <div className="data-item data-item-neg">
                <strong>{t.lowGrowth}</strong>
                {renderHighlight(interesting.lowest_growth, (i) =>
                  formatSigned(i.growth)
                )}
              </div>
              <div className="data-item data-item-pos">
                <strong>{t.highGrowthPct}</strong>
                {renderHighlight(interesting.highest_growth_pct, (i) =>
                  formatSigned(i.growth_pct, "%")
                )}
              </div>
              <div className="data-item data-item-neg">
                <strong>{t.lowGrowthPct}</strong>
                {renderHighlight(interesting.lowest_growth_pct, (i) =>
                  formatSigned(i.growth_pct, "%")
                )}
              </div>
            </>
          ) : (
            <span>{t.loading}</span>
          )}
        </aside>

        <div className="table-content-area">
          <div className="table-wrapper">
            <div className="table-toolbar">
              <div className="toolbar-group">
                <input
                  type="search"
                  className="table-search-input"
                  placeholder={t.searchPlaceholder}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />

                <div className="segmented-control">
                  <button
                    type="button"
                    className={level === "district" ? "active" : ""}
                    onClick={() => setLevel("district")}
                  >
                    {t.levelDistrict}
                  </button>
                  <button
                    type="button"
                    className={level === "region" ? "active" : ""}
                    onClick={() => {
                      setLevel("region");
                      setSelectedRegion("");
                    }}
                  >
                    {t.levelRegion}
                  </button>
                </div>

                {level === "district" && regions.length > 0 && (
                  <select
                    aria-label={t.allRegions}
                    className="table-filter-select"
                    value={selectedRegion}
                    onChange={(e) => setSelectedRegion(e.target.value)}
                  >
                    <option value="">{t.allRegions}</option>
                    {regions.map((reg) => (
                      <option key={reg.id} value={reg.id}>
                        {getTerritoryName(reg, selectedLanguage)}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="toolbar-group">
                {onModeChange && (
                  <div className="segmented-control">
                    <button
                      type="button"
                      className={mode === "total" ? "active" : ""}
                      onClick={() => onModeChange("total")}
                    >
                      {t.modeTotal}
                    </button>
                    <button
                      type="button"
                      className={mode === "gender" ? "active" : ""}
                      onClick={() => onModeChange("gender")}
                    >
                      {t.modeGender}
                    </button>
                    <button
                      type="button"
                      className={mode === "structure" ? "active" : ""}
                      onClick={() => onModeChange("structure")}
                    >
                      {t.modeStructure}
                    </button>
                    <button
                      type="button"
                      className={mode === "all" ? "active" : ""}
                      onClick={() => onModeChange("all")}
                    >
                      {t.modeAll}
                    </button>
                  </div>
                )}

                <a className="table-export-btn" href={exportUrl} download>
                  {t.exportCsv}
                </a>
              </div>
            </div>

            <div className="table-meta-bar">
              <span>
                {t.recordsFound}: <strong>{data.length}</strong>
              </span>
            </div>

            <div className="table-scroll-container">
              <table className="data-table">
                <thead>
                  <tr>
                    {fields.map((field) => (
                      <th
                        key={field.key}
                        onClick={() => handleSort(field.key)}
                        className="table-header"
                      >
                        {field.label}
                        {sortBy === field.key
                          ? sortOrder === "asc"
                            ? " ▲"
                            : " ▼"
                          : ""}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={fields.length} className="loading-cell">
                        {t.loading}
                      </td>
                    </tr>
                  ) : data.length === 0 ? (
                    <tr>
                      <td colSpan={fields.length} className="loading-cell">
                        {t.noResults}
                      </td>
                    </tr>
                  ) : (
                    data.map((row, idx) => (
                      <tr
                        key={row.id || idx}
                        className={`${idx % 2 === 0 ? "even-row" : "odd-row"} ${
                          level === "district" && onSelectTerritory ? "clickable-row" : ""
                        }`}
                        title={level === "district" ? t.showOnMap : undefined}
                        onClick={() => {
                          if (level === "district" && onSelectTerritory) {
                            onSelectTerritory(row.id);
                          }
                        }}
                      >
                        {fields.map((field) => (
                          <td key={field.key}>{renderCell(row, field.key)}</td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default BelarusDistrictTable;
