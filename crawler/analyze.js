// Tính sẵn JSON cho dashboard từ data/snapshots và data/apps.json.
// docs/data được tạo lại toàn bộ sau mỗi lần chạy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, DATA, DOCS_DATA, addDays, isoDate, readJson, writeJson, readSnapshot, snapshotDates,
  readMetrics, readUpdates,
} from './lib.js';
import { buildMatches } from './match.js';
import { softLaunch, genreTrends, revenueTable } from './insights.js';
import { scorecard, SCORE_DAYS } from './newgames.js';
import { publisherHistory } from './pubhistory.js';

const HISTORY_DAYS = 90; // số ngày lịch sử đưa lên dashboard cho trang chi tiết
const NEW_SEEN_DAYS = 7; // "game mới": lần đầu thấy trong 7 ngày
const NEW_RELEASE_DAYS = 30; // hoặc phát hành trong 30 ngày
const RISING_GAIN = 20; // "đang nổi": tăng từ 20 bậc trong 7 ngày
const RISING_TOP = 50; // hoặc lần đầu vào top 50
// Game được tìm thấy ngoài bảng xếp hạng: dò nhà phát hành (dev), feed app mới của store (new),
// game đặt trước / chưa tới ngày phát hành (prereg).
const OFF_CHART = new Set(['dev', 'new', 'prereg']);
const DEV_SEEN_DAYS = 14; // game của nhà phát hành đang theo dõi, chưa rõ ngày phát hành: giữ 14 ngày
const STORE_NEW_DAYS = 14; // tab "Vừa lên store": game phát hành trong 14 ngày, chưa vào bảng nào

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
    // Bảng thể loại con nằm ở file riêng; chỉ dùng để tìm game mới và chấm bảng điểm.
    const genreStore = `${store}-genre`;
    const genreAll = snapshotDates(genreStore);
    const genreDates = genreAll.filter((d) => d > addDays(date, -HISTORY_DAYS) && d <= date);
    const genreSnaps = new Map(genreDates.map((d) => [d, readSnapshot(d, genreStore)]));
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

    const info = (appId) => {
      const a = apps[`${store}:${appId}`] ?? {};
      return {
        n: a.name ?? appId,
        d: a.developer ?? '',
        g: a.genre ?? '',
        i: a.icon ?? '',
        u: a.url ?? '',
        f: a.first_seen ?? '',
        r: isoDate(a.released) ?? '',
        s: a.score ? Math.round(a.score * 10) / 10 : 0,
        in: a.installs ?? '',
        rc: reservesNow?.get(appId) ?? a.reserves ?? 0,
        rd1: grew(appId, reserves1),
        rd7: grew(appId, reserves7),
        // Các ngày game ra bản cập nhật trong khoảng lịch sử đang hiển thị.
        up: [...new Set([...(updates.get(`${store}:${appId}`) ?? []), a.updated].filter(Boolean))]
          .filter((d) => d >= dates[0] && d <= date)
          .sort(),
      };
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

      usedApps[r.app_id] ??= info(r.app_id);
    }
    // Game chưa từng có hạng trong mốc so sánh được coi như đi lên từ ngoài bảng.
    const strength = (x) => x[3] ?? cfg.limit + 1 - x[2];
    for (const list of Object.values(rising)) list.sort((a, b) => strength(b) - strength(a));

    // Game mới. Ngày đầu tiên có dữ liệu thì mọi game đều "lần đầu thấy", nên bỏ qua ngày đó.
    // Mốc "ngày đầu có dữ liệu" tính riêng cho từng nước: một nước mới được thêm vào, hoặc
    // lỗi ở ngày đầu rồi mới lấy được, thì ngày đầu của nó cũng không được coi là "game mới".
    const startByCountry = (map) => {
      const out = new Map();
      for (const d of [...map.keys()].sort()) {
        for (const r of map.get(d)) if (!out.has(r.country)) out.set(r.country, d);
      }
      return out;
    };
    const countryStart = startByCountry(snaps);
    const genreStart = startByCountry(genreSnaps);
    const windowCut = dates[0] !== allDates[0]; // lịch sử dài hơn khoảng đang nạp
    const genreCut = genreDates[0] !== genreAll[0];
    // Game thấy lần đầu ở bảng thể loại con thì so với ngày đầu của bảng thể loại con;
    // game do bước dò nhà phát hành tìm ra thì luôn là mới.
    const baseline = (appId) => {
      const a = apps[`${store}:${appId}`];
      if (OFF_CHART.has(a?.via)) return '';
      if (a?.via === 'genre') {
        const start = genreStart.get(a.country) ?? genreAll[0] ?? '';
        return genreCut && start === genreDates[0] ? '' : start;
      }
      const start = countryStart.get(a?.country) ?? allDates[0];
      return windowCut && start === dates[0] ? '' : start;
    };
    const seenFrom = addDays(date, -NEW_SEEN_DAYS);
    const releasedFrom = addDays(date, -NEW_RELEASE_DAYS);
    const newness = (appId, a) => {
      if (a.r && a.r >= releasedFrom && a.r <= date) return ['released', a.r];
      if (a.f > baseline(appId) && a.f >= seenFrom) return ['seen', a.f];
      return null;
    };
    const fresh = [];
    for (const [appId, a] of Object.entries(usedApps)) {
      const why = newness(appId, a);
      if (why) fresh.push([appId, ...why]);
    }
    fresh.sort((a, b) => b[2].localeCompare(a[2]) || bestPlace[a[0]].rank - bestPlace[b[0]].rank);

    // Game không có trên bảng chính nhưng vẫn cần thông tin để hiển thị (game mới ở bảng
    // thể loại con, game của nhà phát hành đang theo dõi, game trong bảng điểm).
    const extraApps = {};
    const infoOf = (appId) => usedApps[appId] ?? (extraApps[appId] ??= info(appId));

    // Game mới chỉ thấy ở bảng thể loại con của một nước (chưa vào bảng chính của nước đó).
    // early[nước] = [[id, lý do, ngày, bảng, hạng]]
    const early = {};
    const inMain = new Set(rows.map((r) => `${r.country}|${r.app_id}`));
    const genreBest = new Map();
    for (const r of genreSnaps.get(date) ?? []) {
      const k = `${r.country}|${r.app_id}`;
      if (!inMain.has(k) && r.rank < (genreBest.get(k)?.rank ?? Infinity)) genreBest.set(k, r);
    }
    const earlyIds = new Set();
    for (const r of genreBest.values()) {
      const why = newness(r.app_id, usedApps[r.app_id] ?? info(r.app_id));
      if (!why) continue;
      infoOf(r.app_id);
      earlyIds.add(r.app_id);
      (early[r.country] ??= []).push([r.app_id, ...why, r.chart, r.rank]);
    }
    for (const list of Object.values(early)) list.sort((a, b) => b[2].localeCompare(a[2]) || a[4] - b[4]);

    // Game tìm thấy ngoài bảng xếp hạng và chưa vào bảng nào.
    // devNew = [[id, ngày phát hành, ngày phát hiện, nguồn: dev | prereg]]
    // Game vừa lên store (nguồn "new") rất đông nên ghi ra file riêng new/{store}.json,
    // dashboard chỉ tải khi mở tab "Vừa lên store".
    // storeNew = [[id, tên, nhà phát hành, thể loại, icon, ngày phát hành, ngày phát hiện, số, nhãn, link]]
    // "số" là lượt tải (Google Play) hoặc số đánh giá (App Store), null nếu store không cho biết.
    const onAnyChart = new Set([...Object.keys(usedApps), ...(genreSnaps.get(date) ?? []).map((r) => r.app_id)]);
    const prefix = store + ':';
    const devNew = [];
    const storeNew = [];
    const storeNewFrom = addDays(date, -STORE_NEW_DAYS);
    const launches = new Map();
    const scoreFrom = addDays(date, -SCORE_DAYS);
    for (const [key, a] of Object.entries(apps)) {
      if (!key.startsWith(prefix)) continue;
      const appId = key.slice(prefix.length);
      const released = isoDate(a.released) ?? '';
      const seen = a.first_seen ?? '';
      if (OFF_CHART.has(a.via) && !onAnyChart.has(appId)) {
        // Sắp ra mắt: đặt trước chưa có ngày phát hành, hoặc ngày phát hành còn ở tương lai.
        const upcoming = a.via === 'prereg' && (!released || released > date);
        const recent =
          released && !upcoming ? released >= releasedFrom && released <= date : seen >= addDays(date, -DEV_SEEN_DAYS);
        const kind = upcoming ? 'prereg' : a.via === 'prereg' ? 'new' : a.via;
        if (kind === 'new') {
          const when = released || seen;
          if (when >= storeNewFrom && when <= date) {
            const installs = a.installs === undefined || a.installs === null ? '' : String(a.installs);
            const digits = installs.replace(/\D/g, '');
            const traction = digits ? Number(digits) : typeof a.ratings === 'number' ? a.ratings : null;
            // Link Google Play suy ra được từ mã game nên không ghi, cho file nhẹ.
            const url = store === 'gplay' ? '' : a.url ?? '';
            storeNew.push([appId, a.name ?? appId, a.developer ?? '', a.genre ?? '', a.icon ?? '', released, seen, traction, installs, url]);
          }
        } else if (recent) {
          infoOf(appId);
          devNew.push([appId, released, seen, kind]);
        }
      }
      // Ngày ra mắt cho bảng điểm: ngày phát hành nếu biết, không thì ngày thấy lần đầu.
      if (released && released >= scoreFrom && released <= date) launches.set(appId, ['released', released]);
      else if (!released && seen > baseline(appId) && seen >= scoreFrom) launches.set(appId, ['seen', seen]);
    }
    devNew.sort((a, b) => b[2].localeCompare(a[2]) || b[1].localeCompare(a[1]));
    storeNew.sort((a, b) => (b[5] || b[6]).localeCompare(a[5] || a[6]) || b[6].localeCompare(a[6]));
    if (storeNew.length) {
      writeJson(path.join(OUT, 'new', `${store}.json`), {
        date,
        days: STORE_NEW_DAYS,
        metric: storeNew.some((x) => x[8]) ? 'installs' : 'ratings',
        list: storeNew,
      }, false);
    }

    // Bảng điểm chỉ có nghĩa với store có bảng Miễn phí theo nước.
    const score = cfg.charts.includes('free') ? scorecard({ date, snaps, genreSnaps, launches }) : [];
    for (const e of score) infoOf(e.id);

    // Lịch sử nhà phát hành ghi ra file riêng, dashboard chỉ tải khi mở tab "Nhà phát hành".
    const known = (id) => Boolean(usedApps[id] ?? extraApps[id]);
    writeJson(path.join(OUT, 'pubs', `${store}.json`), publisherHistory({ store, date, allDates, snaps, apps, known }), false);

    // Giữ thứ tự quốc gia và bảng như trong config.
    const countries = cfg.countries.filter((c) => ranks[c]);
    const charts = cfg.charts.filter((c) => countries.some((cc) => ranks[cc][c]));
    const weekAgo = snaps.get(addDays(date, -7)) ?? (baseDate ? snaps.get(baseDate) : null);
    const soft = softLaunch({ date, baseline, rows, snaps, usedApps, countryCount: cfg.countries.length, countryStart });
    const genres = genreTrends({ store, rows, baseRows: weekAgo, apps });
    history[store] = { current: rows, base: weekAgo };
    outputs.push({
      store, date, countries, charts, ranks, apps: usedApps, extra: extraApps, fresh, early, devNew, score,
      storeNewCount: storeNew.length,
      rising, risingBase: baseDate, soft, genres,
    });
    const name = cfg.name ?? store;
    stores.push({ id: store, name, date, days: allDates.length, rows: rows.length, dates, storeNew: storeNew.length });

    const place = (appId) => {
      const p = bestPlace[appId];
      return { id: appId, i: usedApps[appId].i, name: usedApps[appId].n, url: usedApps[appId].u, country: p.country, chart: p.chart, rank: p.rank };
    };
    const offChart = (via) =>
      devNew
        .filter((x) => x[3] === via)
        .map(([appId, released]) => ({
          id: appId, i: extraApps[appId].i, name: extraApps[appId].n, url: extraApps[appId].u, developer: extraApps[appId].d, released,
        }));
    // Tin Telegram: số game vừa lên store phát hiện hôm nay, và 5 game có nhiều lượt tải
    // (hoặc đánh giá) nhất trong danh sách, để không phải đọc cả nghìn game chưa ai tải.
    const storeNewTop = storeNew
      .filter((x) => x[7] > 0)
      .sort((a, b) => b[7] - a[7] || (b[5] || b[6]).localeCompare(a[5] || a[6]))
      .slice(0, 5)
      .map(([appId, n, d, , icon, released, , , label, url]) => ({
        id: appId, i: icon, name: n, developer: d, released, installs: label,
        url: url || apps[`${store}:${appId}`]?.url || '',
      }));
    summary.push({
      id: store,
      name,
      date,
      games: Object.keys(usedApps).length,
      freshCount: fresh.length,
      // Game mới chỉ thấy ở bảng thể loại con, và game mới của nhà phát hành đang theo dõi.
      earlyCount: earlyIds.size,
      devNew: offChart('dev').slice(0, 5),
      // Game vừa phát hành và game sắp ra mắt lấy thẳng từ store (releases.js).
      storeNewCount: storeNew.length,
      storeNewToday: storeNew.filter((x) => x[6] === date).length,
      storeNew: storeNewTop,
      upcomingCount: offChart('prereg').length,
      upcoming: offChart('prereg').slice(0, 5),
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
          id: x[0], i: usedApps[x[0]].i, name: usedApps[x[0]].n, url: usedApps[x[0]].u, country, chart: x[1], rank: x[2], gain: x[3],
        })),
    });
    console.log(
      `[analyze] ${store}: ngày ${date}, ${rows.length} dòng, ${Object.keys(usedApps).length} game, ` +
        `${fresh.length} game mới (+${earlyIds.size} ở bảng thể loại, +${devNew.length} ngoài bảng: nhà phát hành, sắp ra mắt; ${storeNew.length} game vừa lên store), ` +
        `${score.length} game trong bảng điểm, ${summary.at(-1).risingCount} lượt đang nổi`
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
    // Game ngoài bảng chính chỉ gộp vào `apps` lúc ghi file, để không bị tính là "đang có trên bảng".
    const { extra, ...rest } = o;
    writeJson(path.join(OUT, `${o.store}.json`), { ...rest, apps: { ...extra, ...o.apps } }, false);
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

  // Trang "Hôm nay" của dashboard dùng đúng phần tóm tắt gửi Telegram.
  writeJson(path.join(OUT, 'today.json'), { date: outputs[0]?.date ?? null, stores: summary }, false);
  // Ô tìm kiếm toàn trang: tên và nhà phát hành của mọi game có trang chi tiết, gộp các store.
  // Không kèm icon để file nhỏ (khoảng 200 KB sau nén); chỉ tải khi người dùng bấm vào ô tìm kiếm.
  const search = outputs.flatMap((o) =>
    Object.entries({ ...o.extra, ...o.apps }).map(([appId, a]) => [o.store, appId, a.n, a.d ?? ''])
  );
  writeJson(path.join(OUT, 'search.json'), search, false);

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
