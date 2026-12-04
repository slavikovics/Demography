# Belarusian Demography

Interactive demographic analytics platform for the Republic of Belarus (`2010–2035`): district-level Belstat statistics, age & urban/rural breakdowns, statistical & cohort-component projections, side-by-side district comparison, and an MCP-backed AI chat assistant.

![Map Overview](./presentation/screenshots/01_map_main.png)

## Features

- **Full Belstat SDMX-JSON data (`2010–2025`):**
  - Population with **21 age codes** (17 five-year cohorts + 3 working-age groups) and **3 area types** (`Total / Urban / Rural`).
  - **14 additional indicators:** population density, births, deaths, natural increase, marriages, divorces (absolute & per 1,000), arrivals, departures, and net migration.
  - Regional city merging (10 cities of regional subordination merged with their surrounding districts) and dynamic oblast aggregation without double counting.
- **Forecasting & Demographic Modeling (`2026–2035`):**
  - Reconciled statistical models (`Prophet`, `Linear Regression`, `Exponential Smoothing`) with `Total = Males + Females` additivity, confidence intervals (`people_lower`..`people_upper`), and holdout backtesting metrics (`MAE`, `MAPE`, `RMSE`) displayed in the model selector and Overview tab.
  - **Cohort-component projection (`GET /population/cohort_projection/`):** interactive 5-year cohort model with fertility, mortality, and migration sliders, scenario presets, comparison against statistical forecasts, and projected age pyramids (`2025 / 2030 / 2035`).
- **Interactive Map, Table & Comparison (React + Vite + Leaflet + D3):**
  - Complete GeoJSON coverage of all **119 territories** (118 districts including Glusk `919205` and Dribin `919207`, plus Minsk city).
  - Quantile choropleth & legend for all indicators plus derived structural metrics (annual growth %, urbanization, senior share, demographic dependency ratio).
  - Unified 4-tab analytical panel (**Overview**, **Age**, **Urban / Rural**, **Scenario**) for both the Republic of Belarus and any selected district.
  - **Side-by-side comparison of 2–4 districts:** overlaid time series (`Index 2010 = 100%` or absolute values), key metrics table, and population pyramids.
  - **URL state sharing:** synchronizes tab, indicator, year, model, selected region, comparison list, and language (`RU`/`EN`) with the URL and provides a one-click copy-link button.
  - Filterable/sortable table (`Districts / Regions` toggle, oblast filter, CSV export, jump to map).
- **Chat with the Data (OpenRouter + MCP):**
  - Streaming SSE chat powered by **11 read-only MCP tools** (including age structure, urban/rural series, and demographic rankings) with live tool-call inspection and clickable territory chips that open districts directly on the map.

---

## Screenshots

### Age Pyramid & Working-Age Structure
![Age Pyramid](./presentation/screenshots/06_territory_age.png)

### Interactive Cohort-Component Scenario
![Cohort Scenario](./presentation/screenshots/04_scenario.png)

### Side-by-Side District Comparison
![District Comparison](./presentation/screenshots/08_compare.png)

### Data Table & Filters
![Table](./presentation/screenshots/09_table.png)

### AI Chat with MCP Tools & Map Links
![AI chat comparing population change and age structure across districts](./presentation/screenshots/10_chat.png)

---

## Quick Start with Docker (Recommended)

### 1. Clone and configure optional AI Chat

```bash
git clone https://github.com/slavikovics/Demography
cd Demography
cp data/.env.example data/.env   # optional: set OPENROUTER_API_KEY for the Chat tab
```

### 2. Build and start all services (`mcp`, `backend`, `frontend`)

```bash
docker compose up -d --build
```

- Frontend: `http://localhost:3001`
- Backend API / Swagger: `http://localhost:5000/docs`
- MCP server: internal to Docker network (`http://mcp:8000/mcp`)

> **Note about VPN & Belstat API:** `dataportal.belstat.gov.by` often blocks non-BY/VPN IP addresses.
> If `data/demography.db` is already prepared and you are launching with VPN **enabled**, pass `SKIP_BELSTAT=true` so the backend starts immediately without contacting Belstat:
> ```bash
> SKIP_BELSTAT=true docker compose up -d
> ```

### 3. Loading / Updating Data from Belstat via Docker

Disable VPN before syncing with Belstat, then use either the dedicated `sync` profile or `prepare` CLI flags inside the `backend` container:

- **Full sync (population 2010–2025 with all 21 age groups + Urban/Rural + all extra indicators + rebuild all forecasts):**
  ```bash
  docker compose --profile sync run --rm belstat-sync
  ```
- **Sync data only (skip slow Prophet/ETS forecasting):**
  ```bash
  docker compose run --rm backend python -m prepare --fetch-all --skip-forecasts --skip-api
  ```
- **Fetch only additional indicators (births, deaths, migration, marriages, divorces, density) and their forecasts:**
  ```bash
  docker compose run --rm backend python -m prepare --fetch-indicators --skip-api
  ```
- **Fetch only a specific new year (e.g. `2025`) with full breakdowns:**
  ```bash
  docker compose run --rm backend python -m prepare --fetch-population --full-breakdowns --years 2025 --skip-api
  ```
