from agriex_common import ServiceSettings


class Settings(ServiceSettings):
    data_port: int = 8002
    mongodb_uri_data: str
    redis_url: str
    # Open-Meteo's free tier is non-commercial only (CC-BY 4.0, 10k calls/day).
    # Production must switch to IMD or a paid Open-Meteo plan.
    open_meteo_url: str = "https://api.open-meteo.com/v1/forecast"
    alert_interval_s: int = 3 * 3600


settings = Settings()
settings.assert_safe_mongo_uri(settings.mongodb_uri_data)
