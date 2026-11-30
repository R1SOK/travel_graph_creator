from __future__ import annotations

import json
from typing import Any

import httpx


class AviasalesMcpClient:
    """Small Streamable HTTP client for one initialized MCP session."""

    def __init__(self, url: str, token: str, timeout: float) -> None:
        self.url, self.token, self.timeout = url, token, timeout

    @staticmethod
    def _envelope(response: httpx.Response) -> dict[str, Any]:
        response.raise_for_status()
        if "text/event-stream" in response.headers.get("content-type", ""):
            data = [line[5:].strip() for line in response.text.splitlines() if line.startswith("data:")]
            value = json.loads("\n".join(data))
        else:
            value = response.json()
        if not isinstance(value, dict) or value.get("error"):
            raise ValueError("Aviasales MCP returned an error")
        return value

    async def search(self, arguments: dict[str, Any]) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {self.token}", "Accept": "application/json, text/event-stream"}
        async with httpx.AsyncClient(timeout=self.timeout, headers=headers) as client:
            response = await client.post(self.url, json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
                "protocolVersion": "2025-03-26", "capabilities": {},
                "clientInfo": {"name": "trip-planner", "version": "1.0"},
            }})
            self._envelope(response)
            session = response.headers.get("mcp-session-id")
            if session:
                client.headers["Mcp-Session-Id"] = session
            response = await client.post(self.url, json={"jsonrpc": "2.0", "method": "notifications/initialized"})
            response.raise_for_status()
            response = await client.post(self.url, json={"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {
                "name": "search_flights", "arguments": arguments,
            }})
            result = self._envelope(response).get("result", {})
            if result.get("isError"):
                raise ValueError("Aviasales search failed")
            value = result.get("structuredContent")
            if not isinstance(value, dict):
                text = next((item.get("text") for item in result.get("content", []) if item.get("type") == "text"), None)
                value = json.loads(text)
            if not isinstance(value, dict) or value.get("status") != "ok":
                raise ValueError("Aviasales search returned no valid response")
            return value
