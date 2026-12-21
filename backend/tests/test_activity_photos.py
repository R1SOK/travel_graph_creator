import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from presentations.routers.travel import router
from services.travel_planner import activity_photos as photos


def image(name, author="Author", **overrides):
    info = {
        "mime": "image/jpeg",
        "thumburl": f"https://upload.wikimedia.org/{name}",
        "descriptionurl": f"https://commons.wikimedia.org/wiki/File:{name}",
        "extmetadata": {
            "LicenseShortName": {"value": "CC BY-SA 4.0"},
            "LicenseUrl": {"value": "http://creativecommons.org/licenses/by-sa/4.0/"},
            "Artist": {"value": author},
        },
        **overrides,
    }
    return {"title": "File:" + name, "imageinfo": [info]}


@pytest.fixture
def api(monkeypatch):
    photos._cache.clear()
    requests = []
    replies = []

    async def get(client, url, *, params):
        requests.append((url, params))
        assert client.headers["User-Agent"] == photos.USER_AGENT
        assert replies, "Unexpected API request"
        pages = replies.pop(0)
        if isinstance(pages, Exception):
            raise pages
        return httpx.Response(200, json={"query": {"pages": pages}}, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    app = FastAPI()
    app.include_router(router)
    with TestClient(app) as client:
        yield client, requests, replies
    photos._cache.clear()


URL = "/v1/travel/activity-photo"


def test_new_place_uses_wikipedia_then_commons_and_caches_credits(api):
    client, requests, replies = api
    replies.extend([
        [{"title": "Художник", "pageimage": "Artist.jpg", "index": 1},
         {"title": "Лувр", "pageimage": "Louvre_Museum.jpg", "index": 2}],
        [image(photos.FILES["museum"]), image("Louvre Museum.jpg", "<a>Anne &amp; Bill</a>")],
    ])
    params = {"city": "Париж", "place": "Лувр", "theme": "museum"}
    result = client.get(URL, params=params).json()
    assert result["url"].endswith("Louvre Museum.jpg")
    assert result["author"] == "Anne & Bill"
    assert result["licenseUrl"].startswith("https://")
    assert not result["illustration"]
    assert client.get(URL, params={**params, "place": "  ЛУВР "}).json() == result
    assert [url for url, _ in requests] == [photos.WIKIPEDIA, photos.COMMONS]
    assert requests[0][1]["gsrsearch"] == "лувр париж"
    assert "Artist.jpg" not in requests[1][1]["titles"]


def test_known_place_uses_commons_directly(api):
    client, requests, replies = api
    replies.append([image(photos.FILES["анталия|калеичи"])])
    result = client.get(URL, params={"city": "Анталья", "place": "Калеичи"}).json()
    assert not result["illustration"]
    assert [url for url, _ in requests] == [photos.COMMONS]


def test_ambiguous_search_results_only_return_labeled_theme(api):
    client, requests, replies = api
    replies.extend([
        [{"title": "Парк", "pageprops": {"disambiguation": ""}, "pageimage": "Wrong.jpg"}],
        [image(photos.FILES["coffee"])],
    ])
    result = client.get(URL, params={"city": "Москва", "place": "Парк", "theme": "coffee"}).json()
    assert result["illustration"]
    assert requests[1][1]["titles"] == "File:" + photos.FILES["coffee"]


@pytest.mark.parametrize("bad_file", [
    image("A.jpg", author=""), image("A.jpg", extmetadata={}),
    image("A.jpg", thumburl="https://example.org/a.jpg"), image("A.jpg", mime="image/svg+xml"),
])
def test_unusable_photos_allow_local_fallback(api, bad_file):
    client, _, replies = api
    replies.extend([[{"title": "Музей", "pageimage": "A.jpg"}], [bad_file]])
    assert client.get(URL, params={"city": "Сочи", "place": "Музей"}).json() is None


def test_upstream_timeout_is_cached_briefly_and_input_is_bounded(api):
    client, requests, replies = api
    params = {"city": "Прага", "place": "Собор"}
    replies.append(httpx.ReadTimeout("offline"))
    for _ in range(2):
        response = client.get(URL, params=params)
        assert response.status_code == 200 and response.json() is None
    assert client.get(URL, params={**params, "city": "x" * 121}).status_code == 422
    assert len(requests) == 1


def test_unlicensed_lead_uses_credited_theme_instead(api):
    client, _, replies = api
    replies.extend([
        [{"title": "Сад", "pageimage": "Garden.jpg"}],
        [image("Garden.jpg", extmetadata={}), image(photos.FILES["park"])],
    ])
    photo = client.get(URL, params={"city": "Сочи", "place": "Сад", "theme": "park"}).json()
    assert photo["illustration"]
    assert photo["source"].endswith(photos.FILES["park"])


def test_manually_reviewed_credit_still_requires_license(api):
    name = photos.FILES["bike"]
    info = image(name, author="")["imageinfo"][0]
    assert photos._photo(info, True, name).author == "Roman Bonnefoy"
    del info["extmetadata"]["LicenseUrl"]
    assert photos._photo(info, True, name) is None


@pytest.mark.asyncio
async def test_wikidata_landscape_skips_vision_only_for_verified_city(monkeypatch):
    article = {"title": "Дворец", "pageid": 13, "pageprops": {"wikibase_item": "Q13"},
               "coordinates": [{"lat": 48.21, "lon": 16.37}], "pageimage": "Palace.jpg"}

    async def pages(client, api, **params):
        if api == photos.COMMONS:
            return [image("Palace.jpg", width=1400, height=800), image(photos.FILES["town"])]
        if "generator" in params:
            return [article]
        return [article, {"title": "Вена", "pageid": 14, "coordinates": [{"lat": 48.2, "lon": 16.36}]}]

    async def get(client, url, *, params, **kwargs):
        assert url == photos.WIKIDATA
        assert params["entity"] == "Q13" and params["property"] == "P18"
        return httpx.Response(200, request=httpx.Request("GET", url), json={"claims": {"P18": [
            {"rank": "deprecated", "mainsnak": {"datavalue": {"value": "Old.jpg"}}},
            {"rank": "normal", "mainsnak": {"datavalue": {"value": "Palace.jpg"}}}
        ]}})

    async def choose(*args):
        pytest.fail("A confirmed photo should bypass the model")

    monkeypatch.setattr(photos, "_pages", pages)
    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    async with httpx.AsyncClient() as client:
        result = await photos._lookup(client, "вена", "дворец", "town", choose)
        assert result.selectedByWikidata and not result.selectedByVision
        article["coordinates"][0]["lat"] = 58
        assert (await photos._lookup(client, "вена", "дворец", "town", choose)).illustration


@pytest.mark.asyncio
@pytest.mark.parametrize("reply", [httpx.ReadTimeout("slow"), {"error": {}}, {"claims": {"P18": [
    {"rank": "normal", "mainsnak": {"datavalue": {"value": "Map.svg"}}},
    {"rank": "normal", "mainsnak": {"datavalue": {"value": "X.jpg|File:Y.jpg"}}},
    {"rank": "normal", "mainsnak": {"datavalue": {"value": "Andrássy út Budapest 1896.jpg"}}},
]}}])
async def test_wikidata_errors_and_unsuitable_files_are_optional(monkeypatch, reply):
    async def get(client, url, **kwargs):
        if isinstance(reply, Exception):
            raise reply
        return httpx.Response(200, request=httpx.Request("GET", url), json=reply)

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    async with httpx.AsyncClient() as client:
        assert await photos._wikidata_image(client, "Q13") is None


@pytest.mark.asyncio
@pytest.mark.parametrize("qid,accepted", [("Q701662", True), ("Q42", False)])
async def test_alias_must_resolve_to_same_entity(monkeypatch, qid, accepted):
    async def get(client, url, **kwargs):
        return httpx.Response(200, request=httpx.Request("GET", url), json={"search": [
            {"id": "Q701662", "match": {"text": "Стефансплац"}, "label": "Штефансплац"}
        ]})

    async def pages(client, api, **kwargs):
        return [{"title": "Штефансплац", "pageprops": {"wikibase_item": qid}}]

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    monkeypatch.setattr(photos, "_pages", pages)
    async with httpx.AsyncClient() as client:
        assert bool(await photos._alias_article(client, "стефансплац")) == accepted
