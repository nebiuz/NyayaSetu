from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    storage_dir: Path = Path("./data")
    # Comma-separated origins in .env (e.g. http://localhost:5173,http://127.0.0.1:5173).
    cors_origins: str = "http://localhost:5173"

    @property
    def cors_allowed(self) -> list[str]:
        return [p.strip() for p in self.cors_origins.split(",") if p.strip()]

    # LLM (OpenAI-compatible).  Leave OPENAI_API_KEY unset to fall back to a
    # rule-based extractor — useful for offline demos.
    llm_base_url: str = "https://api.openai.com/v1"
    llm_model: str = "gpt-4o-mini"
    openai_api_key: str | None = None
    llm_timeout_s: float = 90.0
    llm_temperature: float = 0.0

    @property
    def llm_active(self) -> bool:
        return bool(self.openai_api_key)

    @property
    def pdfs_dir(self) -> Path:
        return self.storage_dir / "pdfs"

    @property
    def db_path(self) -> Path:
        return self.storage_dir / "nyayasetu.sqlite3"


@lru_cache
def get_settings() -> Settings:
    return Settings()
