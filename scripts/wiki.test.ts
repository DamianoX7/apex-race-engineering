import test from 'node:test';
import assert from 'node:assert/strict';
import { column, flagCountry, grid, int, number, wikitables } from './wiki.ts';

test('rowspans and colspans expand into a rectangular grid', () => {
  const g = grid(`
    <tr><th>Pos</th><th>No.</th><th>Drivers</th><th>Laps</th></tr>
    <tr><td rowspan="2">1</td><td rowspan="2">8</td><td><span class="flagicon"><img src="//x/Flag_of_Switzerland.svg/20px.png"></span> Sébastien&nbsp;Buemi<br><span class="flagicon"><img src="//x/Flag_of_New_Zealand.svg/2.png"></span> Brendon Hartley<sup class="reference">[1]</sup></td><td>205</td></tr>
    <tr><td colspan="2">Toyota H8909 3.5 L Turbo V6</td></tr>`);
  assert.equal(g.length, 3);
  assert.deepEqual(g[1].map(c => c.text), ['1', '8', 'Sébastien Buemi / Brendon Hartley', '205']);
  assert.deepEqual(g[1][2].parts, [{ text: 'Sébastien Buemi', flag: 'Switzerland' }, { text: 'Brendon Hartley', flag: 'New Zealand' }]);
  assert.deepEqual(g[2].map(c => c.text), ['1', '8', 'Toyota H8909 3.5 L Turbo V6', 'Toyota H8909 3.5 L Turbo V6']);
  assert.equal(column(g, 'laps'), 3);
});

test('flags, numbers and table discovery', () => {
  assert.equal(flagCountry('<img src="//u/Flag_of_the_United_States.svg/23px">'), 'United States');
  assert.equal(flagCountry('<img src="//u/Flag_of_Switzerland_%28Pantone%29.svg/16px">'), 'Switzerland');
  assert.equal(int('12'), 12);
  assert.equal(int('Ret'), null);
  assert.equal(number('1,234.5 pts'), 1234.5);
  const tables = wikitables('<h2 id="Race_results">Race</h2><table class="wikitable sortable"><tr><td>a</td></tr></table>');
  assert.equal(tables[0].heading, 'Race results');
});
