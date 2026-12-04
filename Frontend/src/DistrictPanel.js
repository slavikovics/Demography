import TerritoryStats from './TerritoryStats';

function Badge({ source }) {
  return <span className={`badge badge--inline${source.isForecast ? ' badge--forecast' : ''}`}>{source.label}</span>;
}

// Компактная превью-панель выбранного района на карте (основные цифры + «Подробнее» и «+ Сравнить»)
export default function DistrictPanel({
  t,
  language,
  feature,
  year,
  model,
  indicatorInfo,
  regionIds,
  source,
  isCompared = false,
  compareFull = false,
  onToggleCompare,
  onOpenDetails,
  onClose,
}) {
  if (!feature) return null;
  const { shapeName, shapeNameRu, regionId } = feature.properties;
  const title = language === 'russian' && shapeNameRu ? shapeNameRu : shapeName;

  return (
    <aside className="side-panel" aria-label={title}>
      <header className="card-header">
        <div className="card-header__main">
          <h2 className="card-header__title">{title}</h2>
          <div className="card-header__meta">
            <span>{t('common.year')}: <strong>{year}</strong></span>
            <span className="card-header__region">
              <span>{t('common.regionId')}: <strong>{regionId}</strong></span>
              <Badge source={source} />
            </span>
          </div>
        </div>
        <button
          type="button"
          className="card-header__close"
          onClick={onClose}
          aria-label={t('common.close')}
          title={t('common.close')}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="card-body">
        <TerritoryStats
          t={t}
          language={language}
          territoryId={regionId}
          year={year}
          model={model}
          indicatorInfo={indicatorInfo}
          regionIds={regionIds}
          showTrend
        />
      </div>

      {(onOpenDetails || onToggleCompare) && (
        <footer className="side-panel__footer side-panel__footer--actions">
          {onOpenDetails && (
            <button
              type="button"
              className="expand-details-btn"
              onClick={() => onOpenDetails(regionId)}
            >
              <span>{t('panel.expandDetails')}</span>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {onToggleCompare && (
            <button
              type="button"
              className={`compare-toggle-btn compare-toggle-btn--block${isCompared ? ' is-active' : ''}`}
              disabled={!isCompared && compareFull}
              title={!isCompared && compareFull ? t('compare.limitReached') : undefined}
              onClick={() => onToggleCompare(regionId)}
            >
              {isCompared ? t('compare.added') : t('compare.add')}
            </button>
          )}
        </footer>
      )}
    </aside>
  );
}
