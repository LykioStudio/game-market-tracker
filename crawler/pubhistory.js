// Lịch sử của từng nhà phát hành cho tab "Nhà phát hành": lúc cao nhất có bao nhiêu game trên
// bảng, và những game từng lên bảng nay đã rớt. Tính từ TOÀN BỘ snapshot, không giới hạn số ngày.
import { readSnapshot } from './lib.js';

// Trả về { since, apps, countries }:
// - countries[nước][nhà phát hành] = [số game cao nhất trong một ngày, ngày đạt, game đã rớt],
//   mỗi game đã rớt là [id, ngày cuối thấy trên bảng, hạng tốt nhất từng đạt, bảng của hạng đó].
// - apps[id] = [tên, thể loại, icon, link], chỉ cho game đã rớt mà `known` không có sẵn.
export function publisherHistory({ store, date, allDates, snaps, apps, known }) {
  const countries = new Map(); // nước -> Map(nhà phát hành -> { peak, peakDate, games })
  for (const d of allDates) {
    if (d > date) continue;
    const today = new Map(); // "nước|nhà phát hành" -> { p, ids }
    for (const r of snaps.get(d) ?? readSnapshot(d, store) ?? []) {
      const dev = apps[`${store}:${r.app_id}`]?.developer;
      if (!dev) continue;
      const devs = countries.get(r.country) ?? countries.set(r.country, new Map()).get(r.country);
      const p = devs.get(dev) ?? devs.set(dev, { peak: 0, peakDate: '', games: new Map() }).get(dev);
      const key = `${r.country}|${dev}`;
      (today.get(key) ?? today.set(key, { p, ids: new Set() }).get(key)).ids.add(r.app_id);
      const g = p.games.get(r.app_id);
      if (!g) p.games.set(r.app_id, { last: d, rank: r.rank, chart: r.chart });
      else {
        g.last = d;
        if (r.rank < g.rank) Object.assign(g, { rank: r.rank, chart: r.chart });
      }
    }
    for (const { p, ids } of today.values()) {
      if (ids.size > p.peak) Object.assign(p, { peak: ids.size, peakDate: d });
    }
  }

  const out = { since: allDates[0], apps: {}, countries: {} };
  for (const [country, devs] of countries) {
    const list = (out.countries[country] = {});
    for (const [dev, p] of devs) {
      const dropped = [...p.games].filter(([, g]) => g.last < date);
      list[dev] = [p.peak, p.peakDate, dropped.map(([id, g]) => [id, g.last, g.rank, g.chart])];
      for (const [id] of dropped) {
        if (known(id) || out.apps[id]) continue;
        const a = apps[`${store}:${id}`];
        out.apps[id] = [a.name ?? id, a.genre ?? '', a.icon ?? '', store === 'gplay' ? '' : a.url ?? ''];
      }
    }
  }
  return out;
}
