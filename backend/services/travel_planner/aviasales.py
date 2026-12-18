from __future__ import annotations

from copy import deepcopy
from typing import Any

from loguru import logger

from domain.travel_planner.active_route import resolve_route
from infrastructure.aviasales.client import AviasalesMcpClient
from services.travel_planner.enrichment import TutuGraphEnricher


class TravelProviders:
    def __init__(self, tutu: TutuGraphEnricher, aviasales: AviasalesMcpClient | None) -> None:
        self.tutu, self.aviasales = tutu, aviasales

    async def enrich(self, graph: dict[str, Any], *, hotels: bool = False, city_id: str | None = None, hotel_page: int = 1) -> dict[str, Any]:
        if hotels:
            result = await self.tutu.enrich(graph, hotels=True, city_id=city_id, hotel_page=hotel_page)
        else:
            result = await (self.tutu.enrich(graph, hotels=False, city_id=city_id)
                            if city_id is not None else self.tutu.enrich(graph, hotels=False))
        if hotels or self.aviasales is None:
            return result
        selected = {x.get("stageId") for x in result.get("selections", {}).get("transport", [])}
        stages, _, _ = resolve_route(result)
        active = next((stage for stage in stages if stage["id"] not in selected), None)
        if not active or not active.get("departureDate"):
            return result
        edge = next((e for e in result.get("edges", []) if e.get("stageId") == active["id"] and e.get("mode") == "avia" and e.get("sourceMeta", {}).get("provider") == "tutu-mcp"), None)
        if not edge:
            return result
        meta = edge.get("sourceMeta") or {}
        origin = (meta.get("resolvedFrom") or {}).get("iata")
        destination = (meta.get("resolvedTo") or {}).get("iata")
        if not origin or not destination:
            return result
        context = result.get("tripContext") or {}
        intents = active.get("extensions", {}).get("transportIntents", [])
        intent = next((i for i in intents if i.get("mode") == "avia" and i.get("enabled") is not False), {})
        args = {"origin": origin, "destination": destination, "departure_at": active["departureDate"],
                "one_way": True, "direct": intent.get("directOnly") is True, "limit": 5,
                "currency": (result.get("currency") or "RUB").lower(),
                "adults": context.get("adults", 1), "children": context.get("children", 0),
                "infants": context.get("infants", 0),
                "trip_class": {"premium_economy": "comfort", "business": "business", "first": "first"}.get(intent.get("serviceClassHint"), "economy")}
        extensions = result.setdefault("extensions", {})
        insights = deepcopy(extensions.get("aviasalesPrices") or {})
        insights.pop(active["id"], None)
        extensions["aviasalesPrices"] = insights
        result.setdefault("meta", {})["warnings"] = [
            warning for warning in result.get("meta", {}).get("warnings", [])
            if not (warning.get("code") == "aviasales_provider_unavailable" and warning.get("entityId") == active["id"])
        ]
        try:
            payload = await self.aviasales.search(args)
            offers = []
            for item in payload.get("data", []):
                if not isinstance(item, dict) or not isinstance(item.get("price"), (int, float)):
                    continue
                link = item.get("booking_link")
                if not isinstance(link, str) or not link.startswith("https://"):
                    continue
                offers.append({"price": item["price"], "currency": str(payload.get("currency") or "RUB").upper(),
                               "departureAt": item.get("departure_at"), "airline": item.get("airline"),
                               "transfers": item.get("transfers"), "expiresAt": item.get("expires_at"), "url": link})
            insights[active["id"]] = {"origin": origin, "destination": destination, "offers": offers}
            if "aviasales-mcp" not in result.setdefault("meta", {}).setdefault("providers", []):
                result["meta"]["providers"].append("aviasales-mcp")
        except Exception as error:
            logger.warning("Aviasales search failed: {}", type(error).__name__)
            result.setdefault("meta", {}).setdefault("warnings", []).append({"code": "aviasales_provider_unavailable", "message": "Не удалось получить цены Aviasales.", "entityId": active["id"], "severity": "warning"})
        return result
