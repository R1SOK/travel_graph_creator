"""The idea picker never accepts a booking graph or provider links."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


Name = Annotated[str, Field(min_length=1, max_length=120)]
Text = Annotated[str, Field(min_length=1, max_length=320)]


class VibeRequest(StrictModel):
    wishes: str = Field(min_length=1, max_length=4000)
    # A city locks this request to local activities. Otherwise compare trips.
    city: Name | None = None
    exclude: list[Name] = Field(default_factory=list, max_length=20)


class Activity(StrictModel):
    city: Name
    place: Name
    title: Name
    reason: Text


class Places(StrictModel):
    activities: list[Activity] = Field(min_length=2, max_length=4)

    @model_validator(mode="after")
    def unique_places(self):
        if len({(a.city.casefold(), a.place.casefold()) for a in self.activities}) != len(self.activities):
            raise ValueError("Repeated place")
        return self


class Idea(Places):
    title: Name
    scene: Text
    tradeoff: Text
    cities: list[Name] = Field(min_length=1, max_length=4)
    pace: Literal["slow", "mixed", "active"]
    landscape: Literal["sea", "city", "mountains", "nature", "train"]

    @model_validator(mode="after")
    def match_route(self):
        if {a.city for a in self.activities} != set(self.cities):
            raise ValueError("Every stop must have a matching activity")
        return self


class Ideas(StrictModel):
    ideas: list[Idea] = Field(min_length=2, max_length=3)

    @model_validator(mode="after")
    def distinct_ideas(self):
        if len({idea.title.casefold() for idea in self.ideas}) != len(self.ideas):
            raise ValueError("Repeated idea")
        return self
