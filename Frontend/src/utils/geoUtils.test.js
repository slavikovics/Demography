import belarusGeoJson from "../belarus-districts.json";
import {
  getChoroplethColor,
  getFeatureAreaKm2,
  getFeatureCentroid,
  getLegendBuckets,
} from "./geoUtils";

describe("geoUtils", () => {
  const squareFeature = {
    type: "Feature",
    properties: { regionId: 1 },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [27.0, 53.0],
          [28.0, 53.0],
          [28.0, 54.0],
          [27.0, 54.0],
          [27.0, 53.0],
        ],
      ],
    },
  };

  test("computes polygon centroid near center", () => {
    const [lat, lng] = getFeatureCentroid(squareFeature);
    expect(lat).toBeCloseTo(53.5, 2);
    expect(lng).toBeCloseTo(27.5, 2);
  });

  test("computes positive realistic area in km2", () => {
    const area = getFeatureAreaKm2(squareFeature);
    // 1x1 deg around 53.5N is roughly 7300 km2
    expect(area).toBeGreaterThan(6000);
    expect(area).toBeLessThan(8500);
  });

  test("returns distinct choropleth colors and legend buckets", () => {
    expect(getChoroplethColor("people", 500000)).toBe("#1e3a8a");
    expect(getChoroplethColor("people", 10000)).toBe("#dbeafe");
    expect(getChoroplethColor("growth_pct", 2.0)).toBe("#15803d");
    expect(getChoroplethColor("growth_pct", -3.0)).toBe("#b91c1c");
    expect(getChoroplethColor("people", null)).toBe("#cbd5e1");
    expect(getLegendBuckets("growth_pct").length).toBeGreaterThan(3);
  });

  test("belarus-districts.json contains all 119 unique territories including Dribin and Glusk", () => {
    const ids = belarusGeoJson.features.map((f) => f.properties.regionId);
    expect(ids).toHaveLength(119);
    expect(new Set(ids).size).toBe(119);

    const dribin = belarusGeoJson.features.find((f) => f.properties.regionId === 919207);
    const glusk = belarusGeoJson.features.find((f) => f.properties.regionId === 919205);
    expect(dribin).toBeDefined();
    expect(glusk).toBeDefined();
    const dribinArea = getFeatureAreaKm2(dribin);
    expect(dribinArea).toBeGreaterThan(700);
    expect(dribinArea).toBeLessThan(850);
  });
});
