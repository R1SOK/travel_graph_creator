"""Rank photos attached to a Wikipedia article before submitting any pixels."""
import html
import math
import re


def normalize(text: str) -> str:
    return " ".join(text.lower().replace("ё", "е").replace("анталья", "анталия").split())


def _words(text: str) -> set[str]:
    return set(re.findall(r"[^\W_]{3,}", normalize(text)))


def match_article(pages: list[dict], city: str, place: str) -> dict | None:
    """Prefer a full title, then a distinctive title contained in a longer place name."""
    choices = []
    for page in pages:
        if "disambiguation" in page.get("pageprops", {}):
            continue
        title = normalize(page["title"])
        # Some articles omit the generic venue type or use a local word for "lift".
        if place.startswith("лифт ") and title.startswith(("элевадор-ди-", "элевадор-ду-")):
            title = "лифт " + title.split("-", 2)[2]
        if title in {place, f"{place} ({city})", f"{place}, {city}"}:
            score = 2
        else:
            words = _words(title)
            if not words or not words <= _words(place) or title == city:
                continue
            if len(words) == 1 and not re.fullmatch(
                r"(?:государственный|государственная|музей|парк|галерея|район|дворцовый комплекс) " + re.escape(title), place
            ):
                continue
            score = len(words) / len(_words(place))
        choices.append((score, -page.get("index", 0), page))
    return max(choices, key=lambda x: x[:2])[2] if choices else None


def _keywords(article: dict) -> set[str]:
    titles = [article["title"], *(item["title"] for item in article.get("langlinks", []))]
    return _words(" ".join(titles)) - {"the", "and", "museum", "музей", "park", "парк"}


def related_gallery(article: dict, images: list[dict]) -> list[dict]:
    # Proximity alone also matches neighbours (e.g. Heroes' Square on Andrássy Avenue).
    # An additional gallery must mention a distinctive part of the place name.
    keywords = _keywords(article) - {"street", "avenue", "square", "bridge", "district", "palace", "castle"}
    return [image for image in images if keywords & _words(image["title"].partition(":")[2])]


def in_city(article: dict, city_page: dict) -> bool | None:
    """Only take the fast path when both Wikipedia pages have geographic coordinates."""
    if not article.get("coordinates") or not city_page.get("coordinates"):
        return None
    point, center = article["coordinates"][0], city_page["coordinates"][0]
    dy = point["lat"] - center["lat"]
    dx = (point["lon"] - center["lon"]) * math.cos(math.radians(center["lat"]))
    return math.hypot(dx, dy) * 111 <= 35


def photo_filename(name: str) -> bool:
    # Exclude graphics and dated archival views from contemporary sightseeing cards.
    return ("|" not in name and name.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))
            and not re.search(r"\b(logo|логотип|map|карта|герб|флаг|схема|flag|icon|план)\b", name, re.I)
            and not re.search(r"(?:^|[ (])(?:1[5-8]\d{2}|19[0-7]\d)(?:[).,]|$)", name))


def filenames(article: dict, images: list[dict]) -> list[str]:
    lead = article.get("pageimage", "").replace("_", " ")
    names = [lead] + [item["title"].partition(":")[2] for item in images]
    keywords = _keywords(article)
    photos = [n for n in dict.fromkeys(names) if photo_filename(n)]
    photos.sort(key=lambda n: (
        n == lead, len(_words(n) & keywords), bool(re.search("panorama|панорама|aerial", n, re.I))
    ), reverse=True)
    return photos[:12]


def landmark_match(place: str, article: dict, name: str, info: dict) -> bool:
    """A specific nearby landmark takes precedence over other parts of a long street."""
    nearby = re.split(r" (?:у|возле|около|рядом с) ", place, maxsplit=1)
    if len(nearby) < 2:
        return False
    extra = _words(nearby[1]) - _words(article["title"])
    text = info.get("extmetadata", {}).get("ImageDescription", {}).get("value", "")
    return bool(extra) and extra <= _words(name + " " + text)


def score_file(article: dict, city: str, name: str, info: dict) -> float | None:
    meta = {key: item.get("value", "") for key, item in info.get("extmetadata", {}).items()}
    caption = html.unescape(re.sub(r"<[^>]*>", " ", meta.get("ImageDescription", "")))
    words = _words(name + " " + caption)
    keywords = _keywords(article)
    lead = name == article.get("pageimage", "").replace("_", " ")
    matches = len(keywords & words)
    score = 4 * lead + 2 * min(matches, 3)
    city_match = bool(_words(city) & words)
    if city_match:
        score += 1
    # A building identified by street number is a poor view of the street itself.
    if not lead and re.search(r"канал|набережная|улица|проспект", article["title"], re.I):
        if re.search(r"\b(?:дом|д\.|школа|house|school)\s*№?\s*\d", name + " " + caption, re.I):
            return None
    point = next(iter(article.get("coordinates", [])), None)
    if point and meta.get("GPSLatitude") and meta.get("GPSLongitude"):
        try:
            dy = float(meta["GPSLatitude"]) - point["lat"]
            dx = (float(meta["GPSLongitude"]) - point["lon"]) * math.cos(math.radians(point["lat"]))
            distance = math.hypot(dx, dy) * 111
        except (ValueError, TypeError, KeyError):
            return None
        if not math.isfinite(distance) or distance > 12:
            return None
        score += 3 if distance < 1 else 1
    elif not lead and not city_match and matches < 2:
        # Galleries also contain branches in other cities and unrelated exhibits.
        # A single shared word without a location is insufficient.
        return None
    if not lead and score < 2:
        return None
    if info.get("width") and info.get("height"):
        aspect = info["width"] / info["height"]
        if not 0.45 <= aspect <= 3.5:
            return None
        if 1.15 <= aspect <= 3:
            score += 1
    return score
