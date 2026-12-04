# План улучшений и развития проекта Demography

Документ фиксирует результаты аудита, уже выполненные доработки (включая слияние с `master`: дополнительные показатели Белстата, MCP-сервер, ИИ-чат и редизайн интерфейса) и бэклог дальнейшего развития.

---

## 1. Критические баги и безопасность (выполнено)

- [x] **Устранены SQL-инъекции** в `data/repositories/population_repository.py` (параметризованные запросы `?`), добавлен whitelist таблиц в `data/data_storage/database.py` (`export_to_csv`).
- [x] **Исправлена обработка ошибок, валидация и CORS в FastAPI** (`data/api/main.py`): 404 больше не превращается в 500, `sort_by=None` обрабатывается корректно, исправлена комбинация CORS, унифицирован путь `/population_table/interesting_data`.
- [x] **Исправлен `data/prepare.py`:** корректная проверка пути БД, добавлены CLI-флаги и env-переменные для управления загрузкой с Белстата и пересчётом прогнозов (в т.ч. из Docker).
- [x] **Потокобезопасность SQLite:** `PRAGMA journal_mode=WAL`, `busy_timeout`, вычисления прогнозов в пуле потоков и пакетная запись в основном потоке.
- [x] **Docker и инфраструктура:** исправлен `Frontend/Dockerfile` (`ARG REACT_APP_API_URL`), обновлены `docker-compose.yaml`, `data/.dockerignore`, `Frontend/.dockerignore`, добавлен профиль `sync` и healthchecks.
- [x] **Парсер Белстата (`data/belstat_parser/`):** исправлено слияние городов областного подчинения с чисто сельскими районами (Могилёвский, Бобруйский), восстановление единичных пропусков трудоспособности, retry/timeout, словарь-индекс $O(1)$.

---

## 2. Качество данных, прогнозы и архитектура (выполнено)

- [x] **GeoJSON (`Frontend/src/belarus-districts.json`):** исправлен дубль `regionId: 919182` (`idx=72` переназначен на Глусский район `919205`), добавлен расчёт центроида и площади (`Frontend/src/utils/geoUtils.js`).
- [x] **Устранение двойного учёта территорий:** классификация уровней (`country`, `region`, `district`, `city_capital`, `city`), фильтрация без хака `rank = 2`, динамическая агрегация областей, добавлен фильтр `type_of_area = 'By all types'` в `data/mcp_server/tools.py`.
- [x] **Новые разрезы Белстата (2010–2025):** загружены и поддержаны в БД/API/UI 21 возрастной код (17 пятилетних когорт + 3 группы трудоспособности) и 3 типа местности (`Всего / Город / Село`), добавлены эндпоинты `/metadata/`, `/population/timeseries/`, `/population/demographics/`, `/population/urban_rural_timeseries/`, `/map/summary/`, `/population_table/export`.
- [x] **Улучшенное прогнозирование (`data/forecasts/population_forecast.py`):** половая реконсиляция (`Total = Males + Females`), доверительные интервалы (`people_lower`, `people_upper`), неотрицательность, бэктестинг (`model_metrics`: MAE, MAPE, RMSE).
- [x] **UI-интеграция:** в `DistrictPanel.js` добавлены вкладки **Обзор**, **Возраст** (`AgePyramidChart.js`, полоса трудоспособности, дем. нагрузка, фильтр `Все / Город / Село`) и **Город / Село** (доли и график динамики `2010–2025`); динамический диапазон лет (`2010–2035`) и выбор моделей из `/metadata/`.
- [x] **Тесты и CI:** добавлены `data/tests/test_api.py`, `data/tests/test_forecast_and_parser.py`, `Frontend/src/{AgePyramidChart,TimeSeriesChart}.test.js`, `Frontend/src/utils/geoUtils.test.js`, `.github/workflows/ci.yml`.

---

## 3. Бэклог дальнейшего развития

### 3.1. ИИ-чат и MCP-сервер (`data/mcp_server/`, `data/agent/`, `Frontend/src/Chat.js`)
- [x] **Доступ MCP к новым разрезам (возраст и город/село):** добавлены инструменты `get_age_structure`, `get_urban_rural` и `rank_demographics` (`urban_share`, `over_working_share`, `under_working_share`, `working_age_share`, `dependency_ratio`) + локализация карточек инструментов в чате.
- [x] **Обновить системный промпт (`data/agent/prompts.py`) и `indicator_catalog.py`:** актуализированы `LAST_HISTORICAL_POPULATION_YEAR = 2025`, `FORECAST_END_YEAR = 2035` и описания новых инструментов.
- [x] **Кликабельные чипы территорий в ответах ИИ-чата (`Frontend/src/ChatMessage.js`, `utils/territoryLinks.js`):** извлечение упомянутых в `tool_result` районов и переход к ним прямо на карту в один клик.
- [ ] **Встроенные мини-графики в ответах чата (`Frontend/src/Chat.js`):** отображение мини-графиков (динамика / топ-N) прямо в сообщении чата по данным `tool_result`.

