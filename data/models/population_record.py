from typing import Optional

from pydantic import BaseModel, ConfigDict, field_validator


def _strip_quotes(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    return value.replace('"', "")


class PopulationRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[int] = None
    territory_id: int
    gender: str
    people: int
    year: int
    age_group: Optional[str] = None
    type_of_area: Optional[str] = None
    model: Optional[str] = "historical"
    people_lower: Optional[int] = None
    people_upper: Optional[int] = None

    @field_validator("gender", "age_group", "type_of_area", mode="before")
    @classmethod
    def clean_strings(cls, value):
        return _strip_quotes(value) if isinstance(value, str) else value

    def to_tuple(self, include_bounds: bool = False) -> tuple:
        base = (
            self.territory_id,
            self.gender,
            self.people,
            self.year,
            self.age_group,
            self.type_of_area,
            self.model,
        )
        if include_bounds:
            return (*base, self.people_lower, self.people_upper)
        return base

    def to_tuple_with_id(self) -> tuple:
        return (
            self.id,
            self.territory_id,
            self.gender,
            self.people,
            self.year,
            self.age_group,
            self.type_of_area,
            self.model,
        )

    @classmethod
    def from_tuple(cls, data: tuple) -> "PopulationRecord":
        if len(data) == 7:
            return cls(
                territory_id=data[0],
                gender=data[1],
                people=data[2],
                year=data[3],
                age_group=data[4],
                type_of_area=data[5],
                model=data[6],
            )
        if len(data) == 8:
            return cls(
                id=data[0],
                territory_id=data[1],
                gender=data[2],
                people=data[3],
                year=data[4],
                age_group=data[5],
                type_of_area=data[6],
                model=data[7],
            )
        if len(data) == 10:
            return cls(
                id=data[0],
                territory_id=data[1],
                gender=data[2],
                people=data[3],
                year=data[4],
                age_group=data[5],
                type_of_area=data[6],
                model=data[7],
                people_lower=data[8],
                people_upper=data[9],
            )
        raise ValueError(f"Unexpected tuple length: {len(data)}")

    @classmethod
    def from_observation(cls, observation) -> "PopulationRecord":
        territory_id = None
        age_group = None
        gender = None
        type_of_area = None
        year = None

        for i, (mask_value, mask_obj) in enumerate(observation.mask_list):
            if i == 0:
                territory_id = int(
                    observation.observation_schemes[i].get_real_id_by_mask_id(mask_value)
                )
            elif i == 1:
                age_group = str(mask_obj) if mask_obj else None
            elif i == 2:
                gender = str(mask_obj) if mask_obj else None
            elif i == 3:
                type_of_area = str(mask_obj) if mask_obj else None
            elif i == 5:
                year = int(mask_obj.name)

        try:
            people = int(float(observation.value))
        except (ValueError, TypeError):
            people = 0

        return cls(
            territory_id=territory_id,
            gender=gender or "Unknown",
            people=people,
            year=year,
            age_group=age_group,
            type_of_area=type_of_area,
            model="historical",
        )
