// Điều phối một lượt chạy: gọi từng nguồn, lưu snapshot, cập nhật apps.json,
// ghi status.json rồi tính lại dữ liệu cho dashboard.
// Dùng: node run.js [--only gplay,ios,publishers,releases] [--countries us,vn] [--no-details]
import path from 'node:path';
import {
  ROOT, DATA, today, addDays, readJson, writeJson, writeJsonLines,
  readSnapshot, writeSnapshot, readMetrics, writeMetrics, appendUpdate,
} from './lib.js';
import * as gplay from './sources/gplay.js';
import * as ios from './sources/ios.js';
import * as taptap from './sources/taptap.js';
import * as huawei from './sources/huawei.js';
import { analyze } from './analyze.js';
import { notify, notifyWeekly } from './notify.js';
import { writeReport, reportExists } from './report.js';
import { checkPublishers } from './publishers.js';
import { checkNewReleases } from './releases.js';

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

// Gộp với file của hôm nay: bảng nào lấy được thì thay, bảng nào lỗi thì giữ bản cũ.
// Bảng lấy dở (lỗi giữa chừng) chỉ được thay bản cũ trong ngày khi nó dài hơn bản cũ.
function saveRows(fileId, result) {
  const keyOf = (r) => `${r.country}|${r.chart}`;
  const countBy = (list) => list.reduce((m, r) => m.set(keyOf(r), (m.get(keyOf(r)) ?? 0) + 1), new Map());
  const existing = readSnapshot(date, fileId) ?? [];
  const had = countBy(existing);
  const got = countBy(result.rows);
  const worse = new Set((result.partial ?? []).filter((k) => (had.get(k) ?? 0) >= (got.get(k) ?? 0)));
  const incoming = result.rows.filter((r) => !worse.has(keyOf(r)));
  const fresh = new Set(incoming.map(keyOf));
  const kept = existing.filter((r) => !fresh.has(keyOf(r)));
  writeSnapshot(date, fileId, [...kept, ...incoming]);
}

// Thông tin mới từ bảng xếp hạng ghi đè bản cũ (tên, icon, số đặt trước), nhưng giữ ngày
// thấy lần đầu, nước thấy lần đầu và các trường chi tiết đã lấy. `via` ghi lại game được
// thấy lần đầu ở đâu ngoài bảng chính ("genre" = bảng thể loại con), chỉ đặt cho game chưa có.
function mergeApps(storeId, found, via) {
  for (const [appId, info] of Object.entries(found)) {
    const key = `${storeId}:${appId}`;
    const old = apps[key];
    const clean = Object.fromEntries(Object.entries(info).filter(([, v]) => v !== null && v !== ''));
    apps[key] = {
      first_seen: date,
      ...(!old && via ? { via } : {}),
      ...old,
      ...clean,
      country: old?.country ?? info.country,
    };
    // Game vừa lên store nay đã vào bảng xếp hạng: đánh dấu để releases.js không xoá nó.
    if (old?.via === 'new' && !old.charted) apps[key].charted = date;
  }
}