### 3.2. Карта и визуализация (`Frontend/src/Map.js`, `CountryCard.js`)
- [x] **Хороплет-раскраска в режиме «Население» и производных метрик:** включена квантильная раскраска и легенда для численности населения, годового прироста (%), урбанизации (`urban_share`), доли старше трудоспособного (`over_working_share`) и коэффициента демографической нагрузки (`dependency_ratio`).
- [x] **Вкладки «Возраст» и «Город / Село» в `CountryCard.js` и график динамики населения во вкладке «Обзор»:** вынесен общий компонент `TerritoryDemographicsBody.js` с графиком динамики `2010–2035` (факт + прогноз + доверительный интервал + сравнение моделей), пирамидой и «Город / Село» для страны и каждого района.
- [x] **Полигон Дрибинского района (`919207`):** добавлен в `Frontend/src/belarus-districts.json` из OpenStreetMap (relation `70618`) с топологической подрезкой 5 соседних районов Могилёвской области без зазоров и перекрытий — карта покрывает все 119 территорий.
- [ ] **Слой областей (ADM1 GeoJSON: 6 областей + г. Минск):** переключение детализации `Районы / Области` на карте.

### 3.3. Прогнозирование и демографическое моделирование (ML / Data Science)
- [x] **Когортно-компонентная модель прогноза (Cohort-Component Projection):** реализован движок `data/forecasts/cohort_projection.py`, эндпоинт `GET /population/cohort_projection/` и интерактивная вкладка «Сценарий» в `TerritoryDemographicsBody.js` с ползунками рождаемости, смертности и миграции, пресетами («Базовый / Рост рождаемости / Без миграции»), сравнением со статистической моделью и прогнозными пирамидами `2025 / 2030 / 2035`.
- [x] **Визуализация точности моделей и доверительных интервалов в UI:** бейджи `MAPE` и подсветка лучшей модели добавлены в выпадающий список моделей (`Header.js`, `Select.js`), компактный блок `MAPE / MAE / RMSE` (с разворотом в таблицу при сравнении моделей) выведен во вкладке «Обзор» (`TerritoryDemographicsBody.js`), полосы доверительных интервалов (`people_lower`..`people_upper`) отрисовываются на `TimeSeriesChart.js`.
- [x] **Прогноз возрастной структуры и урбанизации** на `2026–2035` гг. (`data/forecasts/structural_forecast.py` — расчёт `urban_share`, `over_working_share` и `dependency_ratio` для карты и таблицы по когортной и трендовой моделям).
- [ ] **Иерархическая согласованность прогнозов (Bottom-Up / MinT):** согласование прогнозов районов, областей и республики.

### 3.4. Таблица и аналитический UX (`Frontend/src/BelarusDistrictTable.jsx`, `App.js`)
- [x] **Режим сравнения 2–4 районов бок о бок (`Frontend/src/ComparePanel.js`):** выбор районов из панели на карте или таблицы, плавающая панель сравнения, наложение графиков (`2010 = 100%` и абсолютные значения), сводная таблица метрик и половозрастные пирамиды рядом.
- [x] **Расширение таблицы:** фильтр по области, переключатель `Районы / Области`, дополнительные колонки в режиме «Население» (`Урбанизация, %`, `Дем. нагрузка`) + экспорт в CSV и переход на карту по клику на строку района.
- [x] **Шаринг состояния через URL (`Frontend/src/utils/urlState.js`, `App.js`, `Header.js`):** синхронизация параметров `?tab=...&indicator=...&year=...&model=...&region=...&compare=...&lang=...` через `history.replaceState` и `popstate`, кнопка копирования ссылки в шапке.
- [ ] **Тёмная тема** интерфейса.

### 3.5. Инженерия и эксплуатация
- [x] **Миграция фронтенда с CRA (`react-scripts`) на Vite + Vitest** (`Frontend/vite.config.js`, `Frontend/index.html`, `Frontend/package.json`, `Frontend/Dockerfile`, `.github/workflows/ci.yml`): сборка за ~1.3 с, тесты на Vitest, сохранена совместимость с `REACT_APP_API_URL` и `VITE_API_URL`.
- [x] **Фикстуры БД для MCP-тестов в CI:** добавлен самодостаточный набор `data/tests/test_mcp_demographics.py` (подключён в `.github/workflows/ci.yml`), а `data/tests/test_mcp_tools.py` корректно пропускается при отсутствии `indicators`; убраны дубли `Frontend/src/i18n/translations.js` и `Frontend/src/api/demographyApi.js`.
- [ ] **Nginx reverse-proxy в `docker-compose.yaml`:** единая точка входа (`frontend` + `/api/*` + `/chat/*` на одном порту) и кеширование read-only GET-ответов.
