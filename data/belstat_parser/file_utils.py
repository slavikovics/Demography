import json
import os
from pathlib import Path

BASE_DATA_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = BASE_DATA_DIR / "config.json"


def _resolve_datastructures_path() -> Path:
    env_dir = os.environ.get("BELSTAT_DATA_DIR")
    if env_dir:
        path = Path(env_dir)
    elif CONFIG_PATH.exists():
        with open(CONFIG_PATH, "r", encoding="utf-8") as config:
            raw_path = json.load(config).get("data_structures_path", "./temp/")
        path = Path(raw_path)
        if not path.is_absolute():
            path = (BASE_DATA_DIR / path).resolve()
    else:
        path = (BASE_DATA_DIR / "temp").resolve()

    path.mkdir(parents=True, exist_ok=True)
    return path


DATASTRUCTURES_PATH = str(_resolve_datastructures_path())


def build_years(start_year: int, end_year: int):
    return list(range(start_year, end_year + 1))


def save_file(text: str, sub_path: str):
    target = Path(DATASTRUCTURES_PATH) / sub_path
    target.parent.mkdir(parents=True, exist_ok=True)
    with open(target, "w", encoding="utf-8") as f:
        f.write(text)


def load_file(sub_path: str) -> str:
    target = Path(DATASTRUCTURES_PATH) / sub_path
    with open(target, "r", encoding="utf-8") as file:
        return file.read()


def exists(sub_path: str) -> bool:
    return (Path(DATASTRUCTURES_PATH) / sub_path).exists()
