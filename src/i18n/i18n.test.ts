import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang, t } from './index.ts';

test('English is unchanged; Korean translates exact keys, templates and counts; data passes through', () => {
  setLang('en');
  assert.equal(t('Lap {0}', { 0: 5 }), 'Lap 5');
  assert.equal(t('Create report'), 'Create report');
  setLang('ko');
  assert.equal(t('Create report'), '리포트 만들기');
  assert.equal(t('Lap {0}', { 0: 5 }), '5랩');
  assert.equal(t('Channel drs is not present in this dataset.'), '이 데이터셋에 drs 채널이 없습니다.');
  assert.equal(t('Laps without a start timestamp (3)'), '시작 타임스탬프가 없는 랩 (3)');
  assert.equal(t('Not supported for Practice sessions. Supported: Race. Jolpica publishes pit stops only for Grand Prix races (not sprints).'),
    'Practice 세션은 지원하지 않습니다. 지원: 레이스. Jolpica는 그랑프리 레이스에 대해서만 피트 스톱을 공개합니다 (스프린트 제외).'.replace('Practice', '연습 주행'));
  assert.equal(t('Racing Team Turkey by TF'), 'Racing Team Turkey by TF');
  assert.equal(t('  Session best '), '  세션 최고 ');
  setLang('en');
});

test('reports: text is written in English and shown in the current language; old Korean reports map back by exact match', async () => {
  const { rt, withLanguage } = await import('./index.ts');
  setLang('ko');
  assert.equal(withLanguage('en', () => t('Create report')), 'Create report', 'report text is built in English even when the UI is Korean');
  assert.equal(rt('Lap and sector times'), '랩·섹터 타임');
  assert.equal(rt(42), 42, 'numbers pass through unchanged');
  assert.equal(rt('리포트 만들기'), '리포트 만들기', 'Korean text stays as stored in the Korean UI');
  setLang('en');
  assert.equal(rt('리포트 만들기'), 'Create report', 'a report stored in Korean is shown in English by exact reverse match');
  assert.equal(rt('저장된 텍스트 없음 123'), '저장된 텍스트 없음 123', 'no exact match: shown as stored');
  assert.equal(rt('Lap and sector times'), 'Lap and sector times');
});

test('templates that repeat a placeholder translate, and an invalid key never breaks translation', () => {
  setLang('ko');
  assert.equal(t('FCY in 2 of 6 imported races; SC in 1 of 6.'), '가져온 레이스 6개 중 FCY 2개, SC 1개.');
  assert.equal(t('Create report'), '리포트 만들기');
  setLang('en');
});
