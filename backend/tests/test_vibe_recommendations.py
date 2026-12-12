from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError

from contracts.vibe import Activity, Idea, Ideas, Places, VibeRequest
from domain.travel_planner.errors import GigaChatResponseError
from services.travel_planner.vibe import recommend

walk = Activity(city="Казань", place="Кремль", title="Прогуляться", reason="Вид на реку")
tea = Activity(city="Казань", place="Музей чак-чака", title="Попробовать чай", reason="Местная кухня")


def idea(**kwargs):
    return Idea(activities=[walk, tea], title="Городские прогулки", scene="Дворы и переулки",
                tradeoff="Много ходить", pace="mixed", landscape="city", **kwargs)


@pytest.mark.asyncio
async def test_custom_comparison_only_uses_wishes():
    client = AsyncMock()
    choice = idea(cities=["Казань"])
    client.structured_response.return_value = Ideas(ideas=[choice, choice.model_copy(update={"title": "У реки"})])
    request = VibeRequest(wishes="Хочу в Казань без переездов")
    result = await recommend(request, client)
    messages, schema = client.structured_response.await_args.args
    assert schema is Ideas
    assert "без переездов" in messages[1]["content"]
    assert result.ideas[0].activities == [walk, tea]


@pytest.mark.asyncio
async def test_local_recommendations_enforce_city_and_exclusions():
    client = AsyncMock()
    client.structured_response.return_value = Places(activities=[walk, tea])
    request = VibeRequest(city="Казань", wishes="Гулять")
    assert (await recommend(request, client)).activities == [walk, tea]
    assert client.structured_response.await_args.args[1] is Places
    for changes in ({"city": "Москва"}, {"exclude": ["кремль"]}):
        with pytest.raises(GigaChatResponseError):
            await recommend(request.model_copy(update=changes), client)


def test_ideas_reject_unrelated_places_duplicates_and_unexpected_fields():
    with pytest.raises(ValidationError):
        idea(cities=["Стамбул"])
    with pytest.raises(ValidationError):
        Places(activities=[tea, tea])
    with pytest.raises(ValidationError):
        VibeRequest(wishes="Прогулка", graph={})
    with pytest.raises(ValidationError):
        VibeRequest(wishes=" ")
    with pytest.raises(ValidationError):
        Activity(**tea.model_dump(), bookingUrl="https://example.org")
