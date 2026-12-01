"""build_export on a fake, synthetic FastF1 session (no network, no F1 data).

    npm run test:fastf1          (APEX_WRITE_FIXTURE=1 rewrites e2e/fixtures/synthetic-fastf1-export.json)
"""
import json
import os
import unittest
from pathlib import Path

import pandas as pd

from export import build_export

T0 = pd.Timestamp('2026-11-08 16:00:00')
td, ts = pd.Timedelta, pd.Timestamp
NaT = pd.NaT
FIXTURE = Path(__file__).resolve().parents[2] / 'e2e' / 'fixtures' / 'synthetic-fastf1-export.json'


def lap(driver, number, n, start, t, s1, s2, s3, compound, life, pit_in=False, pit_out=False, status='1', accurate=True):
    sec = lambda v: NaT if v is None else td(seconds=v)
    return {'Driver': driver, 'DriverNumber': str(number), 'LapNumber': float(n), 'LapStartDate': ts(start), 'LapTime': sec(t),
            'Sector1Time': sec(s1), 'Sector2Time': sec(s2), 'Sector3Time': sec(s3), 'SpeedI1': 300.0 + n, 'SpeedI2': 280.0, 'SpeedFL': 290.0,
            'SpeedST': 320.0 - n, 'Compound': compound, 'TyreLife': float(life), 'Stint': 1.0, 'PitInTime': td(minutes=63) if pit_in else NaT,
            'PitOutTime': td(minutes=59) if pit_out else NaT, 'TrackStatus': status, 'Deleted': False, 'IsAccurate': accurate}


def car(start, seconds, speed0):
    dates = [ts(start) + td(seconds=i) for i in range(-2, seconds + 3)]  # two samples either side fall outside the lap
    return pd.DataFrame({'Date': dates, 'Speed': [speed0 + i for i in range(len(dates))], 'RPM': [11000.0] * len(dates), 'nGear': [7] * len(dates),
                         'Throttle': [100.0] * len(dates), 'Brake': [i % 10 == 0 for i in range(len(dates))], 'DRS': [8] * len(dates)})


class FakeSession:
    name = 'Race'
    date = ts('2026-11-08 17:00:00')
    t0_date = T0
    event = {'EventName': 'Synthetic Grand Prix', 'RoundNumber': 99, 'EventDate': ts('2026-11-08'), 'Location': 'Testville', 'Country': 'Nowhere'}

    def __init__(self):
        self.laps = pd.DataFrame([
            lap('VER', 1, 1, '2026-11-08 17:00:00.000', 90.0, 30.0, 30.0, 30.0, 'SOFT', 1, pit_out=True, accurate=False),
            lap('VER', 1, 2, '2026-11-08 17:01:30.000', 89.5, 29.8, 29.9, 29.8, 'SOFT', 2),
            lap('VER', 1, 3, '2026-11-08 17:02:59.500', None, 30.1, None, None, 'SOFT', 3, pit_in=True, status='4', accurate=False),
            lap('NOR', 4, 1, '2026-11-08 17:00:00.500', 90.4, 30.1, 30.2, 30.1, 'MEDIUM', 4, pit_out=True, accurate=False),
            lap('NOR', 4, 2, '2026-11-08 17:01:30.900', 89.7, 29.9, 29.9, 29.9, 'MEDIUM', 5),
            lap('NOR', 4, 3, '2026-11-08 17:03:00.600', 90.1, 30.0, 30.0, 30.1, 'MEDIUM', 6, status='4'),
        ])
        self.car_data = {'1': car('2026-11-08 17:01:30.000', 89, 200.0), '4': car('2026-11-08 17:01:30.900', 89, 210.0)}
        self.weather_data = pd.DataFrame({'Time': [td(hours=1), td(hours=1, minutes=1), td(hours=1, minutes=2)], 'AirTemp': [25.0, 25.1, 25.2],
                                          'TrackTemp': [40.0, 40.5, 41.0], 'Humidity': [50.0] * 3, 'Pressure': [1010.0] * 3, 'Rainfall': [False] * 3,
                                          'WindSpeed': [1.5] * 3, 'WindDirection': [180.0] * 3})
        self.results = pd.DataFrame({'DriverNumber': ['1', '4'], 'Abbreviation': ['VER', 'NOR'], 'TeamName': ['Team A', 'Team B'], 'Position': [1.0, 2.0],
                                     'ClassifiedPosition': ['1', '2'], 'Status': ['Finished', 'Finished'], 'Points': [25.0, 18.0]})
        self.track_status = pd.DataFrame({'Time': [td(hours=1), td(hours=1, minutes=2), td(hours=1, minutes=4)], 'Status': ['1', '4', '1'],
                                          'Message': ['AllClear', 'SCDeployed', 'AllClear']})
        self.race_control_messages = pd.DataFrame({'Time': [ts('2026-11-08 17:02:00'), ts('2026-11-08 17:04:00')], 'Category': ['SafetyCar', 'Flag'],
                                                   'Message': ['SAFETY CAR DEPLOYED', 'GREEN LIGHT - PIT EXIT OPEN'], 'Flag': [None, 'GREEN'], 'Lap': [2.0, 3.0]})


