from unittest.mock import AsyncMock

import pytest

from services.travel_planner.checkout import build_checkout_link
from services.travel_planner.enrichment import _transport_option


@pytest.mark.asyncio
async def test_checkout_forwards_party_and_preserves_opaque_link():
    ref = {"transport": "avia", "passengers_full": 2, "passengers_child": 1,
           "offer_hash": "opaque", "search_results_url": "https://avia.tutu.ru/search"}
    link = "https://mtp-deeplink.tutu.ru/api?route[0]=abc%2F&x=3&x=1"
    client = AsyncMock()
    client.call_tool.return_value = {"kind": "deeplink", "checkout_url": link}
    result = await build_checkout_link(client, ref)
    client.call_tool.assert_awaited_once_with("create_checkout_link", ref)
    assert result == {"kind": "deeplink", "primaryUrl": link, "fallbackUrl": ref["search_results_url"], "note": None}


@pytest.mark.asyncio
async def test_self_transfer_keeps_all_tickets_and_separate_search():
    client = AsyncMock()
    parts = [{"checkout_url": f"https://tutu.ru/{i}", "from": a, "to": b}
             for i, a, b in [(1, "A", "B"), (2, "B", "C")]]
    client.call_tool.return_value = {"kind": "deeplink_parts", "checkout_parts": parts, "checkout_url": "https://tutu.ru/search"}
    result = await build_checkout_link(client, {"product_type": "avia"})
    assert result["parts"] == [{"label": "A → B", "url": "https://tutu.ru/1"},
                               {"label": "B → C", "url": "https://tutu.ru/2"}]
    parts[1]["checkout_url"] = "https://tutu.ru.invalid/"
    fallback = await build_checkout_link(client, {"product_type": "avia"})
    assert fallback["kind"] == "search_redirect"
    assert fallback["primaryUrl"] == "https://tutu.ru/search"
    assert "parts" not in fallback


@pytest.mark.asyncio
@pytest.mark.parametrize("url", ["http://tutu.ru", "https://tutu.ru@other.example", "https://nottutu.ru", "javascript:void(0)"])
async def test_checkout_rejects_untrusted_link(url):
    client = AsyncMock()
    client.call_tool.return_value = {"kind": "deeplink", "checkout_url": url}
    with pytest.raises(ValueError):
        await build_checkout_link(client, {"transport": "bus"})


def test_missing_price_and_per_seat_prices():
    offer = {"departure_at": "2027-01-15T12:00:00+03:00", "arrival_at": "2027-01-15T14:00:00+03:00"}
    assert _transport_option(offer, 1, "avia")["price"] is None
    offer.update(price={"amount": 1000, "currency": "RUB"}, price_party={"amount": 2000, "currency": "RUB"})
    rail = _transport_option(offer, 1, "railway")
    assert rail["price"]["basis"] == "per_person"
    assert rail["extensions"]["partyPriceFrom"] == {"amount": 2000, "currency": "RUB", "basis": "from"}
