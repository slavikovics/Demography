import { formatNumber, localeOf } from './format';

export default function ModelAccuracy({ t, language, metrics, model }) {
  if (!metrics.length) return null;
  const compact = new Intl.NumberFormat(localeOf(language), { notation: 'compact', maximumFractionDigits: 1 });
  const formatError = (value) => value == null ? '—' : compact.format(value);

  return (
    <section className="model-accuracy-box">
      <h3 className="territory-section__title">{t('territory.modelBacktest')}</h3>
      <p className="territory-section__scope">{t('territory.modelBacktestScope')}</p>
      <div className="model-accuracy-table-wrap">
        <table className="model-accuracy-table">
          <thead><tr>
            <th scope="col">{t('controls.model')}</th>
            <th scope="col" title={t('territory.evaluationPeriod')}>{t('territory.evaluationYears')}</th>
            <th scope="col" title={t('model.maeHint')}>{t('model.mae')}</th>
            <th scope="col" title={t('model.rmseHint')}>{t('model.rmse')}</th>
            <th scope="col" title={t('model.mapeHint')}>{t('model.mape')}</th>
          </tr></thead>
          <tbody>
            {metrics.map((metric) => {
              const modelName = t(`model.${metric.model}`);
              const shortName = ['linear', 'exponential'].includes(metric.model)
                ? t(`model.short.${metric.model}`) : modelName;
              const years = metric.evaluated_years;
              const shortYears = years?.replace(/^(?:19|20)(\d{2})[-–](?:19|20)(\d{2})$/, '$1–$2');
              return (
                <tr key={metric.model} className={metric.model === model ? 'is-selected' : undefined}>
                  <th scope="row" title={modelName} aria-label={modelName}>{shortName}</th>
                  <td title={years || undefined} aria-label={years || undefined}>{shortYears || '—'}</td>
                  <td title={formatNumber(metric.mae, language, 2)}>{formatError(metric.mae)}</td>
                  <td title={formatNumber(metric.rmse, language, 2)}>{formatError(metric.rmse)}</td>
                  <td title={metric.mape == null ? undefined : `${formatNumber(metric.mape, language, 2)}%`}>
                    {metric.mape == null ? '—' : `${formatNumber(metric.mape, language, 1)}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
