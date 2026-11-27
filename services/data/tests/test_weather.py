import json
from pathlib import Path

from agriex_data.weather import parse_open_meteo, snap

FIXTURE = json.loads((Path(__file__).parent / "fixtures/open_meteo_bhubaneswar.json").read_text())


def test_parses_a_real_open_meteo_response():
    f = parse_open_meteo(FIXTURE)
    assert len(f.hours) == len(FIXTURE["hourly"]["time"]) == 72
    first = f.hours[0]
    # Local time with the provider's offset (IST), not naive and not UTC.
    assert first.at.utcoffset().total_seconds() == FIXTURE["utc_offset_seconds"] == 19800
    assert first.temp_c == FIXTURE["hourly"]["temperature_2m"][0]
    assert "Open-Meteo" in f.attribution


def test_null_hours_are_dropped():
    payload = json.loads(json.dumps(FIXTURE))
    payload["hourly"]["precipitation"][5] = None
    assert len(parse_open_meteo(payload).hours) == 71


def test_snap_groups_nearby_fields_into_one_cell():
    assert snap(20.2701, 85.8199) == snap(20.2649, 85.8151) == (20.25, 85.8)
    assert snap(20.30, 85.80) != snap(20.25, 85.80)
