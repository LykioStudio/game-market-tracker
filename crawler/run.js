// Điều phối một lượt chạy: gọi từng nguồn, lưu snapshot, cập nhật apps.json,
// ghi status.json rồi tính lại dữ liệu cho dashboard.
// Dùng: node run.js [--only gplay,ios] [--countries us,vn] [--no-details]
import path from 'node:path';
import {
  ROOT, DATA, today, addDays, readJson, writeJson, writeJsonLines,
  readSnapshot, writeSnapshot,
} from './lib.js';
import * as gplay from './sources/gplay.js';
import * as ios from './sources/ios.js';
import * as taptap from './sources/taptap.js';
import * as huawei from './sources/huawei.js';
import { analyze } from './analyze.js';
import { notify, notifyWeekly } from './notify.js';
import { writeReport, reportExists } from './report.js';

const SOURCES = [gplay, ios, taptap, huawei];
const APPS_FILE = path.join(DATA, 'apps.json');
const STATUS_FILE = path.join(DATA, 'status.json');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1] ?? '';
}

const only = arg('--only')?.split(',');
const countriesOverride = arg('--countries')?.split(',');
const noDetails = process.argv.includes('--no-details');

const config = readJson(path.join(ROOT, 'crawler', 'config.json'));
const apps = readJson(APPS_FILE, {});
const status = readJson(STATUS_FILE, { sources: {} });
const date = today();
let okCount = 0;
let ranCount = 0;

for (const source of SOURCES) {
  const cfg = { delayMs: config.delayMs, ...config.sources[source.id] };
  if (!cfg.enabled || (only && !only.includes(source.id))) continue;
  if (countriesOverride) cfg.countries = cfg.countries.filter((c) => countriesOverride.includes(c));
  ranCount++;

  const log = (msg) => console.log(`[${source.id}] ${msg}`);
  const prev = status.sources[source.id] ?? {};
  const entry = {
    ...prev,
    last_run: new Date().toISOString(),
    rows: 0,
    errors: [],
  };

  try {
    const result = await source.fetchCharts(cfg, log);
    entry.rows = result.rows.length;
    entry.errors = result.errors;

    if (result.rows.length) {
      // Gộp với file của hôm nay: bảng nào lấy được thì thay, bảng nào lỗi thì giữ bản cũ.
      const fresh = new Set(result.rows.map((r) => `${r.country}|${r.chart}`));
      const kept = (readSnapshot(date, source.id) ?? []).filter(
        (r) => !fresh.has(`${r.country}|${r.chart}`)
      );
      writeSnapshot(date, source.id, [...kept, ...result.rows]);

      for (const [appId, info] of Object.entries(result.apps)) {
        const key = `${source.id}:${appId}`;
        // Thông tin mới từ bảng xếp hạng ghi đè bản cũ (tên, icon, số đặt trước),
        // nhưng giữ ngày thấy lần đầu, nước thấy lần đầu và các trường chi tiết đã lấy.
        const old = apps[key] ?? {};
        const clean = Object.fromEntries(Object.entries(info).filter(([, v]) => v !== null && v !== ''));
        apps[key] = { first_seen: date, ...old, ...clean, country: old.country ?? info.country };
      }

      if (source.fetchDetails && !noDetails) {
        const stale = addDays(date, -7);
        const pending = [...new Set(result.rows.map((r) => r.app_id))]
          .map((appId) => ({ app_id: appId, ...apps[`${source.id}:${appId}`] }))
          .filter((a) => !a.details_at || a.details_at < stale)
          .sort((a, b) => (a.details_at ?? '').localeCompare(b.details_at ?? ''));
        if (pending.length) {
          log(`lấy chi tiết: còn ${pending.length} app chờ`);
          try {
            const details = await source.fetchDetails(pending, cfg, log);
            for (const [appId, info] of Object.entries(details)) {
              const key = `${source.id}:${appId}`;
              const clean = Object.fromEntries(
                Object.entries(info ?? {}).filter(([, v]) => v !== null)
              );
              apps[key] = { ...apps[key], ...clean, details_at: date };
            }
          } catch (e) {
            log(`lấy chi tiết: LỖI ${e.message}`);
          }
        }
      }
    }

    entry.status = !result.rows.length ? 'error' : result.errors.length ? 'partial' : 'ok';
  } catch (e) {
    entry.status = 'error';
    entry.errors = [e.message];
    log(`LỖI ${e.stack ?? e.message}`);
  }

  if (entry.status === 'error') {
    entry.fail_streak = (prev.fail_streak ?? 0) + 1;
  } else {
    entry.fail_streak = 0;
    entry.last_success = entry.last_run;
    okCount++;
  }
  status.sources[source.id] = entry;
  log(`xong: ${entry.status}, ${entry.rows} dòng, ${entry.errors.length} lỗi`);
}

status.updated = new Date().toISOString();
writeJsonLines(APPS_FILE, apps);
writeJson(STATUS_FILE, status);

let summary = null;
try {
  summary = analyze();
} catch (e) {
  console.error(`[analyze] LỖI ${e.stack ?? e.message}`);
  process.exitCode = 1;
}

// Lượt chạy thử (giới hạn nguồn hay quốc gia) thì không gửi tin.
if (!only && !countriesOverride) {
  try {
    const changed = await notify({ summary, status, date, dashboardUrl: config.dashboardUrl });
    if (changed) writeJson(STATUS_FILE, status);
  } catch (e) {
    console.error(`[notify] LỖI ${e.message}`);
  }

  // Báo cáo tuần: lượt chạy đầu tiên của ngày thứ Hai (giờ UTC, tức sáng thứ Hai giờ Việt Nam).
  if (summary && new Date().getUTCDay() === 1 && !reportExists(date)) {
    try {
      const report = writeReport();
      await notifyWeekly(report, config.dashboardUrl);
    } catch (e) {
      console.error(`[report] LỖI ${e.message}`);
    }
  }
}

// Chỉ báo thất bại khi mọi nguồn đều hỏng; dữ liệu đã ghi vẫn được giữ.
if (ranCount && !okCount) process.exitCode = 1;
