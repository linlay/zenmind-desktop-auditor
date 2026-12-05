const timezone = 'Asia/Shanghai';
const dateAt = value => new Intl.DateTimeFormat('sv-SE', { timeZone: timezone }).format(new Date(value));
const currentKeys = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'wind_speed_10m', 'weather_code', 'is_day'];
const dailyKeys = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'];
export function createWeatherService({ fetcher = fetch, now = Date.now, cacheMs = 300_000, latitude = 31.2304, longitude = 121.4737 } = {}) {
  const params = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), timezone, forecast_days: '3', current: [...currentKeys].join(','), daily: dailyKeys.join(',') });
  const forecastUrl = `https://api.open-meteo.com/v1/forecast?${params}`;
  let cached = null;
  let expiresAt = 0;
  let pending = null;
  async function load() {
    const upstream = await fetcher(forecastUrl, { signal: AbortSignal.timeout(9000) });
    if (!upstream.ok) throw new Error('Forecast unavailable');
    const data = await upstream.json();
    const timestamp = now();
    const today = dateAt(timestamp);
    const expectedDates = [0, 1, 2].map(offset => dateAt(Date.parse(`${today}T00:00:00+08:00`) + offset * 86_400_000));
    if (!data.current || currentKeys.some(key => !Number.isFinite(data.current[key]))
      || typeof data.current.time !== 'string' || !data.current.time.startsWith(today + 'T')
      || !Array.isArray(data.daily?.time) || data.daily.time.length !== 3
      || expectedDates.some((day, index) => data.daily.time[index] !== day)
      || dailyKeys.some(key => !Array.isArray(data.daily[key]) || data.daily[key].length !== 3 || data.daily[key].some(v => !Number.isFinite(v)))) {
      throw new Error('Invalid forecast');
    }
    cached = { current: data.current, daily: data.daily, fetchedAt: new Date(timestamp).toISOString(), source: 'Open-Meteo' };
    expiresAt = timestamp + cacheMs;
    return cached;
  }
  return {
    async getForecast() {
      if (cached && now() < expiresAt && cached.daily.time[0] === dateAt(now())) return cached;
      if (!pending) pending = load().finally(() => { pending = null; });
      return pending;
    }
  };
}
