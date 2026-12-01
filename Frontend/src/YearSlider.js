import React, { useEffect, useState } from "react";
import { getTranslations } from "./i18n/translations";

function YearSlider({
  year,
  onYearChange,
  minYear = 2010,
  maxHistoricalYear = 2024,
  maxYear = 2034,
  language = "russian",
}) {
  const [isPlaying, setIsPlaying] = useState(false);
  const t = getTranslations(language);

  const years = Array.from(
    { length: Math.max(1, maxYear - minYear + 1) },
    (_, i) => minYear + i
  );
  const totalSpan = Math.max(1, maxYear - minYear);
  const splitPercent = Math.min(
    100,
    Math.max(0, ((maxHistoricalYear - minYear) / totalSpan) * 100)
  );

  useEffect(() => {
    if (!isPlaying) return undefined;
    const interval = setInterval(() => {
      onYearChange((prev) => {
        if (prev >= maxYear) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 700);
    return () => clearInterval(interval);
  }, [isPlaying, maxYear, onYearChange]);

  const handleTogglePlay = () => {
    if (!isPlaying && year >= maxYear) {
      onYearChange(minYear);
    }
    setIsPlaying((prev) => !prev);
  };

  return (
    <div className="year-slider-container">
      <div className="year-slider-row">
        <button
          type="button"
          className="slider-play-btn"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? t.pause : t.play}
          title={isPlaying ? t.pause : t.play}
        >
          {isPlaying ? "❚❚" : "▶"}
        </button>

        <div className="year-slider">
          <div className="slider-zone-labels">
            <span className="zone-label zone-hist" style={{ width: `${splitPercent}%` }}>
              {t.historicalRange} ({minYear}–{maxHistoricalYear})
            </span>
            {maxYear > maxHistoricalYear && (
              <span
                className="zone-label zone-forecast"
                style={{ width: `${100 - splitPercent}%` }}
              >
                {t.forecastRange} ({maxHistoricalYear + 1}–{maxYear})
              </span>
            )}
          </div>

          <div className="slider-container">
            <input
              type="range"
              id="year"
              min={minYear}
              max={maxYear}
              value={year}
              onChange={(e) => {
                setIsPlaying(false);
                onYearChange(parseInt(e.target.value, 10));
              }}
              className="slider-input"
              style={{
                background: `linear-gradient(90deg, #3b82f6 0%, #3b82f6 ${splitPercent}%, #f59e0b ${splitPercent}%, #f59e0b 100%)`,
              }}
            />
            <div className="slider-ticks">
              {years.map((currentYear) => {
                const isForecast = currentYear > maxHistoricalYear;
                return (
                  <div
                    key={currentYear}
                    className={`slider-tick ${currentYear === year ? "active" : ""} ${
                      isForecast ? "forecast-tick" : ""
                    }`}
                    style={{
                      left: `${((currentYear - minYear) / totalSpan) * 100}%`,
                    }}
                  >
                    <span className="tick-label">{currentYear}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default YearSlider;
