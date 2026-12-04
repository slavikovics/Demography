import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import IndicatorLegend from './IndicatorLegend';
import YearSlider from './YearSlider';
import { createT } from './i18n';

describe('IndicatorLegend and YearSlider gap-year UX', () => {
  const t = createT('russian');

  test('IndicatorLegend offers one-click jump to nearest available year on gap years', () => {
    const onYearChange = vi.fn();
    render(
      <IndicatorLegend
        t={t}
        language="russian"
        name="Число родившихся"
        unit="человек"
        buckets={[]}
        noData
        year={2023}
        availableYears={[2018, 2019, 2024, 2025]}
        onYearChange={onYearChange}
        signed={false}
      />
    );
    const jumpBtn = screen.getByRole('button', { name: /2024/ });
    fireEvent.click(jumpBtn);
    expect(onYearChange).toHaveBeenCalledWith(2024);
  });

  test('YearSlider marks years outside availableYears as unavailable', () => {
    const { container } = render(
      <YearSlider
        t={t}
        year={2024}
        onYearChange={() => {}}
        availableYears={[2019, 2024, 2025]}
        lastHistoricalYear={2025}
        sourceLabel="Белстат"
        minYear={2019}
        maxYear={2025}
      />
    );
    const unavailableLabels = Array.from(
      container.querySelectorAll('.tick--unavailable .tick__label')
    ).map((el) => el.textContent);
    expect(unavailableLabels).toEqual(['2020', '2021', '2022', '2023']);
  });
});
