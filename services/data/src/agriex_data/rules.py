"""
Alert rules: pure functions from a forecast to alert drafts.

The thresholds are DEFAULTS for a first version and must be reviewed by an
agronomist per crop and region before they are presented as advice. They live in
one table so that review edits data, not logic.
"""

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from .weather import Forecast, Hour

THRESHOLDS = {
    "rain_skip_irrigation_mm_48h": 10.0,
    "spray_max_wind_kmh": 15.0,
    "spray_dry_hours_after": 6,
    "spray_min_window_hours": 3,
    "spray_daylight": (6, 18),
    "heat_c": 40.0,
    "cold_c": 4.0,
}


@dataclass(frozen=True)
class AlertDraft:
    kind: str
    severity: str  # "info" | "warning"
    starts_at: datetime
    ends_at: datetime
    # Clients render text from kind + params in the farmer's language; title/message are the English fallback.
    params: dict = field(default_factory=dict)
    title: str = ""
    message: str = ""


def _upcoming(f: Forecast, now: datetime, hours: int) -> list[Hour]:
    return [h for h in f.hours if now <= h.at < now + timedelta(hours=hours)]


def rain_skip_irrigation(f: Forecast, now: datetime, t=THRESHOLDS) -> AlertDraft | None:
    window = _upcoming(f, now, 48)
    total = round(sum(h.precip_mm for h in window), 1)
    if total < t["rain_skip_irrigation_mm_48h"]:
        return None
    first = next(h for h in window if h.precip_mm > 0)
    return AlertDraft(
        "rain_skip_irrigation",
        "info",
        first.at,
        window[-1].at + timedelta(hours=1),
        {"rain_mm": total},
        "Rain expected — consider skipping irrigation",
        f"About {total} mm of rain is forecast in the next 48 hours.",
    )


def spray_window(f: Forecast, now: datetime, t=THRESHOLDS) -> AlertDraft | None:
    hours = _upcoming(f, now, 48 + t["spray_dry_hours_after"])
    start, end = t["spray_daylight"]
    dry_after = t["spray_dry_hours_after"]

    def ok(i: int) -> bool:
        h = hours[i]
        after = hours[i + 1 : i + 1 + dry_after]
        return (
            start <= h.at.hour < end
            and h.wind_kmh < t["spray_max_wind_kmh"]
            and h.precip_mm == 0
            and len(after) == dry_after  # can't promise dryness past the forecast's end
            and sum(a.precip_mm for a in after) == 0
        )

    run: list[Hour] = []
    for i in range(len(hours)):
        if ok(i) and (not run or hours[i].at - run[-1].at == timedelta(hours=1)):
            run.append(hours[i])
        elif ok(i):
            run = [hours[i]]
        else:
            if len(run) >= t["spray_min_window_hours"]:
                break
            run = []
    if len(run) < t["spray_min_window_hours"]:
        return None
    max_wind = max(h.wind_kmh for h in run)
    return AlertDraft(
        "spray_window",
        "info",
        run[0].at,
        run[-1].at + timedelta(hours=1),
        {"hours": len(run), "max_wind_kmh": max_wind},
        "Good window for spraying",
        f"Low wind (under {round(max_wind)} km/h) and no rain for {len(run)} hours, with {dry_after} dry hours after.",
    )


def heat_stress(f: Forecast, now: datetime, t=THRESHOLDS) -> AlertDraft | None:
    hot = [h for h in _upcoming(f, now, 72) if h.temp_c >= t["heat_c"]]
    if not hot:
        return None
    peak = max(h.temp_c for h in hot)
    return AlertDraft(
        "heat_stress",
        "warning",
        hot[0].at,
        hot[-1].at + timedelta(hours=1),
        {"max_c": peak},
        "Extreme heat forecast",
        f"Temperatures up to {peak} °C are forecast.",
    )


def cold_risk(f: Forecast, now: datetime, t=THRESHOLDS) -> AlertDraft | None:
    cold = [h for h in _upcoming(f, now, 72) if h.temp_c <= t["cold_c"]]
    if not cold:
        return None
    low = min(h.temp_c for h in cold)
    return AlertDraft(
        "cold_risk",
        "warning",
        cold[0].at,
        cold[-1].at + timedelta(hours=1),
        {"min_c": low},
        "Cold night forecast",
        f"Temperatures down to {low} °C are forecast.",
    )


RULES = (rain_skip_irrigation, spray_window, heat_stress, cold_risk)


def evaluate(f: Forecast, now: datetime) -> list[AlertDraft]:
    return [a for rule in RULES if (a := rule(f, now))]
