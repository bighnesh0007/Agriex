from agriex_common import ServiceSettings


class Settings(ServiceSettings):
    intelligence_port: int = 8001


settings = Settings()
