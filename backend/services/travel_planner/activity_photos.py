"""Resolve a place to a credited Commons thumbnail using only place and city for search."""
import asyncio
import html
import json
import re
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from pathlib import Path
from time import monotonic

import httpx
from loguru import logger
from pydantic import BaseModel

from domain.travel_planner.errors import TravelPlannerError
from services.travel_planner.photo_candidates import (
    filenames, in_city, landmark_match, match_article, normalize, photo_filename, related_gallery, score_file,
)

WIKIPEDIA = "https://ru.wikipedia.org/w/api.php"
EN_WIKIPEDIA = "https://en.wikipedia.org/w/api.php"
WIKIDATA = "https://www.wikidata.org/w/api.php"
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


PhotoChooser = Callable[[str, list[bytes]], Awaitable[int | None]]


class Photo(BaseModel):
    url: str
    source: str
    author: str
    license: str
    licenseUrl: str
    illustration: bool
    selectedByVision: bool = False
    selectedByWikidata: bool = False


async def _pages(client: httpx.AsyncClient, api: str, **params) -> list[dict]:
    query = {"action": "query", "format": "json", "formatversion": 2, **params}
    for attempt in range(2):
        response = await client.get(api, params=query)
        response.raise_for_status()
        data = response.json()
        if attempt or data.get("error", {}).get("code") != "cirrussearch-too-busy-error":
            break
        await asyncio.sleep(1)
    if "error" in data:
        raise ValueError("MediaWiki query rejected")
    return data.get("query", {}).get("pages", [])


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


async def _thumbnail(client: httpx.AsyncClient, photo: Photo) -> bytes | None:
    # _photo allows only HTTPS thumbnails from Wikimedia. Do not follow redirects.
    try:
        async with client.stream("GET", photo.url, follow_redirects=False) as response:
            response.raise_for_status()
            if response.headers.get("content-type", "").split(";")[0] not in {"image/jpeg", "image/png", "image/webp"}:
                return None
            buf = bytearray()
            async for chunk in response.aiter_bytes():
                if len(buf) + len(chunk) > 1_000_000:
                    return None
                buf.extend(chunk)
            return bytes(buf) or None
    except httpx.HTTPError:
        return None


async def _visual_choice(client: httpx.AsyncClient, chooser: PhotoChooser, subject: str, photos: list[Photo]) -> Photo | None:
    pixels = await asyncio.gather(*(_thumbnail(client, photo) for photo in photos))
    usable = [(photo, data) for photo, data in zip(photos, pixels) if data]
    if not usable:
        return None
    try:
        index = await chooser(subject, [data for _, data in usable])
    except (TravelPlannerError, httpx.HTTPError, ValueError, OSError, TypeError, KeyError, IndexError):
        logger.warning("Photo comparison unavailable, using best metadata match")
        return usable[0][0]
    if index is None or not 0 <= index < len(usable):
        return None
    return usable[index][0].model_copy(update={"selectedByVision": True})


async def _alias_article(client: httpx.AsyncClient, place: str) -> dict | None:
    """Recover an alternative spelling only if the alias and the Russian article agree on a QID."""
    try:
        response = await client.get(WIKIDATA, params={
            "action": "wbsearchentities", "search": place, "language": "ru", "uselang": "ru",
            "limit": 4, "format": "json",
        }, timeout=1.5)
        response.raise_for_status()
        matches = [hit for hit in response.json().get("search", [])
                   if normalize(hit.get("match", {}).get("text", "")) == place]
        if len(matches) != 1:
            return None
        hit = matches[0]
        if "|" in hit["label"] or not re.fullmatch(r"Q[1-9]\d*", hit["id"]):
            return None
        pages = await _pages(client, WIKIPEDIA, titles=hit["label"], redirects=1,
                             prop="pageimages|pageprops|coordinates|langlinks", piprop="name",
                             pilicense="free", lllang="en")
        for page in pages:
            props = page.get("pageprops", {})
            if "disambiguation" not in props and props.get("wikibase_item") == hit["id"]:
                return page
    except (httpx.HTTPError, ValueError, AttributeError, KeyError, TypeError):
        pass
    return None


