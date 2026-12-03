from typing import Optional

from pydantic import BaseModel, ConfigDict, field_validator


class Territory(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    name_ru: Optional[str] = None
    name_en: Optional[str] = None
    parent_id: Optional[int] = None
    level: Optional[str] = None

    @field_validator("name", "name_ru", "name_en", mode="before")
    @classmethod
    def clean_strings(cls, value):
        return value.replace('"', "") if isinstance(value, str) else value

    def to_tuple(self) -> tuple:
        return (self.id, self.name, self.name_ru, self.name_en, self.parent_id)

    @classmethod
    def from_tuple(cls, data: tuple) -> "Territory":
        return cls(
            id=data[0],
            name=data[1],
            name_ru=data[2],
            name_en=data[3],
            parent_id=data[4],
        )

    @classmethod
    def from_code(cls, territory_code) -> "Territory":
        return cls(
            id=int(territory_code.code_id),
            name=territory_code.name,
            name_ru=territory_code.name_ru,
            name_en=territory_code.name_en,
            parent_id=int(territory_code.parent_id)
            if territory_code.parent_id is not None
            else None,
        )
