// Dò game vừa phát hành thẳng từ store, không chờ game vào bảng xếp hạng:
// App Store có feed "app mới phát hành", Google Play có trang game đang mở đặt trước.
// Game chưa từng thấy được ghi vào apps.json với via = "new" (đã phát hành) hoặc
// via = "prereg" (chưa phát hành: đặt trước, hoặc ngày phát hành còn ở tương lai).
import { addDays, isoDate } from './lib.js';

const RECENT_DAYS = 30; // feed đôi khi trả cả app cũ; phát hành lâu hơn mức này thì bỏ
// Các số thay đổi nhanh trong mấy ngày đầu: gặp lại game đã biết thì ghi đè bằng số mới.
const LIVE_FIELDS = ['installs', 'score', 'ratings', 'updated'];

// Game vừa lên store mà sau RECENT_DAYS ngày vẫn chưa vào bảng xếp hạng nào thì xoá khỏi
// apps.json, nếu không mỗi tháng file này thêm vài chục nghìn dòng. Trả về số game đã xoá.
export function pruneReleases(apps, date) {
  const cutoff = addDays(date, -RECENT_DAYS);
  let removed = 0;
  for (const [key, a] of Object.entries(apps)) {
    if (a.via !== 'new' || a.charted) continue;
    if ((isoDate(a.released) ?? a.first_seen ?? '') < cutoff && (a.first_seen ?? '') < cutoff) {
      delete apps[key];
      removed++;
    }
  }
  return removed;
}

// Trả về { found, upcoming, errors } hoặc null nếu không nguồn nào bật. Sửa trực tiếp `apps`.
export async function checkNewReleases({ config, apps, status, date, sources, only, countries }) {
  const states = (status.releases ??= {}); // trạng thái riêng của từng nguồn, lưu trong status.json
  const recentFrom = addDays(date, -RECENT_DAYS);
  const out = { found: 0, upcoming: 0, errors: [] };
  let ran = false;

  const removed = pruneReleases(apps, date);
  if (removed) console.log(`[releases] xoá ${removed} game lên store đã quá ${RECENT_DAYS} ngày mà chưa vào bảng nào`);

  for (const source of sources) {
    const sourceCfg = config.sources[source.id];
    if (!source.fetchNewReleases || !sourceCfg?.enabled || !sourceCfg.newReleases?.enabled) continue;
    if (only && !only.includes('releases') && !only.includes(source.id)) continue;
    const cfg = { delayMs: config.delayMs, ...sourceCfg };
    if (countries) {
      const list = (cfg.newReleases.countries ?? cfg.countries).filter((c) => countries.includes(c));
      cfg.newReleases = { ...cfg.newReleases, countries: list };
    }
    const log = (msg) => console.log(`[releases/${source.id}] ${msg}`);
    ran = true;

    try {
      const known = (appId) => Boolean(apps[`${source.id}:${appId}`]);
      const res = await source.fetchNewReleases(cfg, log, { known, date, state: (states[source.id] ??= {}) });
      out.errors.push(...res.errors.map((e) => `${source.id} ${e}`));

      const fresh = Object.entries(res.apps).filter(([appId, info]) => {
        const old = apps[`${source.id}:${appId}`];
        if (old?.via === 'new') {
          for (const f of LIVE_FIELDS) if (info[f] !== null && info[f] !== undefined && info[f] !== '') old[f] = info[f];
        }
        if (known(appId)) return false;
        const released = isoDate(info.released);
        return !released || released >= recentFrom;
      });

      // Nguồn nào chưa kèm thể loại (App Store) thì tra thêm theo lô.
      const need = fresh.filter(([, info]) => !info.genre).map(([appId, info]) => ({ app_id: appId, country: info.country }));
      let details = {};
      if (need.length && source.fetchDetails) {
        try {
          details = await source.fetchDetails(need, { ...cfg, detailsPerRun: need.length }, log);
        } catch (e) {
          log(`lấy chi tiết: LỖI ${e.message}`);
        }
      }

      for (const [appId, raw] of fresh) {
        const d = details[appId];
        const { prereg, ...info } = { ...raw, ...Object.fromEntries(Object.entries(d ?? {}).filter(([, v]) => v !== null)) };
        const released = isoDate(info.released);
        const upcoming = Boolean(prereg) || Boolean(released && released > date);
        const clean = Object.fromEntries(Object.entries(info).filter(([, v]) => v !== null && v !== ''));
        apps[`${source.id}:${appId}`] = {
          first_seen: date,
          via: upcoming ? 'prereg' : 'new',
          ...clean,
          ...(d || info.genre ? { details_at: date } : {}),
        };
        if (upcoming) out.upcoming++;
        else out.found++;
      }
      log(`${fresh.length} game chưa từng thấy`);
    } catch (e) {
      out.errors.push(`${source.id}: ${e.message}`);
      log(`LỖI ${e.stack ?? e.message}`);
    }
  }

  if (!ran) return null;
  console.log(`[releases] ${out.found} game vừa phát hành, ${out.upcoming} game sắp ra mắt, ${out.errors.length} lỗi`);
  return out;
}
