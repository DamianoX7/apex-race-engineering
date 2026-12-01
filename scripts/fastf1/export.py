"""Export one F1 session from FastF1 into an APEX import file (format apex-fastf1-export, version 1).

    scripts/fastf1/.venv/bin/python scripts/fastf1/export.py 2025 "São Paulo" R --out sp-race.json [--drivers 1,4]

FastF1 reads Formula 1's live-timing feed. Since 2026 the feed needs an F1TV subscription (FastF1's own sign-in);
without one nothing loads, the script writes nothing and exits with status 2: DATA NOT AVAILABLE.
Exports stay on this computer and are imported into APEX by hand; they are not committed (the data belongs to F1).
Values are copied as FastF1 gives them: no interpolation, resampling or filling. Telemetry is the raw car data of
each driver's fastest lap.
"""
import argparse
import json
import math
import sys
from datetime import datetime, timedelta, timezone

FORMAT, VERSION = 'apex-fastf1-export', 1
UPSTREAM = 'Formula 1 live timing (livetiming.formula1.com), read by FastF1'


def _missing(v):
    if v is None:
        return True
    try:
        return bool(v != v)  # NaN, NaT
    except (TypeError, ValueError):
        return False


def num(v):
    """Number, or seconds for a duration; None for missing values."""
    if _missing(v):
        return None
    if isinstance(v, timedelta) or hasattr(v, 'total_seconds'):
        return round(v.total_seconds(), 6)
    f = float(v)
    return None if math.isinf(f) else f


def iso(v):
    """UTC ISO-8601 with milliseconds; FastF1 dates are naive UTC."""
    if _missing(v):
        return None
    if hasattr(v, 'to_pydatetime'):
        v = v.to_pydatetime()
    if v.tzinfo is not None:
        v = v.astimezone(timezone.utc).replace(tzinfo=None)
    return v.strftime('%Y-%m-%dT%H:%M:%S.') + f'{v.microsecond // 1000:03d}Z'


def text(v):
    return None if _missing(v) else str(v)


def flag(v):
    return None if _missing(v) else bool(v)