class NoWeather(FakeSession):
    @property
    def weather_data(self):
        raise RuntimeError('The data you are trying to access has not been loaded yet.')

    @weather_data.setter
    def weather_data(self, _):
        pass


def export(session=None):
    return build_export(session or FakeSession(), '3.9.2', '2026-11-20T00:00:00.000Z', synthetic=True)


class ExportTest(unittest.TestCase):
    def test_values_copied_without_filling(self):
        out = export()
        self.assertEqual(out['coverage'], dict.fromkeys(['laps', 'telemetry', 'weather', 'results', 'trackStatus', 'raceControl'], True))
        self.assertEqual(out['session'], {'year': 2026, 'event': 'Synthetic Grand Prix', 'round': 99, 'name': 'Race', 'date': '2026-11-08T17:00:00.000Z',
                                          'location': 'Testville', 'country': 'Nowhere'})
        self.assertFalse(out['provider']['official'])
        v3 = out['laps'][2]
        self.assertEqual((v3['lapTime'], v3['s2'], v3['pitIn'], v3['trackStatus']), (None, None, True, '4'), 'missing stays missing')
        self.assertEqual(out['laps'][0]['start'], '2026-11-08T17:00:00.000Z')
        self.assertEqual(out['weather'][1]['date'], '2026-11-08T17:01:00.000Z', 'session time converted with t0_date')
        self.assertEqual(out['trackStatus'][1], {'date': '2026-11-08T17:02:00.000Z', 'status': '4', 'message': 'SCDeployed'})

    def test_telemetry_is_the_raw_car_data_of_each_fastest_lap(self):
        tel = export()['telemetry']
        self.assertEqual([(t['number'], t['lap']) for t in tel], [(1, 2), (4, 2)])
        s = tel[0]['samples']
        self.assertEqual((s[0]['date'], s[-1]['date'], len(s)), ('2026-11-08T17:01:30.000Z', '2026-11-08T17:02:59.000Z', 90))
        self.assertEqual((s[0]['speed'], s[0]['brake']), (202.0, False), 'samples outside the lap are not included')

    def test_a_part_that_did_not_load_is_recorded(self):
        out = export(NoWeather())
        self.assertFalse(out['coverage']['weather'])
        self.assertEqual(out['weather'], [])
        self.assertIn('weather: not loaded', out['notes'][0])

    def test_driver_filter(self):
        out = build_export(FakeSession(), '3.9.2', 'x', drivers=['NOR'])
        self.assertEqual({l['number'] for l in out['laps']}, {4})

    def test_committed_fixture_matches_the_exporter(self):
        out = export()
        if os.environ.get('APEX_WRITE_FIXTURE'):
            FIXTURE.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        self.assertEqual(json.loads(FIXTURE.read_text(encoding='utf-8')), out)


if __name__ == '__main__':
    unittest.main()
