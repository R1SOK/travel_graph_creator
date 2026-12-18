from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from hashlib import blake2s
from math import asin, cos, radians, sin, sqrt
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


# Rounded planning estimates in RUB, not a fare feed.
_MODE_ESTIMATES = {
    "avia": (4300, 3.4, 700, 55),
    "railway": (1150, 3.1, 68, 20),
    "bus": (550, 2.8, 61, 15),
    "etrain": (70, 2.0, 49, 8),
}


def _distance_km(source: dict, target: dict, mode: str) -> float:
    a, b = source.get("coordinates"), target.get("coordinates")
    if a and b and all(isinstance(point.get(key), (int, float)) for point in (a, b) for key in ("lat", "lng")):
        lat1, lat2 = radians(a["lat"]), radians(b["lat"])
        delta_lng = radians(b["lng"] - a["lng"])
        haversine = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin(delta_lng / 2) ** 2
        return max(40, 12742 * asin(sqrt(min(1, haversine))))
    if mode == "etrain":
        return 95
    international = source.get("country") and target.get("country") and source["country"] != target["country"]
    if mode == "avia":
        return 2700 if international else 1050
    return 800 if international else 475


def _zone(city: dict):
    try:
        return ZoneInfo(city["timezone"]) if city.get("timezone") else timezone.utc
    except (ValueError, ZoneInfoNotFoundError):
        return timezone.utc


def demo_transport_edge(empty_edge: dict, source: dict, target: dict, rejected_ids: set[str]) -> dict[str, Any]:
    mode = empty_edge["mode"]
    context = empty_edge["searchContext"]
    departure_date = date.fromisoformat(context["departureDate"])
    identity = f"{empty_edge['id']}:{departure_date}:{context['adults']}:{context['children']}:{context['infants']}"
    token = blake2s(identity.encode(), digest_size=10).hexdigest()
    edge_id = f"edge:demo:{token}"
    base, per_km, speed, overhead = _MODE_ESTIMATES[mode]
    distance = _distance_km(source, target, mode)
    base_duration = max(30, round((60 * distance / speed + overhead) / 5) * 5)
    party = context["adults"] + context["children"] + (0.15 * context["infants"] if mode == "avia" else 0)
    options = []
    for rank, (hour, factor) in enumerate(((8, 0.94), (15, 1.16)), start=1):
        option_id = f"option:demo:{token}:{rank}"
        if option_id in rejected_ids:
            continue
        weekend = 1.08 if departure_date.weekday() >= 4 else 1
        rounding = 10 if mode == "etrain" else 100
        amount = max(rounding, round((base + per_km * distance) * party * factor * weekend / rounding) * rounding)
        duration = base_duration + (rank - 1) * 20
        departure = datetime.combine(departure_date, time(hour), _zone(source))
        arrival = (departure.astimezone(timezone.utc) + timedelta(minutes=duration)).astimezone(_zone(target))
        options.append({
            "id": option_id,
            "rank": rank,
            "bookability": "not_bookable",
            "price": {"amount": amount, "currency": "RUB", "basis": "search_total"},
            "durationMin": duration,
            "departureAt": departure.isoformat(),
            "arrivalAt": arrival.isoformat(),
            "segments": [{
                "from": {"label": source["name"]}, "to": {"label": target["name"]},
                "departureAt": departure.isoformat(), "arrivalAt": arrival.isoformat(), "durationMin": duration,
            }],
            "extensions": {"synthetic": True, "segmentDetailsAvailable": False},
        })
    return {
        **empty_edge,
        "id": edge_id,
        "availability": "available" if options else "unavailable",
        "displayLimit": len(options) or 1,
        "options": options,
        "sourceMeta": {"provider": "demo"},
    }
