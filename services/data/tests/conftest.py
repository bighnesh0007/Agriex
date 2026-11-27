import os

# Settings are read at import time; point them at throwaway test stores first.
os.environ.setdefault(
    "MONGODB_URI_DATA", "mongodb://127.0.0.1:27018/agriex_data_test?directConnection=true"
)
os.environ.setdefault("REDIS_URL", "redis://127.0.0.1:6380/14")
os.environ.setdefault("AUTH_URL", "http://unused")
os.environ.setdefault("JWT_ISSUER", "agriex-auth")
os.environ.setdefault("JWT_AUDIENCE", "agriex")

import pytest


@pytest.fixture
def anyio_backend():
    return "asyncio"
