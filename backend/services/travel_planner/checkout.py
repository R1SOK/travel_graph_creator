from typing import Any
from urllib.parse import urlsplit

from services.travel_planner.enrichment import TutuToolClient


def _tutu_url(value: Any) -> str | None:
    if not isinstance(value, str) or "\\" in value or any(c.isspace() for c in value):
        return None
    try:
        url = urlsplit(value)
        host = url.hostname or ""
        if url.scheme != "https" or url.username is not None or url.port not in (443, None):
            return None
        if host == "tutu.ru" or host.endswith(".tutu.ru"):
            return value  # The query string is opaque, including parameter order.
    except ValueError:
        pass
    return None


async def build_checkout_link(client: TutuToolClient, ref: dict[str, Any]) -> dict[str, Any]:
    """Resolve the selected search result. Room and seat selection happens on Tutu."""
    product = ref.get("product_type") or ref.get("transport")
    if product not in ("avia", "bus", "railway", "rail", "etrain", "hotels"):
        raise ValueError("Invalid product")
    if any(ref.get(key) for key in ("seat_numbers", "car_number", "offer_pack_hash")):
        raise ValueError("Unexpected seat or rate selection")

    result = await client.call_tool("create_checkout_link", ref)
    kind = result.get("kind")
    search = _tutu_url(result.get("search_results_url") or ref.get("search_results_url"))
    primary = _tutu_url(result.get("checkout_url"))
    if kind == "deeplink_parts":
        parts = result.get("checkout_parts") or []
        links = [
            {"url": _tutu_url(part.get("checkout_url")),
             "label": " → ".join(str(part[k]) for k in ("from", "to") if part.get(k))}
            for part in parts if isinstance(part, dict)
        ]
        if len(links) == len(parts) and len(links) > 1 and all(link["url"] for link in links):
            return {"kind": "separate_orders", "parts": links, "fallbackUrl": search or primary}
        kind = "search_redirect"
    if kind == "search_redirect":
        primary = search or primary
    if not primary or kind not in ("deeplink", "checkout_deeplink", "order_url", "seats_url",
                                    "hotel_page", "search_redirect"):
        raise ValueError("Missing or unsupported checkout link")
    return {"kind": kind, "primaryUrl": primary, "fallbackUrl": search,
            "note": result.get("fallback_note") if kind == "search_redirect" else None}
