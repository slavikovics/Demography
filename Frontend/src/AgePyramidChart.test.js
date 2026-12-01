import React from "react";
import { render, screen } from "@testing-library/react";
import AgePyramidChart from "./AgePyramidChart";
import { getTranslations } from "./i18n/translations";

describe("AgePyramidChart", () => {
  const t = getTranslations("english");

  test("renders pyramid SVG with cohorts", () => {
    const cohorts = [
      { age_group: "0 to 4 years of age", label: "0–4", males: 2400, females: 2300, total: 4700 },
      { age_group: "80 and over", label: "80+", males: 1200, females: 3100, total: 4300 },
    ];
    render(<AgePyramidChart cohorts={cohorts} t={t} />);
    expect(screen.getByRole("img")).toBeInTheDocument();
    expect(screen.getByText("0–4")).toBeInTheDocument();
    expect(screen.getByText("80+")).toBeInTheDocument();
  });

  test("renders fallback when cohorts are empty", () => {
    render(<AgePyramidChart cohorts={[]} t={t} />);
    expect(screen.getByText(t.noBreakdownData)).toBeInTheDocument();
  });
});
