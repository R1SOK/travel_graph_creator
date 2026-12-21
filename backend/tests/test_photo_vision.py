import asyncio
import json
from io import BytesIO
from uuid import uuid4

import httpx
import pytest
from PIL import Image

from infrastructure.models.client import GigaChatPlannerClient
from infrastructure.models.vision import contact_sheet
from services.travel_planner import activity_photos as photos
from services.travel_planner.photo_candidates import filenames, landmark_match, match_article, score_file
from settings.settings import Settings


def pixels(color):
    data = BytesIO()
    Image.new("RGB", (50, 20), color).save(data, format="PNG")
    return data.getvalue()


def test_sheet_preserves_candidate_order_and_strips_source_metadata():
    data = contact_sheet([pixels("red"), pixels("green"), pixels("blue")])
    with Image.open(BytesIO(data)) as img:
        for index in range(3):
            pixel = img.getpixel((176 + 352 * index, 128))
            assert pixel[index] == max(pixel)
        assert not img.getexif()
    with pytest.raises(ValueError):
        contact_sheet([pixels("red")] * 4)


def test_article_aliases_landmarks_and_coordinates():
    museum = {"title": "Эрмитаж", "pageimage": "Hermitage_logo.svg",
              "coordinates": [{"lat": 59.94, "lon": 30.31}]}
    assert match_article([museum], "санкт-петербург", "государственный эрмитаж") == museum
    assert filenames(museum, [{"title": "Файл:Hermitage night.jpg"}]) == ["Hermitage night.jpg"]
    far = {"extmetadata": {"GPSLatitude": {"value": "60.71"}, "GPSLongitude": {"value": "28.73"}}}
    assert score_file(museum, "санкт-петербург", "Hermitage Vyborg.jpg", far) is None
    house = {"title": "Набережная канала Грибоедова"}
    place = "набережная канала грибоедова у спаса на крови"
    assert match_article([{"title": "Канал Грибоедова"}, house], "санкт-петербург", place) == house
    assert landmark_match(place, house, "Канал Грибоедова. Вид со Спаса-на-Крови.jpg", {})
    assert not landmark_match(place, house, "Канал Грибоедова.jpg", {})


@pytest.mark.asyncio
@pytest.mark.parametrize("index, expected", [(2, 1), (0, None), (4, None), (None, None)])
async def test_remote_upload_choice_and_cleanup(monkeypatch, index, expected):
    uid = str(uuid4())
    calls = []

    def respond(request):
        path = request.url.path
        calls.append(path)
        if path == "/api/v2/oauth":
            return httpx.Response(200, json={"access_token": "test"})
        if path == "/v1/files":
            assert b'filename="photos.jpg"' in request.content
            return httpx.Response(200, json={"id": uid})
        if path == "/v1/chat/completions":
            payload = json.loads(request.content)
            assert payload["messages"][-1]["attachments"] == [uid]
            assert payload["max_tokens"] <= 32
            assert list(payload["response_format"]["schema"]["properties"]) == ["index"]
            if index is None:
                return httpx.Response(503)
            result = json.dumps({"index": index})
            return httpx.Response(200, json={"choices": [{"message": {"content": result}}]})
        assert path == f"/v1/files/{uid}/delete"
        return httpx.Response(200)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(respond), **kw))
    model = GigaChatPlannerClient(Settings(_env_file=None, MODEL_CREDENTIALS="test", MODEL_PROVIDER="gigachat"))
    request = model.choose_photo("city", [pixels("red"), pixels("blue")])
    if index is None:
        with pytest.raises(httpx.HTTPStatusError):
            await request
    else:
        assert await request == expected
    await model.finish_photo_cleanup()
    assert calls[-1] == f"/v1/files/{uid}/delete"


@pytest.mark.asyncio
async def test_simultaneous_cards_do_not_upload_at_once(monkeypatch):
    client = GigaChatPlannerClient(Settings(_env_file=None, MODEL_PROVIDER="gigachat"))
    active = 0

    async def compare(*args):
        nonlocal active
        active += 1
        await asyncio.sleep(0)
        assert active == 1
        active -= 1
        return 0

    monkeypatch.setattr(client, "_compare_photos", compare)
    assert await asyncio.gather(*(client.choose_photo(str(i), [b"test"]) for i in range(3))) == [0, 0, 0]


@pytest.mark.asyncio
async def test_reuses_inflight_request_and_preserves_credit_after_bad_download(monkeypatch):
    photos._cache.clear()
    hits = []

    async def pages(client, api, **params):
        if api == photos.WIKIPEDIA:
            if "pageids" in params:
                return [{"images": [{"title": "Файл:Bridge London.jpg"}]}]
            return [{"pageid": 123, "title": "Bridge", "pageimage": "Broken.jpg"}]
        return [{"title": "File:" + n, "imageinfo": [{
            "mime": "image/jpeg", "thumburl": "https://upload.wikimedia.org/" + n,
            "descriptionurl": "https://commons.wikimedia.org/wiki/File:" + n,
            "extmetadata": {"LicenseShortName": {"value": "CC BY 4.0"},
                            "LicenseUrl": {"value": "https://creativecommons.org/licenses/by/4.0/"},
                            "Artist": {"value": n}},
        }]} for n in ["Broken.jpg", "Bridge London.jpg"]]

    async def thumbnail(client, photo):
        return None if "Broken" in photo.url else b"valid"

    async def choose(subject, images):
        hits.append(images)
        return 0

    monkeypatch.setattr(photos, "_pages", pages)
    monkeypatch.setattr(photos, "_thumbnail", thumbnail)
    results = await asyncio.gather(*(photos.activity_photo("London", "Bridge", "town", choose) for _ in range(3)))
    assert hits == [[b"valid"]]
    assert all(r.selectedByVision and r.author == "Bridge London.jpg" for r in results)


def test_supplementary_gallery_ignores_nearby_square():
    from services.travel_planner.photo_candidates import related_gallery

    street = {"title": "Проспект Андраши", "langlinks": [{"title": "Andrássy út"}]}
    avenue = {"title": "File:Andrássy út.jpg"}
    square = {"title": "File:Hősök tere éjszaka - Budapest.jpg"}
    assert related_gallery(street, [square, avenue]) == [avenue]


@pytest.mark.asyncio
async def test_return_choice_before_cleanup_and_wait_for_deletion(monkeypatch):
    started = asyncio.Event()
    release = asyncio.Event()

    async def respond(request):
        if request.url.path == "/api/v2/oauth":
            return httpx.Response(200, json={"access_token": "test"})
        if request.url.path == "/v1/files":
            return httpx.Response(200, json={"id": str(uuid4())})
        if request.url.path.endswith("/delete"):
            started.set()
            await release.wait()
            return httpx.Response(200)
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"index": 1}'}}]})

    original = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(respond), **kw))
    model = GigaChatPlannerClient(Settings(_env_file=None, MODEL_CREDENTIALS="test", MODEL_PROVIDER="gigachat"))
    async with asyncio.timeout(2):
        assert await model.choose_photo("city", [pixels("blue")]) == 0
        await started.wait()
        release.set()
        await model.finish_photo_cleanup()
        assert not model._photo_cleanup
