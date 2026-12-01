import React from "react";
import { getModelLabel, getTranslations } from "./i18n/translations";
import "./Header.css";

function Header({
  selectedLanguage,
  onLanguageChange,
  selectedModel,
  onModelChange,
  availableModels = ["prophet", "linear", "exponential"],
  isHistoricalYear = false,
  selectedTab,
  onTabChange,
}) {
  const t = getTranslations(selectedLanguage);

  const languages = [
    { value: "russian", label: t.russian },
    { value: "english", label: t.english },
  ];

  const models = availableModels.map((m) => ({
    value: m,
    label: getModelLabel(m, t),
  }));

  return (
    <header className="App-header">
      <h2 className="HeaderTitle">{t.title}</h2>

      <div className="header-controls">
        <div className="comboBox-container compact">
          <select
            id="language-select"
            aria-label="Language"
            className="comboBox compact"
            value={selectedLanguage}
            onChange={onLanguageChange}
          >
            {languages.map((lang) => (
              <option key={lang.value} value={lang.value}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <div
          className="comboBox-container compact"
          title={isHistoricalYear ? t.modelLockedHint : ""}
        >
          <select
            id="model-select"
            aria-label={t.model}
            className={`comboBox compact ${isHistoricalYear ? "comboBox-muted" : ""}`}
            value={selectedModel}
            onChange={onModelChange}
            disabled={isHistoricalYear}
          >
            {models.map((model) => (
              <option key={model.value} value={model.value}>
                {isHistoricalYear ? `${t.historicalBadge} (${model.label})` : model.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="header-links">
        <button
          type="button"
          className="Header-item Header-tab-btn"
          onClick={() =>
            onTabChange({ target: { value: selectedTab === "map" ? "table" : "map" } })
          }
        >
          {selectedTab === "map" ? t.table : t.map}
        </button>
        <a
          className="Header-item"
          href="https://github.com/slavikovics/Demography"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.github}
        </a>
        <a
          className="Header-item"
          href="https://dataportal.belstat.gov.by/osids/home-page"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.belstat}
        </a>
      </div>
    </header>
  );
}

export default Header;
