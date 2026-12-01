from typing import Optional

from pydantic import BaseModel, ConfigDict, field_validator


class TableRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    territory_id: Optional[int] = None
    name_ru: str
    name_en: str
    parent_id: Optional[int] = None
    people: int
    males: int = 0
    females: int = 0
    female_share: Optional[float] = None
    growth: Optional[int] = None
    growth_pct: Optional[float] = None
    urban_people: Optional[int] = None
    rural_people: Optional[int] = None
    urban_share: Optional[float] = None
    under_working: Optional[int] = None
    working_age: Optional[int] = None
    over_working: Optional[int] = None
    over_working_share: Optional[float] = None
    dependency_ratio: Optional[float] = None

    @field_validator("name_ru", "name_en", mode="before")
    @classmethod
    def clean_strings(cls, value):
        return value.replace('"', "") if isinstance(value, str) else value

    def to_tuple(self) -> tuple:
        return (self.id, self.name_ru, self.name_en, self.people)

    @classmethod
    def from_tuple(cls, data: tuple) -> "TableRecord":
        if len(data) == 4:
            return cls(
                id=data[0],
                territory_id=data[0],
                name_ru=data[1],
                name_en=data[2],
                people=data[3],
            )
        raise ValueError(f"Unexpected tuple length: {len(data)}")

    def to_dict(self) -> dict:
        return self.model_dump()
