import './ComparePanel.css';

export const COMPARE_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea'];
export const MAX_COMPARE = 4;

export function buildDistrictNameMap(geoJson, language) {
  const map = new Map();
  (geoJson?.features || []).forEach((feat) => {
    const props = feat.properties || {};
    if (props.regionId) {
      const label = language === 'russian' && props.shapeNameRu
        ? props.shapeNameRu
        : (props.shapeName || props.shapeNameRu || String(props.regionId));
      map.set(props.regionId, label);
    }
  });
  return map;
}

export function CompareBar({
  t,
  compareIds,
  nameById,
  onRemove,
  onClear,
  onOpen,
}) {
  if (!compareIds.length) return null;

  return (
    <div className="compare-bar" role="region" aria-label={t('compare.title')}>
      <div className="compare-bar__chips">
        {compareIds.map((id, idx) => (
          <span key={id} className="compare-chip">
            <span
              className="compare-chip__dot"
              style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
            />
            <span className="compare-chip__label">{nameById.get(id) || id}</span>
            <button
              type="button"
              className="compare-chip__remove"
              onClick={() => onRemove(id)}
              aria-label={t('compare.remove')}
            >
              ×
            </button>
          </span>
        ))}
        {compareIds.length < 2 && (
          <span className="compare-bar__hint">{t('compare.needTwo')}</span>
        )}
      </div>
      <div className="compare-bar__actions">
        <button
          type="button"
          className="compare-btn compare-btn--primary"
          disabled={compareIds.length < 2}
          onClick={onOpen}
        >
          {t('compare.open', { count: compareIds.length })}
        </button>
        <button
          type="button"
          className="compare-btn compare-btn--ghost"
          onClick={onClear}
        >
          {t('compare.clear')}
        </button>
      </div>
    </div>
  );
}
