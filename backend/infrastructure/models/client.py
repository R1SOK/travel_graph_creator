from __future__ import annotations

import asyncio
import json
import ssl
import time
from typing import Any, TypeVar
from uuid import uuid4

import httpx
from pydantic import BaseModel, ValidationError

from contracts.travel import ChatMessage
from domain.travel_planner.errors import (
    GigaChatAuthError,
    GigaChatRateLimitError,
    GigaChatResponseError,
    PlannerConfigurationError,
)
from domain.travel_planner.models import PlannerTurn
from services.travel_planner.draft_hydrator import strip_draft_for_llm
from infrastructure.models.prompts import build_repair_prompt, build_system_prompt
from infrastructure.models.response_schema import build_planner_response_schema
from settings.settings import Settings


ResponseModel = TypeVar("ResponseModel", bound=BaseModel)


class GigaChatPlannerClient:
    """Direct GigaChat API client with token caching and bounded retries."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._access_token: str | None = None
        self._access_token_expires_at = 0.0
        self._token_lock = asyncio.Lock()
        self._verify: ssl.SSLContext | bool = settings.MODEL_VERIFY_SSL
        if settings.MODEL_CA_BUNDLE:
            self._verify = ssl.create_default_context()
            self._verify.load_verify_locations(cafile=settings.MODEL_CA_BUNDLE)

    async def generate_plan(
        self,
        *,
        history: list[ChatMessage],
        current_draft: dict[str, Any] | None,
    ) -> PlannerTurn:
        messages = self._build_messages(history, current_draft=current_draft)
        return await self._complete(messages)

    async def repair_plan(
        self,
        *,
        history: list[ChatMessage],
        current_draft: dict[str, Any] | None,
        invalid_result: dict[str, Any] | str | None,
        validation_errors: list[str],
    ) -> PlannerTurn:
        messages = self._build_messages(history, current_draft=current_draft)
        messages.extend(
            [
                {
                    "role": "assistant",
                    "content": self._serialize_invalid_result(invalid_result),
                },
                {
                    "role": "user",
                    "content": build_repair_prompt(validation_errors),
                },
            ]
        )
        return await self._complete(messages)

    def _build_messages(
        self,
        history: list[ChatMessage],
        *,
        current_draft: dict[str, Any] | None,
    ) -> list[dict[str, str]]:
        system_content = build_system_prompt()
        if current_draft is not None:
            system_content += (
                "\nТекущий маршрут. Используй его как базу и сохраняй стабильные ID:\n"
                + json.dumps(
                    strip_draft_for_llm(current_draft),
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
            )
        messages: list[dict[str, str]] = [
            {"role": "system", "content": system_content}
        ]
        messages.extend(
            {"role": message.role, "content": message.content}
            for message in history
        )
        return messages

    @staticmethod
    def _serialize_invalid_result(value: dict[str, Any] | str | None) -> str:
        if isinstance(value, str):
            return value[:50_000]
        if value is None:
            return "{}"
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))[:50_000]

    async def _complete(self, messages: list[dict[str, str]]) -> PlannerTurn:
        return await self.structured_response(messages, PlannerTurn)

    async def structured_response(
        self, messages: list[dict[str, str]], model: type[ResponseModel],
    ) -> ResponseModel:
        schema = build_planner_response_schema() if model is PlannerTurn else model.model_json_schema()
        threeai = self._settings.MODEL_PROVIDER == "threeai"
        token = self._settings.THREEAI_API_KEY if threeai else await self._get_access_token()
        if not token:
            raise PlannerConfigurationError("THREEAI_API_KEY is not configured")
        payload = {
            "model": self._settings.THREEAI_MODEL if threeai else self._settings.MODEL_MODEL,
            "messages": messages,
            "temperature": self._settings.MODEL_TEMPERATURE,
            "max_tokens": self._settings.MODEL_MAX_TOKENS,
            "response_format": {
                "type": "json_schema",
                "schema": schema,
                "strict": True,
            },
        }

        if threeai:
            payload["response_format"] = {"type": "json_object"}
            payload["messages"] = [dict(message) for message in messages]
            hint = " (поля tripIntent, nodes и stages находятся внутри draft)" if model is PlannerTurn else ""
            payload["messages"][0]["content"] += f"\n\nJSON Schema полного ответа{hint}:\n" + json.dumps(schema, ensure_ascii=False, separators=(",", ":"))
        base_url = "https://api.3ai.codes/v1" if threeai else self._settings.MODEL_BASE_URL.rstrip("/")
        response = await self._request_with_retry(
            "POST",
            f"{base_url}/chat/completions",
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            json=payload,
            refresh_token_on_401=not threeai,
        )
        try:
            content = response.json()["choices"][0]["message"]["content"]
            raw_turn = json.loads(content)
            return model.model_validate(raw_turn)
        except (KeyError, IndexError, TypeError, json.JSONDecodeError, ValidationError) as error:
            raise GigaChatResponseError(
                "GigaChat returned an invalid structured planner response"
            ) from error

    async def _get_access_token(self, *, force_refresh: bool = False) -> str:
        credentials = self._settings.MODEL_CREDENTIALS
        if not credentials:
            raise PlannerConfigurationError(
                "GIGACHAT_CREDENTIALS is not configured"
            )
        now = time.time()
        if (
            not force_refresh
            and self._access_token
            and now < self._access_token_expires_at - 60
        ):
            return self._access_token

        async with self._token_lock:
            now = time.time()
            if (
                not force_refresh
                and self._access_token
                and now < self._access_token_expires_at - 60
            ):
                return self._access_token

            normalized = credentials.strip()
            if normalized.lower().startswith("basic "):
                normalized = normalized[6:].strip()
            response = await self._request_with_retry(
                "POST",
                self._settings.MODEL_AUTH_URL,
                headers={
                    "Accept": "application/json",
                    "Authorization": f"Basic {normalized}",
                    "Content-Type": "application/x-www-form-urlencoded",
                    "RqUID": str(uuid4()),
                },
                data={"scope": self._settings.MODEL_SCOPE},
            )
            try:
                body = response.json()
                self._access_token = str(body["access_token"])
                raw_expiry = float(body.get("expires_at", now + 1_800))
                if raw_expiry > 10_000_000_000:
                    raw_expiry /= 1_000
                self._access_token_expires_at = raw_expiry
            except (KeyError, TypeError, ValueError) as error:
                raise GigaChatAuthError(
                    "GigaChat OAuth response does not contain a valid token"
                ) from error
            return self._access_token

    async def _request_with_retry(
        self,
        method: str,
        url: str,
        *,
        refresh_token_on_401: bool = False,
        **kwargs: Any,
    ) -> httpx.Response:
        attempts = self._settings.MODEL_MAX_RETRIES + 1
        if refresh_token_on_401:
            attempts += 1
        refreshed = False
        last_error: Exception | None = None
        for attempt in range(attempts):
            try:
                async with httpx.AsyncClient(
                    verify=self._verify,
                    timeout=self._settings.MODEL_TIMEOUT_SECONDS,
                ) as client:
                    response = await client.request(method, url, **kwargs)
            except httpx.RequestError as error:
                last_error = error
                if attempt + 1 >= attempts:
                    raise GigaChatResponseError(
                        "GigaChat request failed"
                    ) from error
                await asyncio.sleep(0.5 * (2**attempt))
                continue

            if response.status_code == 401:
                if refresh_token_on_401 and not refreshed:
                    refreshed = True
                    fresh_token = await self._get_access_token(force_refresh=True)
                    headers = dict(kwargs.get("headers") or {})
                    headers["Authorization"] = f"Bearer {fresh_token}"
                    kwargs["headers"] = headers
                    continue
                raise GigaChatAuthError("GigaChat authorization failed")
            if response.status_code == 429:
                if attempt + 1 < attempts:
                    await asyncio.sleep(0.5 * (2**attempt))
                    continue
                raise GigaChatRateLimitError("GigaChat rate limit exceeded")
            if response.status_code >= 500:
                if attempt + 1 < attempts:
                    await asyncio.sleep(0.5 * (2**attempt))
                    continue
                raise GigaChatResponseError(
                    f"GigaChat server error: {response.status_code}"
                )
            if response.status_code >= 400:
                raise GigaChatResponseError(
                    f"GigaChat rejected request with status {response.status_code}"
                )
            return response

        raise GigaChatResponseError("GigaChat request failed") from last_error
