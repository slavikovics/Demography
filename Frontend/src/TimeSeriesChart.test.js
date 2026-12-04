import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import TimeSeriesChart from './TimeSeriesChart';
import { createT } from './i18n';

describe('TimeSeriesChart', () => {
  const t = createT('english');

  test('renders SVG chart, active year legend, and updates readout on hover', () => {
    const seriesList = [
      {
        key: 'historical',
        label: 'Historical',
        points: [
          { year: 2022, people: 100000 },
          { year: 2023, people: 99500 },
          { year: 2024, people: 99000 },
        ],
        isPrimary: true,
        dashed: false,
      },
      {
        key: 'prophet',
        label: 'Prophet',
        points: [
          { year: 2024, people: 99000 },
          { year: 2025, people: 98500, people_lower: 97000, people_upper: 100000 },
        ],
        isPrimary: true,
        dashed: true,
      },
    ];

    const { container } = render(
      <TimeSeriesChart
        seriesList={seriesList}
        selectedYear={2024}
        maxHistoricalYear={2024}
        t={t}
      />
    );

    const svg = screen.getByRole('img');
    expect(svg).toBeInTheDocument();
    expect(screen.getByText('2024:')).toBeInTheDocument();

    const hoverTargets = container.querySelectorAll('rect[fill="transparent"]');
    expect(hoverTargets.length).toBe(4);
    fireEvent.mouseEnter(hoverTargets[0]);
    expect(screen.getByText('2022:')).toBeInTheDocument();

    fireEvent.mouseLeave(svg);
    expect(screen.getByText('2024:')).toBeInTheDocument();
  });

  test('renders empty state when seriesList is empty', () => {
    render(<TimeSeriesChart seriesList={[]} selectedYear={2024} t={t} />);
    expect(screen.getByText(t('panel.trendEmpty'))).toBeInTheDocument();
  });
});