async def _wikidata_image(client: httpx.AsyncClient, item: str) -> str | None:
    """P18 supplies a filename only. The Commons credit and license checks still apply."""
    try:
        response = await client.get(WIKIDATA, params={
            "action": "wbgetclaims", "entity": item, "property": "P18", "format": "json",
        }, timeout=1.5)
        response.raise_for_status()
        claims = response.json().get("claims", {}).get("P18", [])
        for rank in ("preferred", "normal"):
            for claim in claims:
                if claim.get("rank") != rank:
                    continue
                value = claim["mainsnak"].get("datavalue", {}).get("value")
                if isinstance(value, str) and photo_filename(value.replace("_", " ")):
                    return value.replace("_", " ")
    except (httpx.HTTPError, ValueError, AttributeError, KeyError, TypeError):
        # A slow or unavailable Wikidata should not suppress the Wikipedia results.
        pass
    return None


async def _article_assets(client: httpx.AsyncClient, article: dict, city: str,
                          vision: bool) -> tuple[list[str], str | None, bool | None]:
    item = article.get("pageprops", {}).get("wikibase_item", "")
    if not re.fullmatch(r"Q[1-9]\d*", item):
        gallery = []
        if vision and article.get("pageid"):
            pages = await _pages(client, WIKIPEDIA, pageids=article["pageid"], prop="images", imlimit=150)
            gallery = pages[0].get("images", []) if pages else []
        return filenames(article, gallery), None, None

    # Resolve the city and the gallery together, in parallel with the Wikidata request.
    pages, image = await asyncio.gather(
        _pages(client, WIKIPEDIA, titles=article["title"] + "|" + city.title(), redirects=1,
               prop="coordinates|images" if vision else "coordinates", colimit=2,
               **({"imlimit": 400} if vision else {})),
        _wikidata_image(client, item),
    )
    by_title = {normalize(p["title"]): p for p in pages}
    gallery = by_title.get(normalize(article["title"]), {}).get("images", [])
    located = in_city(article, by_title.get(city, {}))
    if located is False:
        return [], None, False
    names = filenames(article, gallery)
    # Small local editions sometimes contain only an archival image or one tall detail.
    # Restrict the alternative gallery to the same entity, linked by Wikipedia itself.
    english = next((link["title"] for link in article.get("langlinks", []) if link.get("lang") == "en"), None)
    if vision and located and len(names) <= 1 and english and "|" not in english:
        try:
            async with asyncio.timeout(1.5):
                extra = await _pages(client, EN_WIKIPEDIA, titles=english, prop="images|pageprops",
                                     ppprop="wikibase_item", imlimit=100)
            if extra and extra[0].get("pageprops", {}).get("wikibase_item") == item:
                names = filenames(article, gallery + related_gallery(article, extra[0].get("images", [])))
        except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError, AttributeError):
            pass
    if image and located and image not in names:
        names.append(image)
    return names, image, located


