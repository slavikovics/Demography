# Belarusian Demography

![Map](./images/map.jpg)
![Table](./images/table.jpg)
![Chat](./images/chat.jpg)

## Accomplished features
- Parsing SDMX-JSON datastructures and observations from Belstat (`2010–2025`), including full breakdowns by **age groups** (17 five-year cohorts + 3 working-age groups) and **area type** (Urban / Rural).
- Loading additional Belstat indicators (births, deaths, natural increase, marriages, divorces, migration, population density).
- Reconciled population and indicator forecasting (`Prophet`, `Linear Regression`, `Exponential Smoothing`) with confidence intervals and holdout backtesting metrics (`MAE`, `MAPE`, `RMSE`).
- FastAPI REST backend with Pydantic schemas, dynamic metadata, time series, population pyramid / urbanization endpoints, and CSV export.
- React frontend with interactive Leaflet district map, population pyramid & working-age breakdown, urban/rural dynamics, sortable/filterable table, and timeline playback.
- **Chat with the data:** an LLM agent (OpenRouter) answering natural-language questions via read-only tools served by an MCP server.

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
docker compose build
docker compose up -d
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
- **Rebuild forecasts only (e.g. all models or a specific subset):**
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

| CLI Flag | Env Variable | Purpose |
| :--- | :--- | :--- |
| `--fetch-all` | `BELSTAT_FETCH=true` | Fetch population (with full age & urban/rural breakdowns) + all extra indicators |
| `--fetch-population` | `BELSTAT_FETCH_POPULATION=true` | Fetch/update population data from Belstat |
| `--full-breakdowns` | `BELSTAT_FULL_BREAKDOWNS=true` | Include all 21 age groups and Urban/Rural breakdowns |
| `--fetch-indicators` | `BELSTAT_FETCH_INDICATORS=true` | Fetch/update additional Belstat indicators |
| `--rebuild-forecasts` | `REBUILD_FORECASTS=true` | Rebuild population & indicator forecasts |
| `--models ...` | — | Limit population forecast models (`prophet`, `linear`, `exponential`) |
| `--years ...` | — | Fetch/update only specified years (e.g. `--years 2025`) |
| `--force` | `BELSTAT_FORCE=true` | Bypass local cached JSON files and rebuild existing data |
| `--skip-download` | `SKIP_BELSTAT=true` | Never contact Belstat API (use existing `demography.db` only) |
| `--skip-forecasts` | `SKIP_FORECASTS=true` | Skip forecast generation |
| `--skip-api` | `SKIP_API=true` | Exit after data preparation without launching Uvicorn |

> To build the frontend against a custom API URL:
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

### Frontend
```bash
cd Frontend
npm ci
npm start                 # http://localhost:3000
```

---

## Chat with the Data (Agent + MCP)

The **Chat** tab lets you ask questions in natural language (*"Where was the birth rate highest in 2024?"*, *"Compare migration by region"*).
The answer is built strictly from the database: an LLM agent calls read-only tools exposed by the MCP server, and every tool call is streamed live in the UI.

```
Frontend (Chat tab) ──SSE──> FastAPI /chat/stream ──> agent loop (OpenRouter) ──MCP (streamable HTTP)──> mcp_server ──> demography.db (read-only)
```

### Setup
1. Create `data/.env` from [data/.env.example](./data/.env.example) and set `OPENROUTER_API_KEY`.
   `OPENROUTER_MODEL` defaults to `~deepseek/deepseek-v4-flash-latest` (or pin a specific model, e.g. `deepseek/deepseek-v4-flash`).
2. Optional: set `MCP_AUTH_TOKEN` (same value for API and MCP server) to require `Authorization: Bearer <token>`.

### MCP Tools
`list_indicators`, `search_territories`, `get_series`, `rank_territories`, `compare_years`, `region_totals`, `territory_profile`, and a restricted read-only `run_sql`.
The MCP server is standalone and can also be attached to external MCP clients, e.g.:
```bash
claude mcp add --transport http demography http://127.0.0.1:8000/mcp
```

---

## Checks & Tests

```bash
# Backend unit tests
PYTHONPATH=data pytest data/tests/test_api.py data/tests/test_forecast_and_parser.py -v

# MCP integration tests (requires populated demography.db with indicators)
PYTHONPATH=data pytest data/tests/test_mcp_tools.py -v

# Agent / OpenRouter probes
PYTHONPATH=data python3 -m scripts.probe_openrouter
PYTHONPATH=data python3 -m scripts.eval_agent

# Frontend tests & production build
cd Frontend && CI=true npm test -- --watchAll=false && npm run build
```
