// Nguồn Google Play: bảng xếp hạng game theo quốc gia.
import gplay from 'google-play-scraper';
import { sleep, retry } from '../lib.js';

export const id = 'gplay';

const COLLECTION = {
  free: gplay.collection.TOP_FREE,
  paid: gplay.collection.TOP_PAID,
  grossing: gplay.collection.GROSSING,
};

export async function fetchCharts(cfg, log) {
  const rows = [];
  const apps = {};
  const errors = [];
  for (const country of cfg.countries) {
    for (const chart of cfg.charts) {
      try {
        const list = await retry(() =>
          gplay.list({
            category: gplay.category.GAME,
            collection: COLLECTION[chart],
            country,
            lang: cfg.lang,
            num: cfg.limit,
          })
        );
        if (!list.length) throw new Error('bảng rỗng');
        list.forEach((a, i) => {
          rows.push({ country, chart, rank: i + 1, app_id: a.appId });
          apps[a.appId] ??= {
            name: a.title,
            developer: a.developer,
            icon: a.icon,
            url: `https://play.google.com/store/apps/details?id=${a.appId}`,
            score: a.score ?? null,
            price: a.free ? 0 : a.price ?? null,
            currency: a.free ? null : a.currency ?? null,
            country,
          };
        });
        log(`${country}/${chart}: ${list.length} game`);
      } catch (e) {
        errors.push(`${country}/${chart}: ${e.message}`);
        log(`${country}/${chart}: LỖI ${e.message}`);
      }
      await sleep(cfg.delayMs);
    }
  }
  return { rows, apps, errors };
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
      };
    } catch (e) {
      out[app_id] = null;
      log(`chi tiết ${app_id}: LỖI ${e.message}`);
    }
    await sleep(cfg.detailsDelayMs);
  }
  return out;
}
