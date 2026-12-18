from __future__ import annotations

import asyncio
import math
import re
from copy import deepcopy
from datetime import datetime
from typing import Any, Protocol

from loguru import logger

from domain.travel_planner.active_route import resolve_route
from services.travel_planner.demo_transport import demo_transport_edge


class TutuToolClient(Protocol):
    async def call_tool(
        self,
        name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]: ...


class TutuGraphEnricher:
    _transport_tools = {
        "avia": "search_avia",
        "railway": "search_rail",
        "bus": "search_bus",
        "etrain": "search_etrain",
    }

    def __init__(
        self,
        *,
        client: TutuToolClient,
        offers_per_search: int = 3,
    ) -> None:
        self._client = client
        self._offers_per_search = offers_per_search

    async def enrich(self, graph: dict[str, Any], *, hotels: bool = False, city_id: str | None = None, hotel_page: int = 1) -> dict[str, Any]:
        stages, active_city_ids, pending_route = resolve_route(graph)
        if pending_route:
            return graph
        enriched = deepcopy(graph)
        cities = {
            str(node["id"]): node
            for node in enriched.get("nodes", [])
            if node.get("type") == "city"
        }
        jobs: list[tuple[str, str, Any]] = []

        selected_ids = {item.get("stageId") for item in enriched.get("selections", {}).get("transport", [])}
        active_stage = next((stage for stage in stages if stage.get("id") not in selected_ids), None)
        for stage in ([] if hotels else ([active_stage] if active_stage else [])):
            source = cities.get(str(stage.get("fromCityNodeId")))
            target = cities.get(str(stage.get("toCityNodeId")))
            if source is None or target is None or not stage.get("departureDate"):
                continue
            intents = (stage.get("extensions") or {}).get("transportIntents", [])
            for intent in intents:
                mode = intent.get("mode")
                if intent.get("enabled") is False:
                    continue
                search_modes = (
                    list(self._transport_tools)
                    if mode == "other"
                    else [mode]
                )
                for search_mode in search_modes:
                    if search_mode not in self._transport_tools:
                        continue
                    provider_intent = deepcopy(intent)
                    provider_intent["mode"] = search_mode
                    provider_intent["id"] = (
                        f"{intent.get('id') or 'intent'}:{search_mode}"
                        if mode == "other"
                        else intent.get("id")
                    )
                    # Preserve a confirmed ticket while its stage/search stays unchanged.
                    # The projector has already removed edges of changed stages.
                    selected = enriched.get("selections", {}).get("transport", [])
                    if any(
                        choice.get("stageId") == stage["id"]
                        and existing.get("id") == choice.get("edgeId")
                        and existing.get("mode") == search_mode
                        and any(option.get("id") == choice.get("optionId") for option in existing.get("options", []))
                        for choice in selected
                        for existing in enriched.get("edges", [])
                    ):
                        continue
                    jobs.append((
                        "transport",
                        f"{stage['id']}:{provider_intent.get('id') or search_mode}",
                        self._search_transport(
                            enriched,
                            stage,
                            source,
                            target,
                            provider_intent,
                        ),
                    ))

        for city in (cities.values() if hotels and (city_id is not None or (stages and active_stage is None)) else []):
            if city["id"] not in active_city_ids or (city_id is not None and city["id"] != city_id):
                continue
            intent = (city.get("extensions") or {}).get("hotelSearchIntent") or {}
            visit = city.get("visit") or {}
            if (
                (city_id is not None or intent.get("enabled") is True)
                and visit.get("arriveOn")
                and visit.get("departOn")
                and (visit.get("nights") or 0) > 0
            ):
                jobs.append((
                    "hotels",
                    str(city["id"]),
                    self._search_hotels(enriched, city, intent, page=hotel_page),
                ))

        results = await asyncio.gather(
            *(job[2] for job in jobs),
            return_exceptions=True,
        )
        provider_used = False
        warnings = enriched.setdefault("meta", {}).setdefault("warnings", [])

        for (kind, entity_id, _), result in zip(jobs, results, strict=True):
            if isinstance(result, BaseException):
                logger.warning(
                    "Tutu enrichment failed: kind={}, entity_id={}, error={}",
                    kind,
                    entity_id,
                    result,
                )
                warnings.append({
                    "code": "tutu_provider_unavailable",
                    "message": "Не удалось загрузить часть предложений Tutu.",
                    "entityId": entity_id.split(":", 1)[0],
                    "severity": "warning",
                })
                continue
            provider_used = True
            if kind == "transport":
                # An unchanged stage can already contain an older search result.
                enriched["edges"] = [edge for edge in enriched.get("edges", []) if edge.get("id") != result["id"]]
                enriched["edges"].append(result)
            else:
                result, has_more = result
                # Refresh provider results without duplicating the same hotel node.
                incoming_ids = {node["id"] for node in result}
                selected_ids = {item.get("hotelNodeId") for item in enriched.get("selections", {}).get("hotels", [])}
                enriched["nodes"] = [
                    node for node in enriched.get("nodes", [])
                    if node.get("id") not in incoming_ids and not (
                        hotel_page == 1 and node.get("type") == "hotel" and node.get("parentCityId") == entity_id
                        and node.get("id") not in selected_ids
                    )
                ]
                enriched["nodes"].extend(result)
                pages = enriched.setdefault("extensions", {}).setdefault("hotelSearchPages", {})
                pages[entity_id] = {"page": hotel_page, "hasMore": has_more}

        if active_stage and not hotels:
            stage_id = active_stage["id"]
            stage_edges = [edge for edge in enriched.get("edges", []) if edge["stageId"] == stage_id]
            has_real_offers = any(edge["options"] and edge.get("sourceMeta", {}).get("provider") != "demo" for edge in stage_edges)
            clean_empty = results and all(
                isinstance(result, dict) and result["sourceMeta"].get("totalMatched") == 0
                and not result["options"] and result["sourceMeta"]["page"] == 1
                and not result["sourceMeta"]["partial"] and not result["sourceMeta"].get("hasMore")
                for result in results
            )
            if has_real_offers or clean_empty:
                enriched["edges"] = [edge for edge in enriched["edges"] if not (
                    edge["stageId"] == stage_id and edge.get("sourceMeta", {}).get("provider") == "demo"
                )]
            if clean_empty and not has_real_offers:
                rejected = (enriched.get("extensions") or {}).get("rejectedTransportOptions", [])
                rejected_ids = {item["optionId"] for item in rejected if item["stageId"] == stage_id}
                demo = demo_transport_edge(
                    results[0], cities[active_stage["fromCityNodeId"]], cities[active_stage["toCityNodeId"]], rejected_ids,
                )
                if demo["options"]:
                    enriched["edges"].append(demo)

        if provider_used:
            providers = enriched.setdefault("meta", {}).setdefault("providers", [])
            if "tutu-mcp" not in providers:
                providers.append("tutu-mcp")
        return enriched

    async def _search_transport(
        self,
        graph: dict[str, Any],
        stage: dict[str, Any],
        source: dict[str, Any],
        target: dict[str, Any],
        intent: dict[str, Any],
    ) -> dict[str, Any]:
        mode = str(intent["mode"])
        desired = min(
            max(int(intent.get("desiredOptions") or self._offers_per_search), 1),
            10,
        )
        context = graph.get("tripContext") or {}
        edge_id = _safe_id(f"edge:tutu:{stage['id']}:{intent.get('id') or mode}")
        rejected = [item for item in (graph.get("extensions") or {}).get("rejectedTransportOptions", []) if item.get("stageId") == stage["id"] and item.get("edgeId") == edge_id]
        previous = next((edge for edge in graph.get("edges", []) if edge.get("id") == edge_id), {})
        rejected_ids = {item.get("optionId") for item in rejected}
        previous_options = previous.get("options") or []
        previous_page = (previous.get("sourceMeta") or {}).get("page") or 1
        page = previous_page + 1 if previous_options and all(option.get("id") in rejected_ids for option in previous_options) else 1 + len(rejected) // desired
        arguments: dict[str, Any] = {
            "origin": intent.get("originPointHint") or source["name"],
            "destination": intent.get("destinationPointHint") or target["name"],
            "departure_date": stage["departureDate"],
            "page_size": 30,
            "page": page,
            "sort": _sort_for(intent.get("optimizeFor")),
            "view": "compact",
        }
        if intent.get("priceMax") is not None:
            arguments["price_max"] = intent["priceMax"]
        if intent.get("directOnly") is not None:
            arguments["direct_only"] = intent["directOnly"]
        if intent.get("carrierHints"):
            arguments["carriers"] = intent["carrierHints"]
        adults = max(int(context.get("adults") or 1), 1)
        children = max(int(context.get("children") or 0), 0)
        infants = max(int(context.get("infants") or 0), 0)
        if mode == "avia":
            arguments.update(adults=adults, children=children, infants=infants)
            arguments["service_class"] = _avia_service_class(
                intent.get("serviceClassHint")
            )
        elif mode == "railway":
            arguments["passengers"] = adults + children
        elif mode == "bus":
            arguments.update(adults=adults, children=children)

        payload = await self._client.call_tool(self._transport_tools[mode], arguments)
        offers = payload.get("offers") if isinstance(payload.get("offers"), list) else []
        meta = payload.get("meta") if isinstance(payload.get("meta"), dict) else {}
        last_page = page
        partial = False
        # Tutu limits each page to 30. Fetch the remaining available pages,
        # with a safety cap to avoid unbounded provider requests.
        while meta.get("has_more") is True and last_page < page + 9:
            next_page = last_page + 1
            try:
                next_payload = await self._client.call_tool(self._transport_tools[mode], {**arguments, "page": next_page})
            except Exception:
                partial = True
                break
            next_offers = next_payload.get("offers") if isinstance(next_payload.get("offers"), list) else []
            if not next_offers:
                partial = True
                break
            offers.extend(next_offers)
            meta = next_payload.get("meta") if isinstance(next_payload.get("meta"), dict) else {}
            last_page = next_page
        options = [
            _transport_option(offer, rank, mode)
            for rank, offer in enumerate(offers, start=1)
            if isinstance(offer, dict)
        ]
        options = [option for option in options if option.get("id") not in rejected_ids]
        options = list({option["id"]: option for option in options}.values())
        return {
            "id": edge_id,
            "type": "transport",
            "stageId": stage["id"],
            "fromNodeId": source["id"],
            "toNodeId": target["id"],
            "mode": mode,
            "displayLimit": min(len(options) or 1, 20),
            "availability": "available" if options else "unavailable",
            "searchContext": {
                "departureDate": stage["departureDate"],
                "adults": adults,
                "children": children,
                "infants": infants,
                "sort": arguments["sort"],
                "directOnly": intent.get("directOnly"),
                "priceMax": intent.get("priceMax"),
            },
            "options": options,
            "sourceMeta": {
                "provider": "tutu-mcp",
                "page": last_page,
                "partial": partial,
                "totalMatched": meta.get("total_matched", len(offers) if isinstance(payload.get("offers"), list) else None),
                "hasMore": meta.get("has_more"),
                "resolvedFrom": meta.get("from"),
                "resolvedTo": meta.get("to"),
                "searchResultsUrl": offers[0].get("search_results_url") if offers else None,
            },
            "extensions": {"transportIntentId": intent.get("id")},
        }

    async def _search_hotels(
        self,
        graph: dict[str, Any],
        city: dict[str, Any],
        intent: dict[str, Any],
        *, page: int = 1,
    ) -> tuple[list[dict[str, Any]], bool]:
        visit = city["visit"]
        context = graph.get("tripContext") or {}
        desired = 10
        arguments: dict[str, Any] = {
            "city_name": city["name"],
            "check_in": visit["arriveOn"],
            "check_out": visit["departOn"],
            "adults": max(int(context.get("adults") or 1), 1),
            "children_ages": context.get("childrenAges") or [],
            "page": page,
            "page_size": desired,
            "view": "compact",
        }
        _copy_filter(intent, arguments, "pricePerNightMax", "price_max")
        _copy_filter(intent, arguments, "stars", "stars", skip_empty=True)
        _copy_filter(intent, arguments, "minRating", "min_rating")
        _copy_filter(intent, arguments, "breakfastIncluded", "breakfast_included")
        _copy_filter(intent, arguments, "freeCancellation", "free_cancellation")
        _copy_filter(intent, arguments, "hotelTypes", "hotel_types", skip_empty=True)
        _copy_filter(intent, arguments, "hotelAmenities", "hotel_amenities", skip_empty=True)
        _copy_filter(intent, arguments, "roomAmenities", "room_amenities", skip_empty=True)

        payload = await self._client.call_tool("search_hotels", arguments)
        hotels = payload.get("hotels") if isinstance(payload.get("hotels"), list) else []
        stay = payload.get("stay") if isinstance(payload.get("stay"), dict) else {}
        result = [
            _hotel_node(
                hotel,
                city_id=str(city["id"]),
                check_in=str(stay.get("check_in") or visit["arriveOn"]),
                check_out=str(stay.get("check_out") or visit["departOn"]),
                nights=int(stay.get("nights") or visit["nights"]),
                adults=arguments["adults"],
                children_ages=arguments["children_ages"],
            )
            for hotel in hotels[:desired]
            if isinstance(hotel, dict) and isinstance(hotel.get("best_offer"), dict)
        ]
        meta = payload.get("meta") if isinstance(payload.get("meta"), dict) else {}
        has_more = meta.get("has_more") if isinstance(meta.get("has_more"), bool) else len(hotels) >= desired
        return result, has_more


