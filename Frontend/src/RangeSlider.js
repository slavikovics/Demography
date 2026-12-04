import { useId } from 'react';
import './RangeSlider.css';

/**
 * Reusable custom range slider matching YearSlider's visual language
 * (blue-teal gradient fill, circular bordered thumb, baseline marker, clickable ticks).
 */
export default function RangeSlider({
  label,
  value,
  valueText,
  min,
  max,
  step = 1,
  baseline = null,
  ticks = [],
  size = 'full',
  onChange,
}) {
  const inputId = useId();
  const span = Math.max(1e-9, max - min);
  const clampShare = (v) => Math.min(1, Math.max(0, (v - min) / span));
  const share = clampShare(value);
  const baselineShare = baseline !== null ? clampShare(baseline) : null;
  const isModified = baseline !== null && Math.abs(value - baseline) > step * 0.25;

  const styleVars = {
    '--share': share,
    ...(baselineShare !== null ? { '--baseline-share': baselineShare } : {}),
  };

  return (
    <div
      className={`range-slider range-slider--${size}${isModified ? ' range-slider--modified' : ''}`}
      style={styleVars}
    >
      <div className="range-slider__header">
        <label className="range-slider__label" htmlFor={inputId}>
          {label}
        </label>
        <span className={`range-slider__value${isModified ? ' is-modified' : ''}`}>
          {valueText}
        </span>
      </div>

      <div className={`range-slider__track-area${ticks.length > 0 ? ' has-ticks' : ''}`}>
        <div className="range-slider__track" aria-hidden="true">
          <div className="range-slider__fill" />
          {baselineShare !== null && <div className="range-slider__baseline" />}
        </div>

        <input
          id={inputId}
          type="range"
          className="range-slider__input"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={valueText}
          onChange={(event) => onChange(Number(event.target.value))}
        />

        {ticks.length > 0 && (
          <div className="range-slider__ticks" aria-hidden="true">
            {ticks.map((tick) => {
              const tickShare = clampShare(tick.value);
              const isActive = Math.abs(value - tick.value) < step * 0.45;
              const isBase = baseline !== null && Math.abs(tick.value - baseline) < step * 0.45;
              return (
                <button
                  key={tick.value}
                  type="button"
                  tabIndex={-1}
                  className={
                    'range-tick'
                    + (isActive ? ' range-tick--active' : '')
                    + (isBase ? ' range-tick--baseline' : '')
                  }
                  style={{ '--tick-share': tickShare }}
                  onClick={() => onChange(tick.value)}
                >
                  <span className="range-tick__mark" />
                  <span className="range-tick__label">{tick.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
