const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;

/**
 * Compute approximate centroid [lat, lng] of a GeoJSON Polygon/MultiPolygon ring.
 */
export function getFeatureCentroid(feature) {
  const geom = feature?.geometry;
  if (!geom || !geom.coordinates) return [53.7, 27.9];

  const ring =
    geom.type === "MultiPolygon" ? geom.coordinates[0]?.[0] : geom.coordinates[0];
  if (!ring || ring.length === 0) return [53.7, 27.9];

  let signedArea = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[i + 1];
    const cross = x0 * y1 - x1 * y0;
    signedArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }

  if (Math.abs(signedArea) < 1e-10) {
    const avgLon = ring.reduce((acc, pt) => acc + pt[0], 0) / ring.length;
    const avgLat = ring.reduce((acc, pt) => acc + pt[1], 0) / ring.length;
    return [avgLat, avgLon];
  }

  const areaFactor = 3 * signedArea;
  return [cy / areaFactor, cx / areaFactor];
}

/**
 * Approximate spherical polygon area in km^2 using ring excess formula.
 */
export function getFeatureAreaKm2(feature) {
  const geom = feature?.geometry;
  if (!geom || !geom.coordinates) return 0;

  const polygons =
    geom.type === "MultiPolygon" ? geom.coordinates : [geom.coordinates];

  let totalArea = 0;
  for (const poly of polygons) {
    const ring = poly[0];
    if (!ring || ring.length < 3) continue;
    let ringArea = 0;
    for (let i = 0; i < ring.length - 1; i += 1) {
      const [lon1, lat1] = ring[i];
      const [lon2, lat2] = ring[i + 1];
      ringArea +=
        (lon2 - lon1) *
        DEG_TO_RAD *
        (2 + Math.sin(lat1 * DEG_TO_RAD) + Math.sin(lat2 * DEG_TO_RAD));
    }
    totalArea += Math.abs((ringArea * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2);
  }
  return Math.round(totalArea);
}

/**
 * Compute choropleth color for a given metric and value.
 */
export function getChoroplethColor(metric, value) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "#cbd5e1";
  }

  if (metric === "growth_pct") {
    if (value <= -2.5) return "#b91c1c";
    if (value <= -1.5) return "#ef4444";
    if (value <= -0.5) return "#f87171";
    if (value < 0) return "#fecaca";
    if (value < 0.5) return "#bbf7d0";
    if (value < 1.5) return "#4ade80";
    return "#15803d";
  }

  if (metric === "density") {
    if (value >= 500) return "#1e3a8a";
    if (value >= 100) return "#1d4ed8";
    if (value >= 50) return "#2563eb";
    if (value >= 30) return "#3b82f6";
    if (value >= 18) return "#60a5fa";
    if (value >= 10) return "#93c5fd";
    return "#dbeafe";
  }

  if (metric === "female_share") {
    if (value >= 55) return "#831843";
    if (value >= 54) return "#be185d";
    if (value >= 53) return "#db2777";
    if (value >= 52) return "#f472b6";
    if (value >= 51) return "#fbcfe8";
    return "#e0f2fe";
  }

  if (metric === "urban_share") {
    if (value >= 90) return "#312e81";
    if (value >= 75) return "#4338ca";
    if (value >= 60) return "#6366f1";
    if (value >= 45) return "#818cf8";
    if (value >= 30) return "#a5b4fc";
    if (value >= 15) return "#c7d2fe";
    return "#eef2ff";
  }

  if (metric === "over_working_share") {
    if (value >= 32) return "#7c2d12";
    if (value >= 29) return "#c2410c";
    if (value >= 26) return "#ea580c";
    if (value >= 23) return "#fb923c";
    if (value >= 20) return "#fdba74";
    return "#ffedd5";
  }

  if (metric === "dependency_ratio") {
    if (value >= 85) return "#7f1d1d";
    if (value >= 78) return "#b91c1c";
    if (value >= 72) return "#dc2626";
    if (value >= 66) return "#f87171";
    if (value >= 60) return "#fca5a5";
    return "#fee2e2";
  }

  // Default: total population (quantile/log-friendly buckets for Belarusian districts)
  if (value >= 300000) return "#1e3a8a";
  if (value >= 120000) return "#1d4ed8";
  if (value >= 70000) return "#2563eb";
  if (value >= 40000) return "#3b82f6";
  if (value >= 25000) return "#60a5fa";
  if (value >= 15000) return "#93c5fd";
  return "#dbeafe";
}

export function getLegendBuckets(metric) {
  if (metric === "growth_pct") {
    return [
      { color: "#b91c1c", label: "< -2.5%" },
      { color: "#ef4444", label: "-2.5 .. -1.5%" },
      { color: "#f87171", label: "-1.5 .. -0.5%" },
      { color: "#fecaca", label: "-0.5 .. 0%" },
      { color: "#bbf7d0", label: "0 .. +0.5%" },
      { color: "#4ade80", label: "+0.5 .. +1.5%" },
      { color: "#15803d", label: "> +1.5%" },
    ];
  }
  if (metric === "density") {
    return [
      { color: "#dbeafe", label: "< 10" },
      { color: "#93c5fd", label: "10 – 18" },
      { color: "#60a5fa", label: "18 – 30" },
      { color: "#3b82f6", label: "30 – 50" },
      { color: "#2563eb", label: "50 – 100" },
      { color: "#1d4ed8", label: "100 – 500" },
      { color: "#1e3a8a", label: "> 500" },
    ];
  }
  if (metric === "female_share") {
    return [
      { color: "#e0f2fe", label: "< 51%" },
      { color: "#fbcfe8", label: "51 – 52%" },
      { color: "#f472b6", label: "52 – 53%" },
      { color: "#db2777", label: "53 – 54%" },
      { color: "#be185d", label: "54 – 55%" },
      { color: "#831843", label: "> 55%" },
    ];
  }
  if (metric === "urban_share") {
    return [
      { color: "#eef2ff", label: "< 15%" },
      { color: "#c7d2fe", label: "15 – 30%" },
      { color: "#a5b4fc", label: "30 – 45%" },
      { color: "#818cf8", label: "45 – 60%" },
      { color: "#6366f1", label: "60 – 75%" },
      { color: "#4338ca", label: "75 – 90%" },
      { color: "#312e81", label: "> 90%" },
    ];
  }
  if (metric === "over_working_share") {
    return [
      { color: "#ffedd5", label: "< 20%" },
      { color: "#fdba74", label: "20 – 23%" },
      { color: "#fb923c", label: "23 – 26%" },
      { color: "#ea580c", label: "26 – 29%" },
      { color: "#c2410c", label: "29 – 32%" },
      { color: "#7c2d12", label: "> 32%" },
    ];
  }
  if (metric === "dependency_ratio") {
    return [
      { color: "#fee2e2", label: "< 60" },
      { color: "#fca5a5", label: "60 – 66" },
      { color: "#f87171", label: "66 – 72" },
      { color: "#dc2626", label: "72 – 78" },
      { color: "#b91c1c", label: "78 – 85" },
      { color: "#7f1d1d", label: "> 85" },
    ];
  }
  return [
    { color: "#dbeafe", label: "< 15k" },
    { color: "#93c5fd", label: "15k – 25k" },
    { color: "#60a5fa", label: "25k – 40k" },
    { color: "#3b82f6", label: "40k – 70k" },
    { color: "#2563eb", label: "70k – 120k" },
    { color: "#1d4ed8", label: "120k – 300k" },
    { color: "#1e3a8a", label: "> 300k" },
  ];
}
