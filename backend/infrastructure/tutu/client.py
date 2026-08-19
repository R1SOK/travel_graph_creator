from __future__ import annotations

import json
from typing import Any
from uuid import uuid4

import httpx


class TutuMcpError(RuntimeError):
    pass


class TutuMcpClient:
    def __init__(
        self,
        *,
        url: str,
        timeout_seconds: float,
        verify_ssl: bool,
    ) -> None:
        self._url = url
        self._timeout = timeout_seconds
        self._verify_ssl = verify_ssl

    async def call_tool(
        self,
        name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]:
        payload = {
            "jsonrpc": "2.0",
            "id": str(uuid4()),
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments},
        }
        headers = {
            "Accept": "application/json, text/event-stream",
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout,
                verify=self._verify_ssl,
            ) as client:
                response = await client.post(self._url, json=payload, headers=headers)
                response.raise_for_status()
        except httpx.HTTPError as error:
            raise TutuMcpError(f"Tutu MCP request failed: {error}") from error

        try:
            envelope = response.json()
            if envelope.get("error"):
                raise TutuMcpError(str(envelope["error"]))
            result = envelope["result"]
            if result.get("isError"):
                text = _first_text(result.get("content", []))
                raise TutuMcpError(text or "Tutu MCP tool returned an error")
            text = _first_text(result.get("content", []))
            if text is None:
                raise TutuMcpError("Tutu MCP response has no text content")
            decoded = json.loads(text)
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as error:
            raise TutuMcpError("Invalid Tutu MCP response") from error
        if not isinstance(decoded, dict):
            raise TutuMcpError("Tutu MCP tool result must be an object")
        return decoded


def _first_text(content: list[dict[str, Any]]) -> str | None:
    for item in content:
        if item.get("type") == "text" and isinstance(item.get("text"), str):
            return item["text"]
    return None
