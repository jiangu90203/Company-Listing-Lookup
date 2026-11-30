"""Publish the last six national establishment lists and checked gap records."""
import argparse
import csv
import datetime as dt
import io
import json
import re
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
CATALOG = 'https://data.gov.tw/api/v2/rest/dataset/6668'
SOURCE = 'https://data.gov.tw/dataset/6668'
MONTH = re.compile(r'(\d{4})年(\d{2})月')
ID = re.compile(r'[0-9]{8}')
COLUMNS = {'統一編號', '商業名稱', '商業所在地', '組織型態', '資本額', '設立日期'}


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'CompanyQuickCheck-Pages/1.5'})
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.read(8 * 1024 * 1024 + 1)


def read_month(raw, month):
    if len(raw) > 8 * 1024 * 1024:
        raise ValueError('Monthly file exceeds size limit')
    rows = csv.DictReader(io.StringIO(raw.decode('utf-8-sig'), newline=''))
    if not COLUMNS.issubset(rows.fieldnames or []):
        raise ValueError('Unexpected commercial establishment columns')
    records = {}
    conflicting_ids = set()
    for row in rows:
        uid, name = row['統一編號'].strip(), row['商業名稱'].strip()
        founded = row['設立日期'].strip()
        if not ID.fullmatch(uid) or uid == '00000000' or not name or not re.fullmatch(r'\d{7}', founded):
            raise ValueError('Invalid commercial establishment record')
        date = dt.date(int(founded[:3]) + 1911, int(founded[3:5]), int(founded[5:]))
        if date.strftime('%Y-%m') != month:
            raise ValueError('Unexpected establishment month')
        record = [
            uid, name, row['商業所在地'].strip(), row['組織型態'].strip(),
            date.isoformat(), row['資本額'].strip()
        ]
        if uid in conflicting_ids:
            continue
        previous = records.get(uid)
        if previous is not None:
            if previous[1] != name:
                conflicting_ids.add(uid)
                del records[uid]
                continue
            record = [a if a == b else '' for a, b in zip(previous, record)]
        records[uid] = record
    if len(records) < 500:
        raise ValueError('Incomplete national establishment list')
    return records


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--offline-dir', type=Path, help='Use the cached catalog and its monthly CSV files')
    args = parser.parse_args()
    directory = args.offline_dir
    catalog = json.loads((directory / 'national').read_bytes() if directory else fetch(CATALOG))
    months = {}
    for item in catalog['result']['distribution']:
        title = item.get('resourceDescription', '').strip()
        match = MONTH.fullmatch(title)
        url = item.get('resourceDownloadUrl', '')
        if match and item.get('resourceFormat', '').upper() == 'CSV' and urlparse(url).hostname == 'data.gcis.nat.gov.tw' and urlparse(url).scheme == 'https':
            months['-'.join(match.groups())] = (title, url)
    latest = sorted(months)[-6:]
    if len(latest) != 6:
        raise ValueError('Missing monthly establishment lists')
    target = ROOT / 'data' / 'business.json'
    verified = json.loads((ROOT / 'scripts' / 'business_verified.json').read_text())
    existing = json.loads(target.read_text()) if target.exists() else {}
    if existing.get('months') and latest[-1] < existing['months'][-1]:
        raise ValueError('Catalog returned older establishment files')
    if not directory and existing.get('months') == latest and existing.get('verified') == verified:
        return
    records = {}
    for month in latest:
        title, url = months[month]
        raw = (directory / title).read_bytes() if directory else fetch(url)
        records.update(read_month(raw, month))
    payload = {'schema': 1, 'source': SOURCE, 'months': latest, 'records': list(records.values()), 'verified': verified}
    stage = target.with_suffix('.tmp')
    stage.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    stage.replace(target)
    print(f'Business establishment lists through {latest[-1]}: {len(records):,} records')


if __name__ == '__main__':
    main()
