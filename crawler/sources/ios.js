// Nguồn Apple App Store: feed RSS cũ của iTunes (genre 6014 = Games).
// Feed mới (rss.marketingtools.apple.com) không có top grossing nên phải dùng feed này.
import { sleep, retry } from '../lib.js';

export const id = 'ios';

const FEED = {
  free: 'topfreeapplications',
  paid: 'toppaidapplications',
  grossing: 'topgrossingapplications',
};

// Thể loại con của Games. 7007 (Dice) và 7008 (Educational) đã bị Apple bỏ, feed trả rỗng.
const GENRES = {
  action: 7001, adventure: 7002, casual: 7003, board: 7004, card: 7005, casino: 7006, family: 7009,
  music: 7011, puzzle: 7012, racing: 7013, role_playing: 7014, simulation: 7015, sports: 7016,
  strategy: 7017, trivia: 7018, word: 7019,
};

const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; personal-chart-reader)' };

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// jobs: [{country, chart, feed, genre}]; chart là tên ghi vào snapshot.
async function fetchFeeds(jobs, cfg, limit, log) {
  const rows = [];
  const apps = {};
  const errors = [];
  for (const { country, chart, feed, genre } of jobs) {
    try {
      const url = `https://itunes.apple.com/${country}/rss/${feed}/limit=${limit}/genre=${genre}/json`;
      const json = await retry(() => getJson(url));
      let entries = json.feed?.entry ?? [];
      if (!Array.isArray(entries)) entries = [entries];
      if (!entries.length) throw new Error('bảng rỗng');
      let rank = 0;
      entries.forEach((e) => {
        const appId = e.id?.attributes?.['im:id'];
        if (!appId) return;
        rows.push({ country, chart, rank: ++rank, app_id: appId });
        const price = Number(e['im:price']?.attributes?.amount ?? 0);
        apps[appId] ??= {
          name: e['im:name']?.label ?? '',
          developer: e['im:artist']?.label ?? '',
          // Mã nhà phát hành nằm trong link, dạng .../developer/ten/id123456.
          dev_id: e['im:artist']?.attributes?.href?.match(/\/id(\d+)/)?.[1] ?? null,
          icon: e['im:image']?.at(-1)?.label ?? '',
          url: `https://apps.apple.com/${country}/app/id${appId}`,
          bundle_id: e.id?.attributes?.['im:bundleId'] ?? null,
          released: e['im:releaseDate']?.label?.slice(0, 10) ?? null,
          price,
          currency: price ? e['im:price']?.attributes?.currency ?? null : null,
          country,
        };
      });
      log(`${country}/${chart}: ${entries.length} game`);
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
    for (const chart of cfg.charts) jobs.push({ country, chart, feed: FEED[chart], genre: 6014 });
  }
  return fetchFeeds(jobs, cfg, cfg.limit, log);
}

// Bảng theo thể loại con: game mới thường vào đây trước khi vào bảng chung.
// Tên bảng trong snapshot có dạng "free.puzzle".
export function fetchGenreCharts(cfg, log) {
  const g = cfg.genreCharts;
  const jobs = [];
  for (const country of g.countries) {
    for (const chart of g.charts) {
      for (const [name, genre] of Object.entries(GENRES)) {
        jobs.push({ country, chart: `${chart}.${name}`, feed: FEED[chart], genre });
      }
    }
  }
  return fetchFeeds(jobs, cfg, g.limit, log);
}

// Feed "app mới phát hành" của Apple: app vừa lên store trong vài ngày gần đây, chưa cần có
// lượt tải nào. Feed bỏ qua tham số thể loại và trả lẫn mọi loại app (mỗi feed khoảng 100 app,
// trong đó chừng 15 game), nên phải tự lọc game và gom từ nhiều nước, nhiều feed.
const NEW_FEEDS = ['newapplications', 'newfreeapplications', 'newpaidapplications'];

export async function fetchNewReleases(cfg, log) {
  const apps = {};
  const errors = [];
  for (const country of cfg.newReleases.countries ?? cfg.countries) {
    let games = 0;
    for (const feed of NEW_FEEDS) {
      try {
        const url = `https://itunes.apple.com/${country}/rss/${feed}/limit=200/genre=6014/json`;
        const json = await retry(() => getJson(url));
        let entries = json.feed?.entry ?? [];
        if (!Array.isArray(entries)) entries = [entries];
        for (const e of entries) {
          const appId = e.id?.attributes?.['im:id'];
          if (!appId || e.category?.attributes?.['im:id'] !== '6014') continue;
          games++;
          const price = Number(e['im:price']?.attributes?.amount ?? 0);
          apps[appId] ??= {
            name: e['im:name']?.label ?? '',
            developer: e['im:artist']?.label ?? '',
            dev_id: e['im:artist']?.attributes?.href?.match(/\/id(\d+)/)?.[1] ?? null,
            icon: e['im:image']?.at(-1)?.label ?? '',
            url: `https://apps.apple.com/${country}/app/id${appId}`,
            bundle_id: e.id?.attributes?.['im:bundleId'] ?? null,
            released: e['im:releaseDate']?.label?.slice(0, 10) ?? null,
            price,
            currency: price ? e['im:price']?.attributes?.currency ?? null : null,
            country,
          };
        }
      } catch (e) {
        errors.push(`${country}/${feed}: ${e.message}`);
        log(`${country}/${feed}: LỖI ${e.message}`);
      }
      await sleep(cfg.delayMs);
    }
    log(`${country}: ${games} lượt game trong feed app mới`);
  }
  return { apps, errors };
}

// Lookup API nhận nhiều id một lần, nên lấy thể loại theo lô 100 app.
export async function fetchDetails(pending, cfg, log) {
  const out = {};
  const byCountry = {};
  for (const p of pending.slice(0, cfg.detailsPerRun)) {
    (byCountry[p.country || 'us'] ??= []).push(p.app_id);
  }
  for (const [country, ids] of Object.entries(byCountry)) {
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      for (const appId of batch) out[appId] = null;
      try {
        const url = `https://itunes.apple.com/lookup?id=${batch.join(',')}&country=${country}&entity=software&lang=en_us`;
        const json = await retry(() => getJson(url));
        for (const r of json.results ?? []) {
          const genres = (r.genres ?? []).filter((g) => g !== 'Games');
          out[String(r.trackId)] = {
            genre: genres[0] ?? r.primaryGenreName ?? null,
            released: r.releaseDate?.slice(0, 10) ?? null,
            updated: r.currentVersionReleaseDate?.slice(0, 10) ?? null,
            score: r.averageUserRating ?? null,
            ratings: r.userRatingCount ?? null,
            dev_id: r.artistId ? String(r.artistId) : null,
          };
        }
      } catch (e) {
        log(`chi tiết ${country} (${batch.length} app): LỖI ${e.message}`);
      }
      await sleep(cfg.delayMs);
    }
  }
  return out;
}

