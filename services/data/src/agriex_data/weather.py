"""Weather providers behind one interface, so Open-Meteo can be swapped for IMD."""

import json
import logging
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from typing import Protocol

import httpx
from redis.asyncio import Redis

# ~5 km cells: fields this close share a forecast, which keeps provider calls
# proportional to area covered, not to the number of farmers.
log = logging.getLogger("agriex.data.weather")

GRID_DEG = 0.05
CACHE_TTL_S = 3600


@dataclass(frozen=True)
class Hour:
    at: datetime  # timezone-aware, in the field's local time
    temp_c: float
    precip_mm: float
    wind_kmh: float


@dataclass(frozen=True)
class Forecast:
    source: str
    attribution: str
    hours: list[Hour]


class WeatherProvider(Protocol):
    async def forecast(self, lat: float, lng: float) -> Forecast: ...


def snap(lat: float, lng: float) -> tuple[float, float]:
    """Centre of the grid cell containing the point."""
    return (round(round(lat / GRID_DEG) * GRID_DEG, 4), round(round(lng / GRID_DEG) * GRID_DEG, 4))


def parse_open_meteo(payload: dict) -> Forecast:
    tz = timezone(timedelta(seconds=payload["utc_offset_seconds"]))
    h = payload["hourly"]
    hours = [
        Hour(
            at=datetime.fromisoformat(t).replace(tzinfo=tz),
            temp_c=temp,
            precip_mm=rain,
            wind_kmh=wind,
        )
        for t, temp, rain, wind in zip(
            h["time"], h["temperature_2m"], h["precipitation"], h["wind_speed_10m"], strict=True
        )
        # The API returns null for hours it has no model data for; those can't drive an alert.
        if None not in (temp, rain, wind)
    ]
    return Forecast(
        source="open-meteo", attribution="Weather data by Open-Meteo.com (CC BY 4.0)", hours=hours
    )


class OpenMeteo:
    def __init__(self, url: str, http: httpx.AsyncClient, redis: Redis | None = None):
        self.url, self.http, self.redis = url, http, redis

    async def forecast(self, lat: float, lng: float) -> Forecast:
        lat, lng = snap(lat, lng)
        key = f"weather:open-meteo:{lat}:{lng}"
        if self.redis and (hit := await self._cache_get(key)):
            return parse_open_meteo(hit)
        r = await self.http.get(
            self.url,
            params={
                "latitude": lat,
                "longitude": lng,
                "hourly": "temperature_2m,precipitation,wind_speed_10m",
                "forecast_days": 3,
                "timezone": "auto",
                "wind_speed_unit": "kmh",
            },
            timeout=20,
        )
        r.raise_for_status()
        payload = r.json()
        if self.redis:
            await self._cache_set(key, payload)
        return parse_open_meteo(payload)

    async def _cache_get(self, key: str) -> dict | None:
        try:
            raw = await self.redis.get(key)
            return json.loads(raw) if raw else None
        except Exception:  # noqa: BLE001 — a cache outage must not stop alerts
            return None

    async def _cache_set(self, key: str, payload: dict) -> None:
        try:
            await self.redis.set(key, json.dumps(payload), ex=CACHE_TTL_S)
        except Exception:
            log.warning("weather cache write failed", exc_info=True)


def hour_to_dict(h: Hour) -> dict:
    return {**asdict(h), "at": h.at.isoformat()}