def _transport_option(offer: dict[str, Any], rank: int, mode: str = "") -> dict[str, Any]:
    segments: list[dict[str, Any]] = []
    raw_segment_count = 0
    for leg in offer.get("legs") or []:
        for segment in leg.get("segments") or []:
            raw_segment_count += 1
            if not isinstance(segment, dict):
                continue
            if not all(segment.get(key) for key in ("from", "to", "departure_at", "arrival_at")):
                continue
            segments.append({
                "from": _place_endpoint(segment.get("from"), segment.get("from_geo_point_id")),
                "to": _place_endpoint(segment.get("to"), segment.get("to_geo_point_id")),
                "departureAt": segment["departure_at"],
                "arrivalAt": segment["arrival_at"],
                "durationMin": max(int(segment.get("duration_min") or 0), 0),
                "carrier": segment.get("carrier"),
                "number": segment.get("voyage_no"),
            })
    segment_details_available = bool(segments) and len(segments) == raw_segment_count
    if not segments:
        segments = [{
            "from": _place_endpoint("Пункт отправления", None),
            "to": _place_endpoint("Пункт прибытия", None),
            "departureAt": offer["departure_at"],
            "arrivalAt": offer["arrival_at"],
            "durationMin": max(int(offer.get("duration_min") or 0), 0),
            "carrier": (offer.get("carriers") or [None])[0],
            "number": None,
        }]
    checkout_url = offer.get("checkout_url")
    search_url = offer.get("search_results_url")
    option: dict[str, Any] = {
        "id": _safe_id(f"option:tutu:{offer.get('offer_id') or rank}"),
        "rank": rank,
        "providerOfferId": str(offer.get("offer_id")) if offer.get("offer_id") else None,
        "bookability": "single_checkout" if checkout_url else "search_only",
        "price": _money(offer.get("price"), basis="per_person" if mode in {"railway", "etrain"} else "search_total"),
        "durationMin": _elapsed_minutes(offer),
        "departureAt": offer["departure_at"],
        "arrivalAt": offer["arrival_at"],
        "carriers": [str(item) for item in offer.get("carriers") or []],
        "segments": segments,
        "extensions": {
            "segmentDetailsAvailable": segment_details_available,
            "selfTransfer": offer.get("is_multi_pnr") is True,
            "selfTransferNote": offer.get("multi_pnr_note"),
        },
        "booking": {
            "kind": "deeplink" if checkout_url else "search_redirect",
            "primaryUrl": checkout_url or search_url,
            "fallbackUrl": search_url,
            "note": None,
        },
        "providerRefs": {
            "checkoutRef": deepcopy(offer.get("checkout_ref")),
            "detailsRef": deepcopy(offer.get("details_ref")),
        },
    }
    if mode == "railway" and offer.get("price_party"):
        option["extensions"]["partyPriceFrom"] = _money(offer["price_party"], basis="from")
    review = _rating(offer.get("review_summary"))
    if review:
        option["review"] = review
    if isinstance(offer.get("fares"), dict):
        option["fareSummary"] = _fare_summary(offer["fares"])
    return option


