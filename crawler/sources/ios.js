// Nguồn Apple App Store: feed RSS cũ của iTunes (genre 6014 = Games).
// Feed mới (rss.marketingtools.apple.com) không có top grossing nên phải dùng feed này.
import { sleep, retry } from '../lib.js';

export const id = 'ios';

const FEED = {
  free: 'topfreeapplications',
  paid: 'toppaidapplications',
  grossing: 'topgrossingapplications',
};

const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; personal-chart-reader)' };

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchCharts(cfg, log) {
  const rows = [];
  const apps = {};
  const errors = [];
  for (const country of cfg.countries) {
    for (const chart of cfg.charts) {
      try {
        const url = `https://itunes.apple.com/${country}/rss/${FEED[chart]}/limit=${cfg.limit}/genre=6014/json`;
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
  }
  return { rows, apps, errors };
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