// Mã nhà phát hành trên App Store là artistId.
export const developerKey = (app) => app.dev_id || null;

// Mọi game của một nhà phát hành, kèm ngày phát hành.
export async function fetchDeveloperApps(devId, cfg, { country = 'us' } = {}) {
  const url = `https://itunes.apple.com/lookup?id=${devId}&entity=software&limit=200&country=${country}&lang=en_us`;
  const json = await retry(() => getJson(url));
  return (json.results ?? [])
    .filter((r) => r.wrapperType === 'software' && (r.genres ?? []).includes('Games'))
    .map((r) => ({
      app_id: String(r.trackId),
      name: r.trackName ?? '',
      developer: r.artistName ?? '',
      dev_id: String(devId),
      icon: r.artworkUrl100 ?? '',
      url: `https://apps.apple.com/${country}/app/id${r.trackId}`,
      bundle_id: r.bundleId ?? null,
      genre: (r.genres ?? []).find((g) => g !== 'Games') ?? null,
      released: r.releaseDate?.slice(0, 10) ?? null,
      updated: r.currentVersionReleaseDate?.slice(0, 10) ?? null,
      score: r.averageUserRating ?? null,
      ratings: r.userRatingCount ?? null,
      price: r.price ?? 0,
      country,
    }));
}
