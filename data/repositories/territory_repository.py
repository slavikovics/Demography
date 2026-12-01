import logging
import sqlite3
from typing import List, Optional, Tuple

logger = logging.getLogger(__name__)

COUNTRY_ID = 699961
MINSK_CITY_ID = 919071

# Regional-subordination cities merged into their surrounding districts by Belstat parser
MERGED_REGIONAL_CITY_IDS = frozenset(
    {
        919092,  # г. Брест
        919093,  # г. Барановичи
        919094,  # г. Пинск
        919118,  # г. Витебск
        919119,  # г. Новополоцк
        919145,  # г. Гомель
        919165,  # г. Гродно
        919200,  # г. Жодино
        919224,  # г. Могилев
        919225,  # г. Бобруйск
        1339348,  # г. Полоцк (2010-2012)
        1339351,  # Оршанский горсовет (2010-2012)
    }
)


def classify_territory_level(
    territory_id: int,
    parent_id: Optional[int],
    name_ru: Optional[str],
    name_en: Optional[str],
) -> str:
    if territory_id == COUNTRY_ID or parent_id is None:
        return "country"
    if territory_id == MINSK_CITY_ID:
        return "city_capital"
    if parent_id == COUNTRY_ID:
        return "region"
    if territory_id in MERGED_REGIONAL_CITY_IDS:
        return "city"
    en_lower = (name_en or "").lower()
    ru_lower = (name_ru or "").lower()
    if "non-distributed" in en_lower or "не распределено" in ru_lower:
        return "other"
    if parent_id == MINSK_CITY_ID:
        return "city_district"
    return "district"


class TerritoryRepository:
    def __init__(self, db_path: str):
        self.db_path = db_path

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=30.0)
        conn.execute("PRAGMA busy_timeout = 30000")
        return conn

    def insert_territories(self, territories_data) -> int:
        if not isinstance(territories_data, list):
            territories_data = [territories_data]

        rows = [
            t if isinstance(t, tuple) else t.to_tuple() for t in territories_data
        ]

        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.executemany(
                """
                INSERT OR REPLACE INTO territories (id, name, name_ru, name_en, parent_id)
                VALUES (?, ?, ?, ?, ?)
                """,
                rows,
            )
            conn.commit()
            return len(rows)

    def get_territory(self, territory_id: int) -> Optional[Tuple]:
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM territories WHERE id = ?", (territory_id,))
            return cursor.fetchone()

    def get_all_territories(self) -> List[Tuple]:
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM territories ORDER BY id")
            return cursor.fetchall()

    def get_territories_with_level(self) -> List[dict]:
        rows = self.get_all_territories()
        result = []
        for row in rows:
            tid, name, name_ru, name_en, parent_id = row
            result.append(
                {
                    "id": tid,
                    "name": name,
                    "name_ru": name_ru,
                    "name_en": name_en,
                    "parent_id": parent_id,
                    "level": classify_territory_level(tid, parent_id, name_ru, name_en),
                }
            )
        return result

    def territory_exists(self, territory_id: int) -> bool:
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT 1 FROM territories WHERE id = ?", (territory_id,))
            return cursor.fetchone() is not None

    def delete_territory(self, territory_id: int):
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM population WHERE territory_id = ?", (territory_id,))
            cursor.execute("DELETE FROM territories WHERE id = ?", (territory_id,))
            conn.commit()
