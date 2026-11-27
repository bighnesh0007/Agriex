import uvicorn

from .settings import settings

uvicorn.run(
    "agriex_data.main:app",
    host="127.0.0.1",
    port=settings.data_port,
    reload=settings.node_env == "development",
)