def build_export(session, provider_version, retrieved_at, drivers=None, synthetic=False):
    """Pure conversion of a loaded FastF1 session; every part that fails to load is recorded, never filled in."""
    coverage, notes = {}, []

    def part(name, get):
        try:
            value = get()
        except Exception as e:  # FastF1 raises DataNotLoadedError for parts it could not load
            coverage[name] = False
            notes.append(f'{name}: not loaded ({type(e).__name__}: {e})')
            return None
        coverage[name] = value is not None and len(value) > 0
        if not coverage[name]:
            notes.append(f'{name}: empty')
        return value if coverage[name] else None

    def session_date(t):  # session-relative time -> UTC date
        return iso(session.t0_date + t) if not _missing(t) and not _missing(getattr(session, 't0_date', None)) else None

    laps_df = part('laps', lambda: session.laps)
    wanted = None if not drivers else {str(d) for d in drivers}
    laps, fastest = [], {}
    if laps_df is not None:
        for r in laps_df.to_dict('records'):
            number = text(r.get('DriverNumber'))
            if wanted and number not in wanted and text(r.get('Driver')) not in wanted:
                continue
            lap = {
                'driver': text(r.get('Driver')), 'number': int(number) if number and number.isdigit() else None,
                'lap': int(r['LapNumber']) if not _missing(r.get('LapNumber')) else None,
                'start': iso(r.get('LapStartDate')), 'lapTime': num(r.get('LapTime')),
                's1': num(r.get('Sector1Time')), 's2': num(r.get('Sector2Time')), 's3': num(r.get('Sector3Time')),
                'i1': num(r.get('SpeedI1')), 'i2': num(r.get('SpeedI2')), 'fl': num(r.get('SpeedFL')), 'st': num(r.get('SpeedST')),
                'compound': text(r.get('Compound')), 'tyreLife': num(r.get('TyreLife')), 'stint': num(r.get('Stint')),
                'pitIn': not _missing(r.get('PitInTime')), 'pitOut': not _missing(r.get('PitOutTime')),
                'trackStatus': text(r.get('TrackStatus')), 'deleted': flag(r.get('Deleted')), 'accurate': flag(r.get('IsAccurate')),
            }
            laps.append(lap)
            if lap['number'] is not None and lap['lapTime'] is not None and lap['start'] is not None:
                best = fastest.get(lap['number'])
                if best is None or lap['lapTime'] < best[0]['lapTime']:
                    fastest[lap['number']] = (lap, r.get('LapStartDate'))

    car = part('telemetry', lambda: session.car_data)
    telemetry = []
    if car is not None:
        for number, (lap, start) in sorted(fastest.items()):
            df = car.get(str(number))
            if df is None or len(df) == 0:
                notes.append(f'telemetry: no car data for car {number}')
                continue
            end = start + timedelta(seconds=lap['lapTime'])
            rows = df[(df['Date'] >= start) & (df['Date'] <= end)].to_dict('records')
            telemetry.append({'number': number, 'lap': lap['lap'], 'samples': [
                {'date': iso(s.get('Date')), 'speed': num(s.get('Speed')), 'rpm': num(s.get('RPM')), 'gear': num(s.get('nGear')),
                 'throttle': num(s.get('Throttle')), 'brake': flag(s.get('Brake')), 'drs': num(s.get('DRS'))} for s in rows]})

    weather_df = part('weather', lambda: session.weather_data)
    weather = [] if weather_df is None else [
        {'date': session_date(r.get('Time')), 'air': num(r.get('AirTemp')), 'track': num(r.get('TrackTemp')), 'humidity': num(r.get('Humidity')),
         'pressure': num(r.get('Pressure')), 'rainfall': flag(r.get('Rainfall')), 'windSpeed': num(r.get('WindSpeed')), 'windDirection': num(r.get('WindDirection'))}
        for r in weather_df.to_dict('records')]

    results_df = part('results', lambda: session.results)
    results = [] if results_df is None else [
        {'number': int(r['DriverNumber']) if text(r.get('DriverNumber')) and str(r['DriverNumber']).isdigit() else None,
         'abbreviation': text(r.get('Abbreviation')), 'team': text(r.get('TeamName')), 'position': num(r.get('Position')),
         'classified': text(r.get('ClassifiedPosition')), 'status': text(r.get('Status')), 'points': num(r.get('Points'))}
        for r in results_df.to_dict('records')]

    status_df = part('trackStatus', lambda: session.track_status)
    track_status = [] if status_df is None else [
        {'date': session_date(r.get('Time')), 'status': text(r.get('Status')), 'message': text(r.get('Message'))} for r in status_df.to_dict('records')]

    rc_df = part('raceControl', lambda: session.race_control_messages)
    race_control = [] if rc_df is None else [
        {'date': iso(r.get('Time')), 'category': text(r.get('Category')), 'message': text(r.get('Message')), 'flag': text(r.get('Flag')),
         'lap': int(r['Lap']) if not _missing(r.get('Lap')) else None} for r in rc_df.to_dict('records')]

    event = session.event
    return {
        'format': FORMAT, 'formatVersion': VERSION, 'synthetic': synthetic,
        'provider': {'name': 'FastF1', 'version': provider_version, 'upstream': UPSTREAM, 'official': False},
        'retrievedAt': retrieved_at,
        'session': {'year': int(event['EventDate'].year), 'event': text(event['EventName']), 'round': int(event['RoundNumber']),
                    'name': text(session.name), 'date': iso(session.date), 'location': text(event['Location']), 'country': text(event['Country'])},
        'coverage': coverage, 'notes': notes, 'laps': laps, 'telemetry': telemetry, 'weather': weather, 'results': results,
        'trackStatus': track_status, 'raceControl': race_control,
    }


def main(argv=None):
    p = argparse.ArgumentParser(description='Export one F1 session from FastF1 for APEX.')
    p.add_argument('year', type=int)
    p.add_argument('event', help='event name or round number, as FastF1 accepts it')
    p.add_argument('session', help='FP1, FP2, FP3, SQ, S, Q or R')
    p.add_argument('--out', required=True)
    p.add_argument('--drivers', help='comma-separated car numbers or abbreviations (default: all)')
    a = p.parse_args(argv)
    import logging
    import fastf1  # imported here so build_export can be tested without network or FastF1 configuration
    from pathlib import Path
    cache = Path(__file__).with_name('.cache')
    cache.mkdir(exist_ok=True)
    fastf1.Cache.enable_cache(str(cache))  # FastF1's own cache and request limits
    logging.getLogger('fastf1').setLevel(logging.WARNING)
    event = int(a.event) if a.event.isdigit() else a.event
    session = fastf1.get_session(a.year, event, a.session)
    session.load(laps=True, telemetry=True, weather=True, messages=True)
    out = build_export(session, fastf1.__version__, datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z',
                       a.drivers.split(',') if a.drivers else None)
    if not out['coverage'].get('laps'):
        print('DATA NOT AVAILABLE: FastF1 loaded no lap data for this session. Since 2026, Formula 1 live timing needs an '
              'F1TV subscription; see docs/FASTF1-INTEGRATION.md. Nothing was written.', file=sys.stderr)
        for n in out['notes']:
            print('  ' + n, file=sys.stderr)
        return 2
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f"{a.out}: {len(out['laps'])} laps, {len(out['telemetry'])} telemetry laps; coverage {out['coverage']}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
