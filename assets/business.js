import { normalize, validID } from './engine.js?v=1.5.3';

export class BusinessIndex {
  constructor({ schema, months, source, records, verified }) {
    if (schema !== 1 || !months?.length || !source || !Array.isArray(records) || !Array.isArray(verified)) {
      throw new Error('商業登記索引格式異常');
    }
    this.month = months.at(-1);
    this.source = source;
    const index = new Map();
    for (const { id, name, address, founded, capital, status, checkedAt, source: reference } of verified) {
      if (!validID(id) || !normalize(name) || !/^https:\/\//.test(reference)) continue;
      index.set(id, { id, name, address, founded, capital, registrationStatus: status, checkedAt, source: reference, registrationKind: '查證補錄' });
    }
    for (const [id, name, address, organization, founded, capital] of records) {
      if (!validID(id) || !normalize(name)) continue;
      index.set(id, { id, name, address, organization, founded, capital, registrationStatus: '清冊記載設立', source, registrationKind: '商業設立清冊' });
    }
    this.records = new Map([...index].map(([id, record]) => [id, {
      ...record, sourceKey: 'registry', market: '未查得上市櫃紀錄'
    }]));
    this.names = [...this.records.values()].map(record => [normalize(record.name), record]);
  }

  static async open() {
    const response = await fetch(new URL('../data/business.json', import.meta.url), { cache: 'no-cache' });
    if (!response.ok) throw new Error('商業登記索引載入失敗');
    return new BusinessIndex(await response.json());
  }

  lookup(input) {
    const key = normalize(input);
    if (!key) return [];
    if (validID(key)) {
      const record = this.records.get(key);
      return record ? [record] : [];
    }
    const exact = [], suggestions = [];
    for (const [name, record] of this.names) {
      if (name === key) exact.push(record);
      else if (key.length >= 2 && suggestions.length < 40 && name.includes(key)) suggestions.push(record);
    }
    return [...exact, ...suggestions];
  }
}
