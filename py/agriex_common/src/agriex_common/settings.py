import re
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# Same single .env the Node services read, so there is one place to configure the stack.
_ROOT_ENV = Path(__file__).resolve().parents[4] / ".env"


LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]", "mongo"}


class ServiceSettings(BaseSettings):
    """Validated once at import; a misconfigured service fails at boot, not mid-request."""

    model_config = SettingsConfigDict(env_file=_ROOT_ENV, extra="ignore")

    node_env: str = "development"
    auth_url: str
    jwt_issuer: str
    jwt_audience: str

    allow_remote_db: bool = False

    def assert_safe_mongo_uri(self, uri: str) -> None:
        """Twin of node-common's assertSafeMongoUri: dev must not touch a shared database."""
        if self.node_env == "production" or self.allow_remote_db:
            return
        hosts = re.sub(r"^mongodb(\+srv)?://", "", uri).split("/")[0].split("@")[-1].split(",")
        remote = [
            h
            for h in (x.rsplit(":", 1)[0] if not x.startswith("[") else x for x in hosts)
            if h not in LOCAL_HOSTS
        ]
        if remote:
            raise SystemExit(
                f"Refusing to start: NODE_ENV={self.node_env} but MongoDB host(s) {remote} are not local. Set ALLOW_REMOTE_DB=1 if intended."
            )

    @property
    def jwks_url(self) -> str:
        return f"{self.auth_url}/.well-known/jwks.json"
