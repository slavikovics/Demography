const API_URL = (process.env.REACT_APP_API_URL || "http://localhost:5000").replace(/\/+$/, "");

const responseCache = new Map();

function buildUrl(path, params = {}) {
  const url = new URL(`${API_URL}${path}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });
  return url.toString();
}

async function fetchJson(url, { signal, useCache = true } = {}) {
  if (useCache && responseCache.has(url)) {
    return responseCache.get(url);
  }

  const response = await fetch(url, { signal });
  if (!response.ok) {
    const error = new Error(`API request failed (${response.status}): ${url}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  if (useCache) {
    responseCache.set(url, data);
  }
  return data;
}

export function clearApiCache() {
  responseCache.clear();
}

export function fetchMetadata(signal) {
  return fetchJson(buildUrl("/metadata/"), { signal });
}

export function fetchPopulation(territoryId, year, model, signal) {
  return fetchJson(
    buildUrl("/population/", { territory_id: territoryId, year, model }),
    { signal }
  );
}

export function fetchTimeseries(territoryId, { gender = "Total", model } = {}, signal) {
  return fetchJson(
    buildUrl("/population/timeseries/", { territory_id: territoryId, gender, model }),
    { signal }
  );
}

export function fetchDemographics(territoryId, year, areaType = "By all types", signal) {
  return fetchJson(
    buildUrl("/population/demographics/", {
      territory_id: territoryId,
      year,
      area_type: areaType,
    }),
    { signal }
  );
}

export function fetchUrbanRuralTimeseries(territoryId, signal) {
  return fetchJson(
    buildUrl("/population/urban_rural_timeseries/", { territory_id: territoryId }),
    { signal }
  );
}

export function fetchMapSummary(year, model, level = "district", signal) {
  return fetchJson(
    buildUrl("/map/summary/", { year, model, level }),
    { signal }
  );
}

export function fetchPopulationTable(
  { year, model, sortBy = "people", sortOrder = "desc", level = "district", parentId, search },
  signal
) {
  return fetchJson(
    buildUrl("/population_table/", {
      year,
      model,
      sort_by: sortBy,
      sorting_direction: sortOrder,
      level,
      parent_id: parentId,
      search,
    }),
    { signal }
  );
}

export function fetchInterestingData(year, model, level = "district", signal) {
  return fetchJson(
    buildUrl("/population_table/interesting_data", { year, model, level }),
    { signal }
  );
}

export function getExportCsvUrl({
  year,
  model,
  sortBy = "people",
  sortOrder = "desc",
  level = "district",
  parentId,
  search,
}) {
  return buildUrl("/population_table/export", {
    year,
    model,
    sort_by: sortBy,
    sorting_direction: sortOrder,
    level,
    parent_id: parentId,
    search,
  });
}

export { API_URL };
