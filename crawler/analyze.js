// Tính sẵn JSON cho dashboard từ data/snapshots và data/apps.json.
// docs/data được tạo lại toàn bộ sau mỗi lần chạy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, DATA, DOCS_DATA, addDays, readJson, writeJson, readSnapshot, snapshotDates,
  readMetrics, readUpdates,
} from './lib.js';
import { buildMatches } from './match.js';
import { softLaunch, genreTrends, revenueTable } from './insights.js';

const HISTORY_DAYS = 90; // số ngày lịch sử đưa lên dashboard cho trang chi tiết
const NEW_SEEN_DAYS = 7; // "game mới": lần đầu thấy trong 7 ngày
const NEW_RELEASE_DAYS = 30; // hoặc phát hành trong 30 ngày
const RISING_GAIN = 20; // "đang nổi": tăng từ 20 bậc trong 7 ngày
const RISING_TOP = 50; // hoặc lần đầu vào top 50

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

// Ngày phát hành: iOS dạng YYYY-MM-DD, Google Play dạng "Feb 3, 2020".
function isoDate(s) {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s + ' UTC');
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

export function analyze() {
  const config = readJson(path.join(ROOT, 'crawler', 'config.json'));
  const apps = readJson(path.join(DATA, 'apps.json'), {});
  const status = readJson(path.join(DATA, 'status.json'), { sources: {} });
  const stores = [];
  const summary = [];
  const outputs = [];
  const updates = readUpdates();
  const watchlist = new Set(config.watchlist ?? []);
  const history = {}; // store -> { current: dòng hôm nay, base: dòng ở mốc so sánh }

  // Ghi vào thư mục tạm rồi mới đổi tên, để nếu phân tích lỗi giữa chừng thì dashboard vẫn giữ bản cũ.
  const OUT = DOCS_DATA + '.tmp';
  fs.rmSync(OUT, { recursive: true, force: true });

  for (const [store, cfg] of Object.entries(config.sources)) {
    const allDates = snapshotDates(store);
    if (!allDates.length) continue;
    const date = allDates.at(-1);
    const dates = allDates.filter((d) => d > addDays(date, -HISTORY_DAYS));
    const snaps = new Map(dates.map((d) => [d, readSnapshot(d, store)]));
    const rows = snaps.get(date).sort((a, b) => a.rank - b.rank);
    const d1 = index(snaps.get(addDays(date, -1)) ?? readSnapshot(addDays(date, -1), store));
    const d7 = index(snaps.get(addDays(date, -7)) ?? readSnapshot(addDays(date, -7), store));

    // Lịch sử theo ngày và quốc gia cho trang chi tiết. File của ngày cũ không đổi
    // nội dung nên không làm repo phình ra.
    for (const [d, dayRows] of snaps) {
      const byCountry = {};
      for (const r of [...dayRows].sort((a, b) => a.rank - b.rank)) {
        ((byCountry[r.country] ??= {})[r.chart] ??= []).push(r.app_id);
      }
      for (const [country, charts] of Object.entries(byCountry)) {
        writeJson(path.join(OUT, 'days', store, `${d}_${country}.json`), charts, false);
      }
    }

    // Mốc so sánh cho "đang nổi": ngày cũ nhất còn trong 7 ngày gần đây.
    const baseDate = dates.find((d) => d >= addDays(date, -7) && d < date) ?? null;
    const base = baseDate ? index(snaps.get(baseDate)) : {};
    // Hạng tốt nhất từng đạt trước hôm nay, để biết "lần đầu vào top 50".
    const bestBefore = new Map();
    const priorKeys = new Set();
    for (const [d, dayRows] of snaps) {
      if (d === date) continue;
      for (const r of dayRows) {
        const key = `${r.country}|${r.chart}`;
        priorKeys.add(key);
        const k = `${key}|${r.app_id}`;
        if (r.rank < (bestBefore.get(k) ?? Infinity)) bestBefore.set(k, r.rank);
      }
    }

    // Độ bền: số ngày liên tục (tính cả hôm nay) game nằm trong top 50 của một bảng.
    // Đếm theo các ngày có dữ liệu, nên một ngày crawler nghỉ không làm đứt chuỗi.
    const pastIndexes = dates.filter((d) => d < date).reverse().map((d) => index(snaps.get(d)));
    const streak = (key, appId) => {
      let n = 1;
      for (const idx of pastIndexes) {
        if (!idx[key]) continue; // hôm đó không lấy được bảng này: bỏ qua, không tính là rớt hạng
        const rank = idx[key].get(appId);
        if (rank === undefined || rank > RISING_TOP) break;
        n++;
      }
      return n;
    };

    // Radar đặt trước: số lượt đặt trước hôm nay so với hôm qua và 7 ngày trước.
    const reservesNow = readMetrics(date, store);
    const reserves1 = readMetrics(addDays(date, -1), store);
    const reserves7 = readMetrics(addDays(date, -7), store);
    const grew = (appId, past) => {
      const now = reservesNow?.get(appId);
      const before = past?.get(appId);
      return now === undefined || before === undefined ? null : now - before;
    };

    const ranks = {};
    const usedApps = {};
    const rising = {};
    const bestPlace = {};
    for (const r of rows) {
      const key = `${r.country}|${r.chart}`;
      ((ranks[r.country] ??= {})[r.chart] ??= []).push([
        r.app_id,
        delta(d1, key, r.app_id, r.rank),
        delta(d7, key, r.app_id, r.rank),
        r.rank <= RISING_TOP ? streak(key, r.app_id) : 0,
      ]);
      if (!bestPlace[r.app_id] || r.rank < bestPlace[r.app_id].rank) bestPlace[r.app_id] = r;

      const before = base[key]?.get(r.app_id);
      const gain = before === undefined ? null : before - r.rank;
      const firstTop =
        r.rank <= RISING_TOP &&
        priorKeys.has(key) &&
        (bestBefore.get(`${key}|${r.app_id}`) ?? Infinity) > RISING_TOP;
      if ((gain !== null && gain >= RISING_GAIN) || firstTop) {
        (rising[r.country] ??= []).push([r.app_id, r.chart, r.rank, gain, firstTop ? 1 : 0]);
      }

      if (!usedApps[r.app_id]) {
        const a = apps[`${store}:${r.app_id}`] ?? {};
        usedApps[r.app_id] = {
          n: a.name ?? r.app_id,
          d: a.developer ?? '',
          g: a.genre ?? '',
          i: a.icon ?? '',
          u: a.url ?? '',
          f: a.first_seen ?? '',
          r: isoDate(a.released) ?? '',
          s: a.score ? Math.round(a.score * 10) / 10 : 0,
          in: a.installs ?? '',
          rc: reservesNow?.get(r.app_id) ?? a.reserves ?? 0,
          rd1: grew(r.app_id, reserves1),
          rd7: grew(r.app_id, reserves7),
          // Các ngày game ra bản cập nhật trong khoảng lịch sử đang hiển thị.
          up: [...new Set([...(updates.get(`${store}:${r.app_id}`) ?? []), a.updated].filter(Boolean))]
            .filter((d) => d >= dates[0] && d <= date)
            .sort(),
        };
      }
    }
    // Game chưa từng có hạng trong mốc so sánh được coi như đi lên từ ngoài bảng.
    const strength = (x) => x[3] ?? cfg.limit + 1 - x[2];
    for (const list of Object.values(rising)) list.sort((a, b) => strength(b) - strength(a));

    // Game mới. Ngày đầu tiên có dữ liệu thì mọi game đều "lần đầu thấy", nên bỏ qua ngày đó.
    // Mốc "ngày đầu có dữ liệu" tính riêng cho từng nước: một nước mới được thêm vào, hoặc
    // lỗi ở ngày đầu rồi mới lấy được, thì ngày đầu của nó cũng không được coi là "game mới".
    const countryStart = new Map();
    for (const d of dates) {
      for (const r of snaps.get(d)) if (!countryStart.has(r.country)) countryStart.set(r.country, d);
    }
    const windowCut = dates[0] !== allDates[0]; // lịch sử dài hơn khoảng đang nạp
    const baseline = (appId) => {
      const start = countryStart.get(apps[`${store}:${appId}`]?.country) ?? allDates[0];
      return windowCut && start === dates[0] ? '' : start;
    };
    const seenFrom = addDays(date, -NEW_SEEN_DAYS);
    const releasedFrom = addDays(date, -NEW_RELEASE_DAYS);
    const fresh = [];
    for (const [appId, a] of Object.entries(usedApps)) {
      if (a.r && a.r >= releasedFrom && a.r <= date) fresh.push([appId, 'released', a.r]);
      else if (a.f > baseline(appId) && a.f >= seenFrom) fresh.push([appId, 'seen', a.f]);
    }
    fresh.sort((a, b) => b[2].localeCompare(a[2]) || bestPlace[a[0]].rank - bestPlace[b[0]].rank);

    // Giữ thứ tự quốc gia và bảng như trong config.
    const countries = cfg.countries.filter((c) => ranks[c]);
    const charts = cfg.charts.filter((c) => countries.some((cc) => ranks[cc][c]));
    const weekAgo = snaps.get(addDays(date, -7)) ?? (baseDate ? snaps.get(baseDate) : null);
    const soft = softLaunch({ date, baseline, rows, snaps, usedApps, countryCount: cfg.countries.length });
    const genres = genreTrends({ store, rows, baseRows: weekAgo, apps });
    history[store] = { current: rows, base: weekAgo };
    outputs.push({
      store, date, countries, charts, ranks, apps: usedApps, fresh, rising, risingBase: baseDate, soft, genres,
    });
    const name = cfg.name ?? store;
    stores.push({ id: store, name, date, days: allDates.length, rows: rows.length, dates });

    const place = (appId) => {
      const p = bestPlace[appId];
      return { name: usedApps[appId].n, country: p.country, chart: p.chart, rank: p.rank };
    };
    summary.push({
      id: store,
      name,
      date,
      games: Object.keys(usedApps).length,
      freshCount: fresh.length,
      fresh: fresh.slice(0, 5).map(([appId]) => place(appId)),
      // Game trong watchlist (config.json) đang có mặt trên bảng, kèm thay đổi so với hôm qua.
      watch: Object.keys(usedApps)
        .filter((appId) => watchlist.has(`${store}:${appId}`))
        .map((appId) => {
          const p = bestPlace[appId];
          return { ...place(appId), d1: delta(d1, `${p.country}|${p.chart}`, appId, p.rank) };
        }),
      risingCount: Object.values(rising).reduce((n, l) => n + l.length, 0),
      rising: Object.entries(rising)
        .flatMap(([country, list]) => list.map((x) => ({ x, country })))
        .sort((a, b) => strength(b.x) - strength(a.x))
        .filter((e, i, all) => all.findIndex((o) => o.x[0] === e.x[0]) === i) // mỗi game một dòng
        .slice(0, 5)
        .map(({ x, country }) => ({
          name: usedApps[x[0]].n, country, chart: x[1], rank: x[2], gain: x[3],
        })),
    });
    console.log(
      `[analyze] ${store}: ngày ${date}, ${rows.length} dòng, ${Object.keys(usedApps).length} game, ` +
        `${fresh.length} game mới, ${summary.at(-1).risingCount} lượt đang nổi`
    );
  }

  // Đối chiếu chéo: mỗi game ghi kèm các bản của nó đang có mặt trên bảng xếp hạng ở store khác.
  const groupOf = buildMatches(apps);
  const onChart = new Set(outputs.flatMap((o) => Object.keys(o.apps).map((appId) => `${o.store}:${appId}`)));
  let linked = 0;
  for (const o of outputs) {
    for (const [appId, a] of Object.entries(o.apps)) {
      const self = `${o.store}:${appId}`;
      const others = groupOf(self)
        .filter((k) => k !== self && onChart.has(k))
        .slice(0, 8)
        .map((k) => [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)]);
      if (others.length) {
        a.x = others;
        linked++;
      }
    }
    writeJson(path.join(OUT, `${o.store}.json`), o, false);
  }
  console.log(`[analyze] đối chiếu chéo: ${linked} game có mặt ở từ 2 nơi trở lên`);

  // Điểm doanh thu ước tính, gộp Android và iOS của cùng một game.
  const pick = (which) => Object.fromEntries(Object.entries(history).map(([s, h]) => [s, h[which]]));
  const hasBase = Object.values(history).some((h) => h.base);
  const revenue = revenueTable({
    current: pick('current'),
    base: hasBase ? pick('base') : null,
    weights: config.revenueWeights ?? {},
    groupOf,
    apps,
    onChart,
  });
  writeJson(path.join(OUT, 'revenue.json'), { date: outputs[0]?.date ?? null, list: revenue }, false);
  console.log(`[analyze] điểm doanh thu: ${revenue.length} game`);

  writeJson(path.join(OUT, 'index.json'), {
    updated: status.updated ?? new Date().toISOString(),
    stores,
    status: status.sources,
  });
  fs.rmSync(DOCS_DATA, { recursive: true, force: true });
  fs.renameSync(OUT, DOCS_DATA);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) analyze();