async def _lookup(client: httpx.AsyncClient, city: str, place: str, theme: str, chooser: PhotoChooser | None = None) -> Photo | None:
    known = FILES.get(f"{city}|{place}")
    article = None
    primary = None
    located = None
    names = [known] if known else []
    if not known:
        pages = await _pages(
            client, WIKIPEDIA, generator="search", gsrsearch=f"{place} {city}", gsrlimit=4,
            gsrnamespace=0, prop="pageimages|pageprops|coordinates|langlinks", ppprop="disambiguation|wikibase_item",
            piprop="name", pilicense="free", lllang="en",
        )
        article = match_article(pages, city, place)
        alias = not pages
        if alias:
            article = await _alias_article(client, place)
        if article:
            names, primary, located = await _article_assets(client, article, city, bool(chooser))
            if alias and not located:
                names, primary = [], None
    # Fetch metadata in one batch. Only credited images can reach the model.
    theme_file = FILES[theme]
    pages = await _pages(
        client, COMMONS, titles="|".join("File:" + n for n in dict.fromkeys([*names, theme_file])),
        prop="imageinfo", iiprop="url|extmetadata|mime|size", iiurlwidth=500,
        iiextmetadatafilter="Artist|Attribution|LicenseShortName|LicenseUrl|Restrictions|ImageDescription|GPSLatitude|GPSLongitude",
    )
    images = {p["title"][5:]: p["imageinfo"][0] for p in pages if p.get("imageinfo")}
    ranked = []
    if primary and located and primary in images:
        info = images[primary]
        photo = _photo(info, False, primary)
        # An explicit landscape view of a verified place can be served without vision.
        # Keep the visual check for details, constrained views and ambiguous matches.
        aspect = info.get("width", 0) / (info.get("height") or 1)
        if (photo and 1.1 <= aspect <= 2.6
                and not re.search(r" (?:у|возле|около|рядом с) |канал|набережная", place)
                and (primary == article.get("pageimage", "").replace("_", " ") or theme != "park")
                and score_file({**article, "pageimage": primary}, city, primary, info) is not None):
            return photo.model_copy(update={"selectedByWikidata": True})
    for name in names:
        info = images.get(name)
        if not info or not (photo := _photo(info, False, name)):
            continue
        if known or not chooser:
            return photo
        score = score_file(article, city, name, info)
        if score is not None:
            ranked.append((landmark_match(place, article, name, info), score, photo))
    if ranked:
        ranked.sort(key=lambda item: item[:2], reverse=True)
        best_nearby, best_score, _ = ranked[0]
        shortlist = [photo for nearby, score, photo in ranked
                     if nearby == best_nearby and score >= best_score - 5][:3]
        subject = f"{city}, {place}. Тема: {theme}."
        if "канал" in place or "набережная" in place:
            subject += " На снимке должна быть хорошо видна вода."
        elif theme in {"museum", "gallery"}:
            subject += " Выбери узнаваемый фасад основного здания музея."
        selected = await _visual_choice(client, chooser, subject, shortlist)
        if selected:
            return selected
    if info := images.get(theme_file):
        return _photo(info, True, theme_file)
    return None


Key = tuple[str, str, str, bool]
_cache: OrderedDict[Key, tuple[float, Photo | None]] = OrderedDict()
_pending: dict[Key, asyncio.Task] = {}
_slots = asyncio.Semaphore(3)


async def _resolve(key: Key, chooser: PhotoChooser | None) -> Photo | None:
    city, place, theme, vision = key
    try:
        async with _slots, asyncio.timeout(40 if vision else 5), httpx.AsyncClient(
            headers={"User-Agent": USER_AGENT}, timeout=5 if vision else 3,
        ) as client:
            photo = await _lookup(client, city, place, theme, chooser)
    except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError, AttributeError, IndexError):
        photo = None
    is_final = photo and (not vision or photo.selectedByVision or photo.selectedByWikidata or f"{city}|{place}" in FILES)
    ttl = 21600 if is_final else 60
    _cache[key] = (monotonic() + ttl, photo)
    _cache.move_to_end(key)
    if len(_cache) > 1024:
        _cache.popitem(last=False)
    return photo


async def activity_photo(city: str, place: str, theme: str, chooser: PhotoChooser | None = None) -> Photo | None:
    city, place = normalize(city), normalize(place)
    if not city or not place or "|" in city + place:
        return None
    if theme not in FILES or "|" in theme:
        theme = "town"
    key = (city, place, theme, bool(chooser))
    cached = _cache.get(key)
    if cached and cached[0] > monotonic():
        return cached[1]
    if key not in _pending:
        if len(_pending) >= 12:
            return None
        task = asyncio.create_task(_resolve(key, chooser))
        _pending[key] = task
        task.add_done_callback(lambda _: _pending.pop(key, None))
    return await asyncio.shield(_pending[key])