def _hotel_node(
    hotel: dict[str, Any],
    *,
    city_id: str,
    check_in: str,
    check_out: str,
    nights: int,
    adults: int,
    children_ages: list[int],
) -> dict[str, Any]:
    best = hotel["best_offer"]
    checkout_url = best.get("checkout_url") or hotel.get("checkout_url")
    highlights = [
        str(item.get("text"))
        for item in best.get("highlights") or []
        if isinstance(item, dict) and item.get("text")
    ]
    result: dict[str, Any] = {
        "id": _safe_id(f"hotel:tutu:{hotel.get('hotel_id') or hotel.get('tutu_offer_id')}"),
        "type": "hotel",
        "parentCityId": city_id,
        "name": hotel["name"],
        "stars": hotel.get("stars"),
        "rating": _rating(hotel.get("review_summary")) or {},
        "address": hotel.get("address"),
        "location": _coordinates(hotel.get("location")),
        "photos": [str(item) for item in hotel.get("photos") or [] if item],
        "stay": {
            "checkIn": check_in,
            "checkOut": check_out,
            "nights": max(nights, 1),
            "adults": adults,
            "childrenAges": children_ages,
        },
        "summary": {
            "bestOffer": {
                "roomName": best.get("room_name"),
                "roomSizeSqm": best.get("room_size_sqm"),
                "price": _money(best.get("price"), basis="stay_total"),
                "mealName": best.get("meal_name"),
                "breakfastIncluded": best.get("breakfast_included"),
                "freeCancellation": best.get("free_cancellation"),
                "payAtHotel": best.get("pay_at_hotel"),
                "payOnline": best.get("pay_online"),
                "highlights": highlights,
            }
        },
        "details": {"status": "summary", "amenities": [], "rooms": []},
        "booking": {
            "kind": "hotel_page",
            "primaryUrl": checkout_url,
            "fallbackUrl": hotel.get("checkout_url"),
            "note": "Цена указана за всё проживание.",
        },
        "providerRefs": {
            "hotelId": hotel.get("hotel_id"),
            "hotelGeoId": hotel.get("hotel_geo_id"),
            "tutuOfferId": hotel.get("tutu_offer_id"),
            "alias": hotel.get("alias"),
            "checkoutRef": deepcopy(hotel.get("checkout_ref")),
        },
        "extensions": {"provider": "tutu-mcp"},
    }
    return result


