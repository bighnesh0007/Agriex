from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# Same single .env the Node services read, so there is one place to configure the stack.
_ROOT_ENV = Path(__file__).resolve().parents[4] / ".env"


class ServiceSettings(BaseSettings):
    """Validated once at import; a misconfigured service fails at boot, not mid-request."""

    model_config = SettingsConfigDict(env_file=_ROOT_ENV, extra="ignore")

    node_env: str = "development"
    auth_url: str
    jwt_issuer: str
    jwt_audience: str

    @property
    def jwks_url(self) -> str:
        return f"{self.auth_url}/.well-known/jwks.json"