- **Rebuild forecasts only (all models or a specific subset):**
  ```bash
  docker compose run --rm backend python -m prepare --skip-download --rebuild-forecasts --skip-api
  docker compose run --rm backend python -m prepare --skip-download --rebuild-forecasts --models linear prophet --skip-api
  ```
- **Force fresh re-download ignoring cached Belstat JSON files:**
  ```bash
  docker compose run --rm backend python -m prepare --fetch-all --force --skip-api
  ```
- **Start Docker Compose and trigger a full sync on boot using environment variables:**
  ```bash
  BELSTAT_FETCH=true docker compose up -d
  ```

#### Supported `python -m prepare` flags & environment variables

| CLI Flag              | Env Variable                    | Purpose                                                                          |
|:----------------------|:--------------------------------|:---------------------------------------------------------------------------------|
| `--fetch-all`         | `BELSTAT_FETCH=true`            | Fetch population (with full age & urban/rural breakdowns) + all extra indicators |
| `--fetch-population`  | `BELSTAT_FETCH_POPULATION=true` | Fetch/update population data from Belstat                                        |
| `--full-breakdowns`   | `BELSTAT_FULL_BREAKDOWNS=true`  | Include all 21 age groups and Urban/Rural breakdowns                             |
| `--fetch-indicators`  | `BELSTAT_FETCH_INDICATORS=true` | Fetch/update additional Belstat indicators                                       |
| `--rebuild-forecasts` | `REBUILD_FORECASTS=true`        | Rebuild population & indicator forecasts                                         |
| `--models ...`        | —                               | Limit population forecast models (`prophet`, `linear`, `exponential`)            |
| `--years ...`         | —                               | Fetch/update only specified years (e.g. `--years 2025`)                          |
| `--force`             | `BELSTAT_FORCE=true`            | Bypass local cached JSON files and rebuild existing data                         |
| `--skip-download`     | `SKIP_BELSTAT=true`             | Never contact Belstat API (use existing `demography.db` only)                    |
| `--skip-forecasts`    | `SKIP_FORECASTS=true`           | Skip forecast generation                                                         |
| `--skip-api`          | `SKIP_API=true`                 | Exit after data preparation without launching Uvicorn                            |

> To build the frontend against a custom API URL (`VITE_API_URL` and `REACT_APP_API_URL` are both supported):
> ```bash
> REACT_APP_API_URL=http://your-host:5000 docker compose build frontend
> ```

---

## Launch Without Docker (Local Development)

### Backend & MCP server

```bash
cd data
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# 1. Load data & build forecasts (or pass --skip-download if demography.db already exists)
python3 -m prepare --fetch-all --skip-api

# 2. Start MCP server (terminal 1) and API server (terminal 2)
python3 -m mcp_server     # http://127.0.0.1:8000/mcp
python3 -m run            # http://localhost:5000
```

Alternatively, standalone scripts are available in `scripts/` (useful when downloading without VPN on the host machine):

```bash
python3 scripts/fetch_belstat_full.py     # downloads 2010–2025 full breakdowns to data/belstat_full/
python3 scripts/import_belstat_full.py    # imports into data/demography.db and rebuilds available forecasts
```

### Frontend (Vite)

```bash
cd Frontend
npm ci
npm run dev               # http://localhost:3000 (alias: npm start)
```

---

## Chat with the Data (Agent + MCP)

The **Chat** tab answers natural-language questions strictly from `demography.db`: an LLM agent calls read-only tools exposed by the MCP server, streams reasoning and tool results via SSE, and renders clickable district chips to jump straight to the map.

```
Frontend (Chat tab) ──SSE──> FastAPI /chat/stream ──> agent loop (OpenRouter) ──MCP (streamable HTTP)──> mcp_server ──> demography.db (read-only)
```

### Setup

1. Create `data/.env` from [data/.env.example](./data/.env.example) and set `OPENROUTER_API_KEY`.
   `OPENROUTER_MODEL` defaults to `~deepseek/deepseek-v4-flash-latest` (or pin a specific model).
2. Optional: set `MCP_AUTH_TOKEN` (same value for API and MCP server) to require `Authorization: Bearer <token>`.

### MCP Tools (11 total)

- **Core indicators & rankings:** `list_indicators`, `search_territories`, `get_series`, `rank_territories`, `compare_years`, `region_totals`, `territory_profile`.
- **Demographic breakdowns:** `get_age_structure`, `get_urban_rural`, `rank_demographics`.
- **Fallback:** restricted read-only `run_sql` (`SELECT` / `WITH` only, row and timeout limits).

The MCP server is standalone and can be attached to external MCP clients, e.g.:

```bash
claude mcp add --transport http demography http://127.0.0.1:8000/mcp
```

---

## Checks & Tests

```bash
# Full backend & MCP test suite (43 tests)
PYTHONPATH=data pytest data/tests -v

# Agent / OpenRouter probes
PYTHONPATH=data python3 -m scripts.probe_openrouter
PYTHONPATH=data python3 -m scripts.eval_agent

# Frontend tests (Vitest, 13 tests) & production build (Vite)
cd Frontend && npm test && npm run build
```

---

## Project Documentation

- [docs/CHANGES.md](./docs/CHANGES.md) — summary of 2026 updates in `master` and additions in `feat/demography-improvements`.
- [docs/PLAN.md](./docs/PLAN.md) — audit results, completed roadmap items, and remaining backlog.
