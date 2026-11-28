// Tính sẵn JSON cho dashboard từ data/snapshots và data/apps.json.
// docs/data được tạo lại toàn bộ sau mỗi lần chạy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, DATA, DOCS_DATA, addDays, readJson, writeJson, readSnapshot, snapshotDates,
} from './lib.js';

// rows -> { "country|chart": Map(app_id -> rank) }
function index(rows) {
  const out = {};
  for (const r of rows ?? []) (out[`${r.country}|${r.chart}`] ??= new Map()).set(r.app_id, r.rank);
  return out;
}

// Số dương = lên hạng. "new" = hôm đó chưa có trong bảng. null = không có dữ liệu để so.
function delta(prevIndex, key, appId, rank) {
  const prev = prevIndex[key];
  if (!prev) return null;
  return prev.has(appId) ? prev.get(appId) - rank : 'new';
}

export function analyze() {
  const config = readJson(path.join(ROOT, 'crawler', 'config.json'));
  const apps = readJson(path.join(DATA, 'apps.json'), {});
  const status = readJson(path.join(DATA, 'status.json'), { sources: {} });
  const stores = [];

  fs.rmSync(DOCS_DATA, { recursive: true, force: true });

  for (const [store, cfg] of Object.entries(config.sources)) {
    const dates = snapshotDates(store);
    if (!dates.length) continue;
    const date = dates.at(-1);
    const rows = readSnapshot(date, store);
    const d1 = index(readSnapshot(addDays(date, -1), store));
    const d7 = index(readSnapshot(addDays(date, -7), store));

    const ranks = {};
    const usedApps = {};
    rows.sort((a, b) => a.rank - b.rank);
    for (const r of rows) {
      const key = `${r.country}|${r.chart}`;
      ((ranks[r.country] ??= {})[r.chart] ??= []).push([
        r.app_id,
        delta(d1, key, r.app_id, r.rank),
        delta(d7, key, r.app_id, r.rank),
      ]);
      if (!usedApps[r.app_id]) {
        const a = apps[`${store}:${r.app_id}`] ?? {};
        usedApps[r.app_id] = {
          n: a.name ?? r.app_id,
          d: a.developer ?? '',
          g: a.genre ?? '',
          i: a.icon ?? '',
          u: a.url ?? '',
          f: a.first_seen ?? '',
        };
      }
    }

    // Giữ thứ tự quốc gia và bảng như trong config.
    const countries = cfg.countries.filter((c) => ranks[c]);
    const charts = cfg.charts.filter((c) => countries.some((cc) => ranks[cc][c]));
    writeJson(path.join(DOCS_DATA, `${store}.json`), { store, date, countries, charts, ranks, apps: usedApps }, false);
    stores.push({ id: store, name: cfg.name ?? store, date, days: dates.length, rows: rows.length });
    console.log(`[analyze] ${store}: ngày ${date}, ${rows.length} dòng, ${Object.keys(usedApps).length} game`);
  }

  writeJson(path.join(DOCS_DATA, 'index.json'), {
    updated: status.updated ?? new Date().toISOString(),
    stores,
    status: status.sources,
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) analyze();
