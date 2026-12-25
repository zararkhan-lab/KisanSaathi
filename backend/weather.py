import os
from datetime import datetime, timezone
import httpx
from fastapi import HTTPException

def weather(lat, lon, place):
    try:
        with httpx.Client(timeout=10) as client:
            if place:
                response = client.get(os.getenv('WEATHER_GEOCODING_URL', 'https://geocoding-api.open-meteo.com/v1/search'), params={'name': place, 'count': 10, 'language': 'en', 'countryCode': 'IN'})
                response.raise_for_status()
                results = [r for r in response.json().get('results', []) if r.get('country_code') == 'IN']
                if not results:
                    raise HTTPException(404, 'Location not found. Try a nearby town or device location.')
                match = next((r for r in results if r.get('admin1') == 'Rajasthan'), results[0])
                lat, lon = match['latitude'], match['longitude']
                place = f"{match['name']}, {match.get('admin1', 'India')}"
            if lat is None or lon is None:
                raise HTTPException(422, 'Provide a place or coordinates.')
            response = client.get(os.getenv('WEATHER_API_URL', 'https://api.open-meteo.com/v1/forecast'), params={
                'latitude': lat, 'longitude': lon, 'current': 'temperature_2m,relative_humidity_2m,precipitation,weather_code',
                'daily': 'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
                'forecast_days': 5, 'timezone': 'auto'})
            response.raise_for_status()
            data = response.json()
            current, daily = data['current'], data['daily']
            suggestions = ['Assess field conditions and soil moisture before irrigation.']
            if (daily['precipitation_probability_max'][0] or 0) >= 60:
                suggestions.append('Rain is likely. Reassess irrigation and field drainage.')
            if (current['relative_humidity_2m'] or 0) >= 80:
                suggestions.append('High humidity may favour some fungal problems. Inspect crops for symptoms.')
            if (current['temperature_2m'] or 0) >= 35:
                suggestions.append('High temperature: inspect crops for heat stress and soil moisture.')
            return {'place': place or 'Device location', 'current': current, 'daily': daily, 'suggestions': suggestions, 'updated_at': datetime.now(timezone.utc).isoformat(), 'source': 'https://open-meteo.com/en/docs'}
    except (httpx.HTTPError, KeyError, ValueError, IndexError):
        raise HTTPException(502, 'Weather data is currently unavailable. Try again when connected.')