def _money(value: Any, *, basis: str) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    currency = str(value.get("currency") or "").upper()
    try:
        amount = float(value.get("amount"))
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(amount) or amount < 0 or not re.fullmatch("[A-Z]{3}", currency):
        return None
    return {
        "amount": amount,
        "currency": currency,
        "basis": basis,
    }


def _rating(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict) or value.get("rating") is None:
        return None
    return {
        "value": value.get("rating"),
        "scale": value.get("scale") or 10,
        "reviewCount": value.get("review_count"),
        "label": value.get("label"),
        "aspects": [
            {
                "name": str(item.get("text") or item.get("label") or "Оценка"),
                "value": item.get("rating"),
                "scale": item.get("scale") or 10,
            }
            for item in value.get("aspects") or []
            if isinstance(item, dict)
        ],
    }


def _coordinates(value: Any) -> dict[str, float] | None:
    if not isinstance(value, dict):
        return None
    lat, lng = value.get("lat"), value.get("lng")
    if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
        return None
    return {"lat": float(lat), "lng": float(lng)}


def _place_endpoint(label: Any, geo_point_id: Any) -> dict[str, Any]:
    result: dict[str, Any] = {"label": str(label or "Неизвестный пункт")}
    if geo_point_id is not None:
        result["providerGeoPointId"] = str(geo_point_id)
    return result


