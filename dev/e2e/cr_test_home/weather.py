"""Test weather."""

from __future__ import annotations

from datetime import timedelta

from homeassistant.components.weather import Forecast, WeatherEntity, WeatherEntityFeature
from homeassistant.const import UnitOfPrecipitationDepth, UnitOfSpeed, UnitOfTemperature
from homeassistant.util import dt as dt_util

from .base import TestEntity, setup


class TestWeather(TestEntity, WeatherEntity):
    """A forecast from the file: [[condition, high, low, rain %, rain in, wind], ...]."""

    _attr_native_temperature_unit = UnitOfTemperature.FAHRENHEIT
    _attr_native_wind_speed_unit = UnitOfSpeed.MILES_PER_HOUR
    _attr_native_precipitation_unit = UnitOfPrecipitationDepth.INCHES
    _attr_supported_features = WeatherEntityFeature.FORECAST_DAILY | WeatherEntityFeature.FORECAST_HOURLY

    def __init__(self, item) -> None:
        super().__init__(item)
        attrs = item.get("attrs", {})
        self._attr_condition = item.get("state")
        self._attr_native_temperature = attrs.get("temperature", 35)
        self._attr_humidity = attrs.get("humidity", 80)
        self._attr_native_wind_speed = attrs.get("wind", 6)
        self._days = attrs.get("forecast", [])

    async def async_forecast_daily(self) -> list[Forecast]:
        start = dt_util.start_of_local_day()
        return [
            Forecast(
                datetime=(start + timedelta(days=i)).isoformat(),
                condition=c,
                native_temperature=high,
                native_templow=low,
                precipitation_probability=chance,
                native_precipitation=rain,
                native_wind_speed=wind,
            )
            for i, (c, high, low, chance, rain, wind) in enumerate(self._days)
        ]

    async def async_forecast_hourly(self) -> list[Forecast]:
        now = dt_util.utcnow().replace(minute=0, second=0, microsecond=0)
        out = []
        for i in range(24):
            c, high, low, chance, _rain, wind = self._days[min((i + now.hour) // 24, len(self._days) - 1)]
            out.append(
                Forecast(
                    datetime=(now + timedelta(hours=i)).isoformat(),
                    condition=c,
                    native_temperature=low + (high - low) * (1 - abs(12 - i) / 12),
                    precipitation_probability=chance,
                    native_wind_speed=wind,
                )
            )
        return out


async_setup_entry = setup("weather", TestWeather)
