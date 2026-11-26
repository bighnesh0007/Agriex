import uvicorn

from .settings import settings

uvicorn.run(
    "agriex_intelligence.main:app",
    host="127.0.0.1",
    port=settings.intelligence_port,
    reload=settings.node_env == "development",
)
