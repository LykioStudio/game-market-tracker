// Nguồn Google Play: bảng xếp hạng game theo quốc gia.
import gplay from 'google-play-scraper';
import { sleep, retry } from '../lib.js';

export const id = 'gplay';

const COLLECTION = {
  free: gplay.collection.TOP_FREE,
  paid: gplay.collection.TOP_PAID,
  grossing: gplay.collection.GROSSING,
};

// Thể loại con của game: GAME_ROLE_PLAYING -> role_playing.
const GENRES = Object.keys(gplay.category)
  .filter((k) => k.startsWith('GAME_'))
  .map((k) => [k.slice(5).toLowerCase(), gplay.category[k]]);

const appInfo = (a, country) => ({
  name: a.title,
  developer: a.developer,
  icon: a.icon,
  url: `https://play.google.com/store/apps/details?id=${a.appId}`,
  score: a.score ?? null,
  price: a.free ? 0 : a.price ?? null,
  currency: a.free ? null : a.currency ?? null,
  country,
});

// jobs: [{country, chart, collection, category}]; chart là tên ghi vào snapshot.
async function fetchLists(jobs, cfg, limit, log) {
  const rows = [];
  const apps = {};
  const errors = [];
  for (const { country, chart, collection, category } of jobs) {
    try {
      const list = await retry(() =>
        gplay.list({ category, collection, country, lang: cfg.lang, num: limit })
      );
      if (!list.length) throw new Error('bảng rỗng');
      list.forEach((a, i) => {
        rows.push({ country, chart, rank: i + 1, app_id: a.appId });
        apps[a.appId] ??= appInfo(a, country);
      });
      log(`${country}/${chart}: ${list.length} game`);
    } catch (e) {
      errors.push(`${country}/${chart}: ${e.message}`);
      log(`${country}/${chart}: LỖI ${e.message}`);
    }
    await sleep(cfg.delayMs);
  }
  return { rows, apps, errors };
}

export function fetchCharts(cfg, log) {
  const jobs = [];
  for (const country of cfg.countries) {
    for (const chart of cfg.charts) {
      jobs.push({ country, chart, collection: COLLECTION[chart], category: gplay.category.GAME });
    }
  }
  return fetchLists(jobs, cfg, cfg.limit, log);
}

// Bảng theo thể loại con (Action, Puzzle...): game mới thường vào đây trước khi vào bảng chung.
// Tên bảng trong snapshot có dạng "free.puzzle".
export function fetchGenreCharts(cfg, log) {
  const g = cfg.genreCharts;
  const jobs = [];
  for (const country of g.countries) {
    for (const chart of g.charts) {
      for (const [genre, category] of GENRES) {
        jobs.push({ country, chart: `${chart}.${genre}`, collection: COLLECTION[chart], category });
      }
    }
  }
  return fetchLists(jobs, cfg, g.limit, log);
}

// pending: [{app_id, country}]. Trả về {app_id: thông tin | null} cho các app đã thử.
export async function fetchDetails(pending, cfg, log) {
  const out = {};
  for (const { app_id, country } of pending.slice(0, cfg.detailsPerRun)) {
    try {
      const a = await gplay.app({ appId: app_id, country: country || 'us', lang: cfg.lang });
      out[app_id] = {
        genre: a.genre ?? null,
        released: a.released ?? null,
        updated: a.updated ? new Date(a.updated).toISOString().slice(0, 10) : null,
        installs: a.installs ?? null,
        score: a.score ?? null,
        ratings: a.ratings ?? null,
        iap: a.offersIAP ?? null,
        dev_id: a.developerId ? String(a.developerId) : null,
        // Chỉ ghi khi không phải game (dùng lúc dò game mới của nhà phát hành).
        non_game: a.genreId && !a.genreId.startsWith('GAME') ? true : null,
      };
    } catch (e) {
      out[app_id] = null;
      log(`chi tiết ${app_id}: LỖI ${e.message}`);
    }
    await sleep(cfg.detailsDelayMs);
  }
  return out;
}

// Gom nhà phát hành theo tên (danh sách bảng xếp hạng chỉ có tên, không có mã).
export const developerKey = (app) => app.developer || null;

// Mọi app của một nhà phát hành. Google Play thường nhận luôn tên làm mã; nhà phát hành nào
// không tra được bằng tên thì thử lại bằng mã lấy từ trang chi tiết (alt). Store trả tối đa
// khoảng 100 app và không kèm ngày phát hành, nên app mới gặp phải gọi thêm fetchDetails.
export async function fetchDeveloperApps(devId, cfg, { alt, country = 'us' } = {}) {
  const get = (id) => gplay.developer({ devId: id, country, lang: cfg.lang, num: 250 });
  let list;
  try {
    list = await retry(() => get(devId));
  } catch (e) {
    if (!alt || alt === devId) throw e;
    await sleep(cfg.delayMs);
    list = await get(alt);
  }
  return list.map((a) => ({ app_id: a.appId, ...appInfo(a, country) }));
}
