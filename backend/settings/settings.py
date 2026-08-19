from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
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

    # ==== Travel planner / GigaChat ====
    # `autorization_key` is kept as an input alias because this is the name
    # currently used in the hackathon .env. New environments should use the
    # correctly spelled GIGACHAT_CREDENTIALS.
    GIGACHAT_CREDENTIALS: str | None = Field(
        default=None,
        validation_alias=AliasChoices(
            "GIGACHAT_CREDENTIALS",
            "authorization_key",
            "autorization_key",
        ),
    )
    GIGACHAT_CLIENT_ID: str | None = Field(
        default=None,
        validation_alias=AliasChoices("GIGACHAT_CLIENT_ID", "client_id"),
    )
    GIGACHAT_SCOPE: str = Field(
        default="GIGACHAT_API_PERS",
        validation_alias=AliasChoices("GIGACHAT_SCOPE", "scope"),
    )
    GIGACHAT_MODEL: str = "GigaChat-3-Ultra"
    GIGACHAT_BASE_URL: str = "https://api.giga.chat/v1"
    GIGACHAT_AUTH_URL: str = (
        "https://ngw.devices.sberbank.ru:9443/api/v2/oauth"
    )
    # GigaChat examples require the Russian National CA chain. The hackathon
    # container does not install it yet, so TLS verification is disabled by
    # default for the prototype. Set true after adding the CA bundle.
    GIGACHAT_VERIFY_SSL: bool = False
    GIGACHAT_TIMEOUT_SECONDS: float = 90.0
    GIGACHAT_MAX_RETRIES: int = 1
    GIGACHAT_TEMPERATURE: float = 0.1
    GIGACHAT_MAX_TOKENS: int = 12_000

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

    @property
    def database_url(self) -> str:
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )


settings = Settings()