def _fare_summary(value: dict[str, Any]) -> dict[str, Any]:
    result = {
        "count": value.get("count"),
        "priceFrom": _money(value.get("price_from"), basis="from") if value.get("price_from") else None,
        "priceTo": _money(value.get("price_to"), basis="from") if value.get("price_to") else None,
        "refundableCount": value.get("refundable_count"),
        "refundableUnknown": value.get("refundable_unknown"),
        "changeableCount": value.get("changeable_count"),
        "changeableUnknown": value.get("changeable_unknown"),
        "uncategorizedFares": value.get("uncategorized_fares"),
        "seatCategories": {},
    }
    for name, item in (value.get("seat_categories") or {}).items():
        result["seatCategories"][name] = {
            "count": item.get("count"),
            "priceFrom": _money(item.get("price_from"), basis="from") if item.get("price_from") else None,
        }
    return result


def _copy_filter(
    source: dict[str, Any],
    target: dict[str, Any],
    source_key: str,
    target_key: str,
    *,
    skip_empty: bool = False,
) -> None:
    value = source.get(source_key)
    if value is None or (skip_empty and not value):
        return
    target[target_key] = value


def _safe_id(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9._:-]+", "-", value)[:160]


def _elapsed_minutes(offer: dict[str, Any]) -> int:
    """Use elapsed trip time, including connections, when offsets are present."""
    try:
        departure = datetime.fromisoformat(offer["departure_at"].replace("Z", "+00:00"))
        arrival = datetime.fromisoformat(offer["arrival_at"].replace("Z", "+00:00"))
        if departure.utcoffset() is not None and arrival.utcoffset() is not None:
            elapsed = int((arrival - departure).total_seconds() / 60)
            if elapsed >= 0:
                return elapsed
    except (KeyError, TypeError, ValueError, AttributeError):
        pass
    return max(int(offer.get("duration_min") or 0), 0)


def _sort_for(value: Any) -> str:
    return {"time": "duration_asc", "price": "price_asc"}.get(
        str(value),
        "price_asc",
    )


def _avia_service_class(value: Any) -> str:
    return {
        "economy": "Y",
        "premium_economy": "S",
        "business": "C",
        "first": "F",
    }.get(str(value), "Y")
