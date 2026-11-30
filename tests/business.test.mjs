import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { BusinessIndex } from '../assets/business.js';
import { Engine, resolveRow } from '../assets/engine.js';

const snapshot = JSON.parse(await fs.readFile(new URL('../data/business.json', import.meta.url)));
const index = new BusinessIndex(snapshot);
// Check the gap record even after a later official month supersedes it.
const gapIndex = new BusinessIndex({ ...snapshot, records: [] });
const name = '眠大福寢具工作室', id = '61577557';
const makeEngine = (register = gapIndex) => {
  const engine = new Engine([], { registrations: [], edges: [] });
  engine.businessLookup = async query => register.lookup(query);
  engine.taxLookup = async () => [];
  engine.remoteRegistry = async () => assert.fail('本機命中時不應向外部查詢');
  return engine;
};

test('缺少稅籍時仍可按名稱、統編及部分名稱取得查證補錄', async () => {
  for (const query of [name, id, '６１５７７５５７', '眠大福']) {
    const [record] = await makeEngine().registry(query, undefined, { preferSuggestions: true });
    assert.equal(record.id, id);
    assert.equal(record.name, name);
    assert.match(record.address, /750巷68弄1號1樓/);
    assert.equal(record.registrationStatus, '核准設立');
    assert.equal(record.market, '未查得上市櫃紀錄');
    assert.match(record.source, /findcompany\.com\.tw/);
  }
});

test('批次與單筆共用登記索引，來源及設立資料可輸出', async () => {
  const engine = makeEngine();
  engine.taxLookup = async () => { throw new Error('模擬稅籍失敗'); };
  for (const input of [{ name }, { id }, { name, id }]) {
    const row = await resolveRow(engine, input, { online: true });
    assert.equal(row.company?.id, id);
    assert.match(row.source, /findcompany\.com\.tw/);
    assert.match(row.note, /核准設立/);
  }
});

test('官方月報的歷史資料不當成現行稅籍，同統編優先用稅籍匹配', async () => {
  const engine = makeEngine(index);
  const [record] = index.lookup(snapshot.records[0][0]);
  assert.equal(record.registrationStatus, '清冊記載設立');
  assert.equal(record.registrationKind, '商業設立清冊');
  assert.equal((await engine.registry(record.id))[0].name, record.name);
  engine.taxLookup = async () => [{ id: record.id, name: record.name, source: 'tax' }];
  assert.equal((await engine.registry(record.id))[0].source, 'tax');
});

test('補查回傳空白包裝時視為無資料，不當成連線錯誤', async () => {
  const engine = new Engine([], { registrations: [], edges: [] });
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { 財政部: {} } }));
  try {
    assert.deepEqual(await engine.registry('61577557'), []);
  } finally {
    globalThis.fetch = fetch;
  }
});
