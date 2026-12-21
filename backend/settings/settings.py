from typing import Literal
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        populate_by_name=True,
    )

    # ==== Postgres ====
    POSTGRES_HOST: str = "postgres"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str
    POSTGRES_USER: str
    POSTGRES_PASSWORD: str

    # ==== DB Pool/Echo ====
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 10
    DB_ECHO: bool = False
    
    ROOT_PATH: str = "/api"

    MOCK_STREAM_DELAY_MS: int = 120

    # ==== Model API (server-side credentials only) ====
    MODEL_PROVIDER: Literal["gigachat", "threeai"] = "gigachat"
    THREEAI_API_KEY: str | None = None
    THREEAI_MODEL: str = "gpt-6.1-terra"
    MODEL_CREDENTIALS: str | None = Field(default=None, validation_alias=AliasChoices("MODEL_CREDENTIALS", "GIGACHAT_CREDENTIALS"))
    MODEL_SCOPE: Literal[
        "GIGACHAT_API_PERS", "GIGACHAT_API_B2B", "GIGACHAT_API_CORP"
    ] = Field(default="GIGACHAT_API_PERS", validation_alias=AliasChoices("MODEL_SCOPE", "GIGACHAT_SCOPE"))
    MODEL_MODEL: str = Field(default="GigaChat-3-Ultra", validation_alias=AliasChoices("MODEL_MODEL", "GIGACHAT_MODEL"))
    MODEL_BASE_URL: str = Field(default="https://api.giga.chat/v1", validation_alias=AliasChoices("MODEL_BASE_URL", "GIGACHAT_BASE_URL"))
    MODEL_AUTH_URL: str = Field(default="https://ngw.devices.sberbank.ru:9443/api/v2/oauth", validation_alias=AliasChoices("MODEL_AUTH_URL", "GIGACHAT_AUTH_URL"))
    MODEL_VERIFY_SSL: bool = Field(default=True, validation_alias=AliasChoices("MODEL_VERIFY_SSL", "GIGACHAT_VERIFY_SSL"))
    MODEL_CA_BUNDLE: str | None = Field(default=None, validation_alias=AliasChoices("MODEL_CA_BUNDLE", "GIGACHAT_CA_BUNDLE"))
    MODEL_TIMEOUT_SECONDS: float = Field(default=90.0, validation_alias=AliasChoices("MODEL_TIMEOUT_SECONDS", "GIGACHAT_TIMEOUT_SECONDS"))
    MODEL_MAX_RETRIES: int = Field(default=1, validation_alias=AliasChoices("MODEL_MAX_RETRIES", "GIGACHAT_MAX_RETRIES"))
    MODEL_TEMPERATURE: float = Field(default=0.1, validation_alias=AliasChoices("MODEL_TEMPERATURE", "GIGACHAT_TEMPERATURE"))
    MODEL_MAX_TOKENS: int = Field(default=12_000, validation_alias=AliasChoices("MODEL_MAX_TOKENS", "GIGACHAT_MAX_TOKENS"))

    ACTIVITY_PHOTO_VISION: bool = False
    TRAVEL_STREAM_USE_MOCKS: bool = False
    TRAVEL_MAX_HISTORY_MESSAGES: int = 12
    TRAVEL_MAX_MESSAGE_CHARS: int = 10_000
    TRAVEL_MAX_HISTORY_CHARS: int = 40_000

    # ==== Tutu MCP provider enrichment ====
    TUTU_MCP_ENABLED: bool = True
    TUTU_MCP_URL: str = "https://mcp.tutu.ru/mcp"
    TUTU_MCP_TIMEOUT_SECONDS: float = 45.0
    TUTU_MCP_VERIFY_SSL: bool = True
    TUTU_MCP_OFFERS_PER_SEARCH: int = 3

    # Optional local Aviasales MCP sidecar; no token is exposed to the browser.
    AVIASALES_MCP_URL: str | None = None
    AVIASALES_MCP_AUTH_TOKEN: str | None = None
    AVIASALES_MCP_TIMEOUT_SECONDS: float = 25.0

    @property
    def database_url(self) -> str:
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )


settings = Settings()
