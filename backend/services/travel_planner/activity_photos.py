"""Resolve a place to a credited Commons thumbnail using only place and city for search."""
import asyncio
import html
import json
import re
from collections import OrderedDict
from pathlib import Path
from time import monotonic

import httpx
from pydantic import BaseModel

WIKIPEDIA = "https://ru.wikipedia.org/w/api.php"
COMMONS = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "TravelGraphCreator/1.0 (https://github.com/R1SOK/travel_graph_creator)"
# Reviewed Commons filenames for known places and generic themes, never image URLs.
FILES = json.loads(Path(__file__).with_name("commons_files.json").read_text(encoding="utf-8"))

# These reviewed files have no machine-readable author, or a full HTML credit table.
CREDITS = {
    "Qaban from Kamal.JPG": "Untifler (предположительно)",
    "Dendrarium Sochi Mauritanian arbour.jpg": "Автор не указан",
    "Farmers and Artisans Market at Farmington - Michigan.jpg": "Sstevenson24 (предположительно)",
    "Cycliste à place d'Italie-Paris crop.jpg": "Roman Bonnefoy",
}


class Photo(BaseModel):
    url: str
    source: str
    author: str
    license: str
    licenseUrl: str
    illustration: bool


def normalize(text: str) -> str:
    return " ".join(text.lower().replace("ё", "е").replace("анталья", "анталия").split())


async def _pages(client: httpx.AsyncClient, api: str, **params) -> list[dict]:
    response = await client.get(api, params={
        "action": "query", "format": "json", "formatversion": 2, **params,
    })
    response.raise_for_status()
    data = response.json()
    if "error" in data:
        raise ValueError("MediaWiki query rejected")
    return data.get("query", {}).get("pages", [])


async def _lead_image(client: httpx.AsyncClient, city: str, place: str) -> str | None:
    pages = await _pages(
        client, WIKIPEDIA, generator="search", gsrsearch=f"{place} {city}", gsrlimit=4,
        gsrnamespace=0, prop="pageimages|pageprops", ppprop="disambiguation",
        piprop="name", pilicense="free",
    )
    # Search also returns unrelated articles that merely mention the attraction.
    titles = {place, f"{place} ({city})", f"{place}, {city}"}
    for page in sorted(pages, key=lambda p: p.get("index", 0)):
        if normalize(page["title"]) not in titles or "disambiguation" in page.get("pageprops", {}):
            continue
        name = page.get("pageimage")
        if name and "|" not in name:
            return name.replace("_", " ")
    return None


def _photo(info: dict, illustration: bool, filename: str) -> Photo | None:
    meta = {k: v["value"] for k, v in info.get("extmetadata", {}).items()}
    license_name = meta.get("LicenseShortName", "")
    license_url = meta.get("LicenseUrl", "").replace("http://", "https://")
    if license_name == "Public domain":
        license_url = "https://creativecommons.org/publicdomain/mark/1.0/"
    elif license_name == "FAL":
        license_url = "https://artlibre.org/licence/lal/en"
    elif not (re.fullmatch(r"CC0|CC BY(-SA)? (?:[1-4]\.0|2\.5)( pl)?", license_name)
              and license_url.startswith("https://creativecommons.org/")):
        return None

    raw = meta.get("Attribution") or CREDITS.get(filename) or meta.get("Artist", "")
    author = " ".join(html.unescape(re.sub(r"<[^>]*>", "", raw)).split())
    source, url = info.get("descriptionurl", ""), info.get("thumburl", "")
    if (not author or len(author) > 200 or author.startswith("No machine-readable")
            or meta.get("Restrictions") or info.get("mime") not in {"image/jpeg", "image/png", "image/webp"}
            or not source.startswith("https://commons.wikimedia.org/wiki/File:")
            or not url.startswith(("https://thumb.wikimedia.org/", "https://upload.wikimedia.org/"))):
        return None
    return Photo(url=url, source=source, author=author, license=license_name,
                 licenseUrl=license_url, illustration=illustration)


async def _lookup(client: httpx.AsyncClient, city: str, place: str, theme: str) -> Photo | None:
    name = FILES.get(f"{city}|{place}") or await _lead_image(client, city, place)
    # Fetch the subject and a thematic alternative in one request. The API can
    # return files in arbitrary order, so match by name, never by list index.
    names = [name, FILES[theme]] if name else [FILES[theme]]
    pages = await _pages(
        client, COMMONS, titles="|".join("File:" + n for n in names),
        prop="imageinfo", iiprop="url|extmetadata|mime", iiurlwidth=500,
        iiextmetadatafilter="Artist|Attribution|LicenseShortName|LicenseUrl|Restrictions",
    )
    images = {p["title"]: p["imageinfo"][0] for p in pages if p.get("imageinfo")}
    for candidate in names:
        info = images.get("File:" + candidate)
        if info and (photo := _photo(info, illustration=candidate != name, filename=candidate)):
            return photo
    return None


_cache: OrderedDict[tuple[str, str, str], tuple[float, Photo | None]] = OrderedDict()
_slots = asyncio.Semaphore(3)


async def activity_photo(city: str, place: str, theme: str) -> Photo | None:
    city, place = normalize(city), normalize(place)
    if not city or not place or "|" in city + place:
        return None
    if theme not in FILES or "|" in theme:
        theme = "town"
    key = (city, place, theme)
    cached = _cache.get(key)
    if cached and cached[0] > monotonic():
        return cached[1]
    try:
        async with asyncio.timeout(5), _slots, httpx.AsyncClient(
            headers={"User-Agent": USER_AGENT}, timeout=3,
        ) as client:
            photo = await _lookup(client, *key)
    except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError, AttributeError, IndexError):
        # A failed photo lookup must never block checkout.
        photo = None
    _cache[key] = (monotonic() + (21600 if photo else 60), photo)
    _cache.move_to_end(key)
    if len(_cache) > 1024:
        _cache.popitem(last=False)
    return photo
