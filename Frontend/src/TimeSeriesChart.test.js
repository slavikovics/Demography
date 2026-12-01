import React from "react";
import { render, screen } from "@testing-library/react";
import TimeSeriesChart from "./TimeSeriesChart";
import { getTranslations } from "./i18n/translations";

describe("TimeSeriesChart", () => {
  const t = getTranslations("english");

  test("renders SVG chart and active year legend", () => {
    const seriesList = [
      {
        key: "historical",
        label: "Historical",
        points: [
          { year: 2022, people: 100000 },
          { year: 2023, people: 99500 },
          { year: 2024, people: 99000 },
        ],
        isPrimary: true,
        dashed: false,
      },
      {
        key: "prophet",
        label: "Prophet",
        points: [
          { year: 2024, people: 99000 },
          { year: 2025, people: 98500, people_lower: 97000, people_upper: 100000 },
        ],
        isPrimary: true,
        dashed: true,
      },
    ];

    render(
      <TimeSeriesChart
        seriesList={seriesList}
        selectedYear={2024}
        maxHistoricalYear={2024}
        t={t}
      />
    );

    expect(screen.getByRole("img")).toBeInTheDocument();
    expect(screen.getByText("2024:")).toBeInTheDocument();
  });

  test("renders empty state when seriesList is empty", () => {
    render(<TimeSeriesChart seriesList={[]} selectedYear={2024} t={t} />);
    expect(screen.getByText(t.noData)).toBeInTheDocument();
  });
});
