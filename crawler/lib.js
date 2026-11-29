// Hàm dùng chung: đường dẫn, đọc/ghi JSON và snapshot CSV.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// GMT_ROOT cho phép chạy thử trên một bản sao dữ liệu mà không đụng vào dữ liệu thật.
export const ROOT = process.env.GMT_ROOT
  ? path.resolve(process.env.GMT_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'data');
export const SNAPSHOTS = path.join(DATA, 'snapshots');
export const DOCS_DATA = path.join(ROOT, 'docs', 'data');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ngày theo giờ Việt Nam (UTC+7), dạng YYYY-MM-DD. Máy của GitHub chạy giờ UTC và lịch cron
// thường trễ vài tiếng, nên tính ngày theo giờ Việt Nam để lượt chạy sáng sớm không bị ghi
// vào ngày hôm trước.
export const today = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Ngày phát hành: iOS dạng YYYY-MM-DD, Google Play dạng "Feb 3, 2020".
export function isoDate(s) {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s + ' UTC');
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

export function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Ghi ra file tạm rồi đổi tên, để lượt chạy bị ngắt giữa chừng không để lại file hỏng.
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', text);
  fs.renameSync(file + '.tmp', file);
}

export function writeJson(file, value, pretty = true) {
  writeAtomic(file, JSON.stringify(value, null, pretty ? 2 : 0) + '\n');
}

// Ghi object lớn theo kiểu mỗi khóa một dòng, để git diff gọn.
export function writeJsonLines(file, obj) {
  const keys = Object.keys(obj).sort();
  const body = keys.map((k) => JSON.stringify(k) + ': ' + JSON.stringify(obj[k])).join(',\n');
  writeAtomic(file, '{\n' + body + '\n}\n');
}

export async function retry(fn, times = 2, waitMs = 4000) {
  let lastError;
  for (let i = 0; i < times; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      if (i < times - 1) await sleep(waitMs);
    }
  }
  throw lastError;
}

export function snapshotPath(date, store) {
  return path.join(SNAPSHOTS, date.slice(0, 4), date.slice(5, 7), `${date}_${store}.csv`);
}

// Trả về mảng {country, chart, rank, app_id}, hoặc null nếu chưa có file.
export function readSnapshot(date, store) {
  const file = snapshotPath(date, store);
  if (!fs.existsSync(file)) return null;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(1);
  const rows = [];
  for (const line of lines) {
    if (!line) continue;
    const [, , country, chart, rank, app_id] = line.split(',');
    rows.push({ country, chart, rank: Number(rank), app_id });
  }
  return rows;
}

export function writeSnapshot(date, store, rows) {
  const sorted = [...rows].sort(
    (a, b) =>
      a.country.localeCompare(b.country) || a.chart.localeCompare(b.chart) || a.rank - b.rank
  );
  const lines = ['date,store,country,chart,rank,app_id'];
  for (const r of sorted) lines.push([date, store, r.country, r.chart, r.rank, r.app_id].join(','));
  const file = snapshotPath(date, store);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n');
}

// Danh sách ngày đã có snapshot của một store, tăng dần.
export function snapshotDates(store) {
  const dates = [];
  if (!fs.existsSync(SNAPSHOTS)) return dates;
  for (const entry of fs.readdirSync(SNAPSHOTS, { recursive: true })) {
    const m = path.basename(String(entry)).match(/^(\d{4}-\d{2}-\d{2})_(.+)\.csv$/);
    if (m && m[2] === store) dates.push(m[1]);
  }
  return dates.sort();
}

// Số liệu thay đổi theo ngày của từng game (hiện chỉ có lượt đặt trước của TapTap).
// File: data/metrics/YYYY/MM/YYYY-MM-DD_{store}.csv, cột date,app_id,reserves.
function metricsPath(date, store) {
  return path.join(DATA, 'metrics', date.slice(0, 4), date.slice(5, 7), `${date}_${store}.csv`);
}

// Trả về Map(app_id -> số lượt đặt trước), hoặc null nếu chưa có file.
export function readMetrics(date, store) {
  const file = metricsPath(date, store);
  if (!fs.existsSync(file)) return null;
  const out = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(1)) {
    if (!line) continue;
    const [, appId, reserves] = line.split(',');
    out.set(appId, Number(reserves));
  }
  return out;
}

export function writeMetrics(date, store, map) {
  const lines = ['date,app_id,reserves'];
  for (const appId of [...map.keys()].sort()) lines.push(`${date},${appId},${map.get(appId)}`);
  const file = metricsPath(date, store);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n');
}

// Nhật ký bản cập nhật của game: data/updates.csv, chỉ thêm dòng, không sửa.
const UPDATES_FILE = path.join(DATA, 'updates.csv');

export function appendUpdate(detected, store, appId, updated) {
  fs.mkdirSync(DATA, { recursive: true });
  if (!fs.existsSync(UPDATES_FILE)) fs.writeFileSync(UPDATES_FILE, 'detected,store,app_id,updated\n');
  fs.appendFileSync(UPDATES_FILE, `${detected},${store},${appId},${updated}\n`);
}

// Trả về Map("store:app_id" -> mảng ngày cập nhật).
export function readUpdates() {
  const out = new Map();
  if (!fs.existsSync(UPDATES_FILE)) return out;
  for (const line of fs.readFileSync(UPDATES_FILE, 'utf8').split(/\r?\n/).slice(1)) {
    if (!line) continue;
    const [, store, appId, updated] = line.split(',');
    const key = `${store}:${appId}`;
    if (!out.has(key)) out.set(key, []);
    if (!out.get(key).includes(updated)) out.get(key).push(updated);
  }
  return out;
}
