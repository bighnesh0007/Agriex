from datetime import datetime, timedelta, timezone

from agriex_data.rules import cold_risk, evaluate, heat_stress, rain_skip_irrigation, spray_window
from agriex_data.weather import Forecast, Hour

IST = timezone(timedelta(hours=5, minutes=30))
NOW = datetime(2026, 11, 27, 0, 0, tzinfo=IST)


def forecast(temp=28.0, rain=0.0, wind=5.0, hours=72, **overrides) -> Forecast:
    """72 calm, dry hours; `overrides` maps hour index -> dict of changed values."""
    out = []
    for i in range(hours):
        o = overrides.get(f"h{i}", {})
        out.append(
            Hour(
                NOW + timedelta(hours=i),
                o.get("temp", temp),
                o.get("rain", rain),
                o.get("wind", wind),
            )
        )
    return Forecast("test", "test", out)


def test_calm_dry_mild_weather_gives_only_a_spray_window():
    kinds = [a.kind for a in evaluate(forecast(), NOW)]
    assert kinds == ["spray_window"]


def test_rain_threshold_is_inclusive_and_summed_over_48h():
    assert rain_skip_irrigation(forecast(h10={"rain": 4.9}, h20={"rain": 4.9}), NOW) is None
    alert = rain_skip_irrigation(forecast(h10={"rain": 5.0}, h20={"rain": 5.0}), NOW)
    assert (
        alert and alert.params == {"rain_mm": 10.0} and alert.starts_at == NOW + timedelta(hours=10)
    )


def test_rain_after_48h_does_not_count():
    assert rain_skip_irrigation(forecast(h50={"rain": 30}), NOW) is None


def test_spray_window_starts_in_daylight_and_needs_dry_hours_after():
    a = spray_window(forecast(), NOW)
    assert a and a.starts_at.hour == 6 and a.params["hours"] >= 3

    # Rain at 09:00 makes 06:00-08:00 unsafe (it falls in their 6 dry hours) and 09:00 itself wet;
    # the first safe window is the next run that has 6 dry hours after it.
    a = spray_window(forecast(h9={"rain": 1.0}), NOW)
    assert a and a.starts_at > NOW + timedelta(hours=9)


def test_no_spray_window_when_windy_all_day():
    assert spray_window(forecast(wind=20.0), NOW) is None


def test_heat_and_cold_thresholds():
    assert heat_stress(forecast(h14={"temp": 39.9}), NOW) is None
    assert heat_stress(forecast(h14={"temp": 40.0}), NOW).params == {"max_c": 40.0}
    assert cold_risk(forecast(h3={"temp": 4.1}), NOW) is None
    assert cold_risk(forecast(h3={"temp": 3.0}), NOW).severity == "warning"


def test_past_hours_are_ignored():
    later = NOW + timedelta(hours=30)
    assert heat_stress(forecast(h14={"temp": 45}), later) is None