for (const source of SOURCES) {
  const cfg = { delayMs: config.delayMs, ...config.sources[source.id] };
  if (!cfg.enabled || (only && !only.includes(source.id))) continue;
  if (countriesOverride) {
    cfg.countries = cfg.countries.filter((c) => countriesOverride.includes(c));
    if (cfg.genreCharts) {
      cfg.genreCharts = {
        ...cfg.genreCharts,
        countries: cfg.genreCharts.countries.filter((c) => countriesOverride.includes(c)),
      };
    }
  }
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
      saveRows(source.id, result);
      mergeApps(source.id, result.apps);

      // Bảng thể loại con lưu ở file riêng ({ngày}_{store}-genre.csv) để không làm phình bảng chính.
      let genreRows = [];
      if (source.fetchGenreCharts && cfg.genreCharts?.enabled) {
        try {
          const genre = await source.fetchGenreCharts(cfg, log);
          if (genre.rows.length) {
            saveRows(`${source.id}-genre`, genre);
            mergeApps(source.id, genre.apps, 'genre');
            genreRows = genre.rows;
          }
          entry.genre_rows = genre.rows.length;
          entry.errors.push(...genre.errors.map((e) => `thể loại ${e}`));
        } catch (e) {
          entry.errors.push(`thể loại: ${e.message}`);
          log(`bảng thể loại: LỖI ${e.message}`);
        }
      }

      // Số lượt đặt trước thay đổi mỗi ngày nên lưu riêng theo ngày, để tính được tốc độ tăng.
      const metrics = Object.entries(result.apps)
        .filter(([, info]) => info.reserves)
        .map(([appId, info]) => [appId, info.reserves]);
      if (metrics.length) {
        const merged = new Map([...(readMetrics(date, source.id) ?? []), ...metrics]);
        writeMetrics(date, source.id, merged);
      }

      if (source.fetchDetails && !noDetails) {
        const stale = addDays(date, -7);
        // Game chưa có chi tiết đi trước, trong đó game mới thấy gần đây nhất đi đầu.
        const pending = [...new Set([...result.rows, ...genreRows].map((r) => r.app_id))]
          .map((appId) => ({ app_id: appId, ...apps[`${source.id}:${appId}`] }))
          .filter((a) => !a.details_at || a.details_at < stale)
          .sort(
            (a, b) =>
              (a.details_at ?? '').localeCompare(b.details_at ?? '') ||
              (b.first_seen ?? '').localeCompare(a.first_seen ?? '')
          );
        if (pending.length) {
          log(`lấy chi tiết: còn ${pending.length} app chờ`);
          try {
            const details = await source.fetchDetails(pending, cfg, log);
            for (const [appId, info] of Object.entries(details)) {
              const key = `${source.id}:${appId}`;
              const clean = Object.fromEntries(
                Object.entries(info ?? {}).filter(([, v]) => v !== null)
              );
              // Ngày cập nhật đổi so với lần xem trước nghĩa là game vừa ra bản mới: ghi vào nhật ký.
              const before = apps[key]?.updated;
              if (before && clean.updated && clean.updated > before) {
                appendUpdate(date, source.id, appId, clean.updated);
              }
              if (info) {
                apps[key] = { ...apps[key], ...clean, details_at: date, details_fail: 0 };
              } else {
                // Lấy chi tiết lỗi: thử lại ở các lượt sau, tối đa 3 lần rồi mới chờ đủ một tuần.
                const fails = (apps[key]?.details_fail ?? 0) + 1;
                apps[key] = { ...apps[key], details_fail: fails };
                if (fails >= 3) Object.assign(apps[key], { details_at: date, details_fail: 0 });
              }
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

// Game mới của nhà phát hành đang theo dõi. Lượt chạy thử thì bỏ qua, trừ khi gọi --only publishers.
if (only ? only.includes('publishers') : !countriesOverride) {
  try {
    const found = await checkPublishers({ config, apps, status, date, sources: SOURCES });
    if (found) status.publisher_check = { last_run: new Date().toISOString(), ...found };
  } catch (e) {
    console.error(`[publishers] LỖI ${e.stack ?? e.message}`);
  }
}

// Game vừa phát hành / sắp ra mắt lấy thẳng từ store. Chạy riêng bằng --only releases.
if (!only || only.includes('releases')) {
  try {
    const found = await checkNewReleases({ config, apps, status, date, sources: SOURCES, only, countries: countriesOverride });
    if (found) status.release_check = { last_run: new Date().toISOString(), ...found, errors: found.errors.slice(0, 10) };
  } catch (e) {
    console.error(`[releases] LỖI ${e.stack ?? e.message}`);
  }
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
  if (summary && new Date(date + 'T00:00:00Z').getUTCDay() === 1 && !reportExists(date)) {
    try {
      const report = writeReport(date);
      await notifyWeekly(report, config.dashboardUrl);
    } catch (e) {
      console.error(`[report] LỖI ${e.message}`);
    }
  }
}

// Chỉ báo thất bại khi mọi nguồn đều hỏng; dữ liệu đã ghi vẫn được giữ.
if (ranCount && !okCount) process.exitCode = 1;
