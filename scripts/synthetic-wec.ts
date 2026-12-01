// SYNTHETIC 24-hour WEC timing file for performance tests: 62 cars × 380 laps in the Al Kamel "Analysis" layout of
// e2e/fixtures/synthetic-timing.csv. Not real data.
export function synthetic24h(cars = 62, laps = 380): string {
  const HEADER = 'NUMBER;DRIVER_NUMBER;LAP_NUMBER;LAP_TIME;LAP_IMPROVEMENT;CROSSING_FINISH_LINE_IN_PIT;S1;S1_IMPROVEMENT;S2;S2_IMPROVEMENT;S3;S3_IMPROVEMENT;KPH;ELAPSED;HOUR;TOP_SPEED;DRIVER_NAME;PIT_TIME;CLASS;TEAM;MANUFACTURER;FLAG_AT_FL';
  const t = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, '0')}`;
  const lines = [HEADER];
  for (let car = 1; car <= cars; car++) {
    let elapsed = 0;
    for (let lap = 1; lap <= laps; lap++) {
      const pit = lap % 12 === 0, s = [70 + (car % 7) * 0.3 + (lap % 5) * 0.1, 80.2, 75.1 + (pit ? 40 : 0)];
      const lt = s[0] + s[1] + s[2];
      elapsed += lt;
      const drv = 1 + (Math.floor(lap / 36) % 3);
      lines.push([car, drv, lap, t(lt), 0, pit ? 'B' : '', s[0].toFixed(3), 0, s[1].toFixed(3), 0, s[2].toFixed(3), 0, '220.0', t(elapsed), '', 330, `D. DRIVER${car}-${drv}`, pit ? '45.0' : '', car <= 20 ? 'HYPERCAR' : 'LMGT3', `TEAM ${car}`, 'Maker', lap % 50 === 0 ? 'FCY' : 'GF'].join(';'));
    }
  }
  return lines.join('\n');
}
