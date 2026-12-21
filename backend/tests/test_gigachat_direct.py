import json
import time
from urllib.parse import parse_qs
from uuid import UUID

import httpx
import pytest

from contracts.travel import ChatMessage
from domain.travel_planner.errors import GigaChatAuthError, PlannerConfigurationError
from infrastructure.gigachat.client import GigaChatPlannerClient
from settings.settings import Settings


TURN = {"action": "clarify", "assistantMessage": "Когда едем?", "draft": {}, "changedEntityIds": []}


def make_client(monkeypatch, handler, **settings):
    original_client = httpx.AsyncClient
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: original_client(transport=transport, **kwargs))
    return GigaChatPlannerClient(Settings(
        _env_file=None,
        POSTGRES_DB="test", POSTGRES_USER="test", POSTGRES_PASSWORD="test",
        GIGACHAT_CREDENTIALS="test-only-key", GIGACHAT_MAX_RETRIES=0,
        **settings,
    ))


@pytest.mark.asyncio
async def test_direct_oauth_history_and_token_cache(monkeypatch):
    oauth_calls = []
    history = [ChatMessage(role="user" if i % 2 == 0 else "assistant", content=f"message-{i}") for i in range(15)]

    def handler(request):
        if request.url.path == "/api/v2/oauth":
            assert str(request.url) == "https://ngw.devices.sberbank.ru:9443/api/v2/oauth"
            assert request.headers["Authorization"] == "Basic test-only-key"
            assert UUID(request.headers["RqUID"]).version == 4
            assert parse_qs(request.content.decode()) == {"scope": ["GIGACHAT_API_PERS"]}
            oauth_calls.append(request)
            return httpx.Response(200, json={"access_token": "test-token", "expires_at": (time.time() + 1800) * 1000})
        assert str(request.url) == "https://api.giga.chat/v1/chat/completions"
        assert request.headers["Authorization"] == "Bearer test-token"
        payload = json.loads(request.content)
        assert payload["model"] == "GigaChat-3-Ultra"
        assert payload["messages"][0]["role"] == "system"
        assert payload["messages"][1:] == [{"role": m.role, "content": m.content} for m in history]
        assert payload["response_format"]["type"] == "json_schema"
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(TURN)}}]})

    client = make_client(monkeypatch, handler)
    for _ in range(2):
        turn = await client.generate_plan(history=history, current_draft=None)
        assert turn.assistant_message == "Когда едем?"
    assert len(oauth_calls) == 1


@pytest.mark.asyncio
async def test_expired_token_refreshed_on_401_even_without_retries(monkeypatch):
    oauth_calls = []
    chat_calls = []

    def handler(request):
        if request.url.path == "/api/v2/oauth":
            oauth_calls.append(request)
            return httpx.Response(200, json={"access_token": f"token-{len(oauth_calls)}", "expires_at": time.time() + 1800})
        chat_calls.append(request)
        if len(chat_calls) == 1:
            return httpx.Response(401)
        assert request.headers["Authorization"] == "Bearer token-2"
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(TURN)}}]})

    client = make_client(monkeypatch, handler)
    await client.generate_plan(history=[ChatMessage(role="user", content="test")], current_draft=None)
    assert len(oauth_calls) == 2
    assert len(chat_calls) == 2


@pytest.mark.asyncio
async def test_auth_error_does_not_expose_response_secrets(monkeypatch):
    client = make_client(monkeypatch, lambda request: httpx.Response(401, text="secret-provider-detail"))
    with pytest.raises(GigaChatAuthError, match="authorization failed") as error:
        await client.generate_plan(history=[ChatMessage(role="user", content="test")], current_draft=None)
    assert "secret-provider-detail" not in str(error.value)


@pytest.mark.asyncio
async def test_missing_key_fails_before_network():
    client = GigaChatPlannerClient(Settings(
        _env_file=None, POSTGRES_DB="test", POSTGRES_USER="test", POSTGRES_PASSWORD="test",
        GIGACHAT_CREDENTIALS=None,
    ))
    with pytest.raises(PlannerConfigurationError, match="GIGACHAT_CREDENTIALS"):
        await client.generate_plan(history=[ChatMessage(role="user", content="test")], current_draft=None)
