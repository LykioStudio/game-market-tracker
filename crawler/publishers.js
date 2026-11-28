// Theo dõi game mới của nhà phát hành: mỗi ngày xem lại danh sách game của từng nhà phát hành
// đang theo dõi, game nào chưa từng thấy thì ghi vào apps.json với via = "dev", kể cả khi
// game đó chưa vào bảng xếp hạng nào.
// Danh sách game đã biết của từng nhà phát hành nằm ở data/publishers.json.
import path from 'node:path';
import { DATA, addDays, isoDate, readJson, writeJsonLines, readSnapshot, sleep } from './lib.js';

const FILE = path.join(DATA, 'publishers.json');
const RECENT_DAYS = 60; // game phát hành lâu hơn mức này thì không coi là game mới
const DETAILS_PER_PUBLISHER = 10;

// Chọn nhà phát hành cần xem ở lượt này: danh sách tự nhập trong config (follow) trước,
// rồi tới các nhà phát hành có nhiều game trên bảng nhất. Mỗi nhà phát hành một lần mỗi ngày.
function pick({ source, pc, apps, date, checked }) {
  const prefix = source.id + ':';
  const byName = new Map(); // tên viết thường -> mã
  const nameOf = new Map(); // mã -> tên
  const altOf = new Map(); // mã -> mã dự phòng (dev_id lấy từ trang chi tiết)
  const homes = new Map(); // mã -> { nước: số game }, để tra ở nước nhà phát hành có nhiều game nhất
  for (const [key, a] of Object.entries(apps)) {
    if (!key.startsWith(prefix) || !a.developer) continue;
    const k = source.developerKey(a);
    if (!k) continue;
    byName.set(a.developer.toLowerCase(), k);
    nameOf.set(k, a.developer);
    if (a.dev_id && a.dev_id !== k) altOf.set(k, a.dev_id);
    const h = homes.get(k) ?? homes.set(k, {}).get(k);
    h[a.country ?? 'us'] = (h[a.country ?? 'us'] ?? 0) + 1;
  }

  const followed = [];
  for (const name of pc.follow ?? []) {
    const k = byName.get(String(name).toLowerCase());
    if (k) followed.push(k);
  }

  const rows = [
    ...(readSnapshot(date, source.id) ?? []),
    ...(readSnapshot(date, `${source.id}-genre`) ?? []),
  ];
  const games = new Map(); // mã -> Set game đang có trên bảng
  for (const r of rows) {
    const a = apps[prefix + r.app_id];
    const k = a && source.developerKey(a);
    if (k) (games.get(k) ?? games.set(k, new Set()).get(k)).add(r.app_id);
  }
  const auto = [...games.entries()]
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
    .slice(0, pc.auto ?? 0)
    .map(([k]) => k);

  const selected = [...new Set([...followed, ...auto])];
  const order = new Map(selected.map((k, i) => [k, i]));
  const last = (k) => checked[prefix + k] ?? '';
  return selected
    .filter((k) => last(k) !== date)
    .sort((a, b) => last(a).localeCompare(last(b)) || order.get(a) - order.get(b))
    .slice(0, pc.perRun ?? 20)
    .map((k) => ({
      key: k,
      name: nameOf.get(k) ?? k,
      alt: altOf.get(k),
      country: Object.entries(homes.get(k) ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'us',
    }));
}

// Trả về { checked, errors, found: [tên game] }. Sửa trực tiếp `apps` và `status`.
export async function checkPublishers({ config, apps, status, date, sources }) {
  const pc = config.publishers;
  if (!pc?.enabled) return null;
  const state = readJson(FILE, {});
  const checked = (status.publishers ??= {});
  const recentFrom = addDays(date, -RECENT_DAYS);
  const out = { checked: 0, errors: 0, found: [] };
  let dirty = false;

  for (const source of sources) {
    const sourceCfg = config.sources[source.id];
    if (!source.fetchDeveloperApps || !sourceCfg?.enabled) continue;
    const cfg = { delayMs: config.delayMs, ...sourceCfg };
    const log = (msg) => console.log(`[publishers/${source.id}] ${msg}`);

    for (const { key, name, alt, country } of pick({ source, pc, apps, date, checked })) {
      const stateKey = `${source.id}:${key}`;
      const prev = state[stateKey];
      let list;
      try {
        list = await source.fetchDeveloperApps(key, cfg, { alt, country });
      } catch (e) {
        // Vẫn đánh dấu đã xem hôm nay, để nhà phát hành lỗi không chiếm chỗ ở mọi lượt chạy.
        checked[stateKey] = date;
        out.errors++;
        log(`${name}: LỖI ${e.message}`);
        await sleep(cfg.delayMs);
        continue;
      }
      out.checked++;
      checked[stateKey] = date;

      const known = new Set(prev?.apps ?? []);
      // Lần xem đầu tiên chưa có gì để so: chỉ nhận game có ngày phát hành gần đây (iOS có sẵn ngày).
      // Từ lần sau: game chưa từng có trong danh sách là ứng viên game mới.
      let fresh = list.filter((a) => !known.has(a.app_id) && !apps[`${source.id}:${a.app_id}`]);
      if (!prev) fresh = fresh.filter((a) => a.released);

      // Google Play không trả ngày phát hành trong danh sách: gọi thêm chi tiết cho ứng viên.
      const needDetails = fresh.filter((a) => !a.released).slice(0, DETAILS_PER_PUBLISHER).map((a) => ({ ...a, country }));
      const details = needDetails.length ? await source.fetchDetails(needDetails, cfg, log) : {};

      for (const a of fresh) {
        const d = details[a.app_id];
        if (!a.released && !d) continue; // không lấy được chi tiết: bỏ qua, không đoán
        if (d?.non_game) continue;
        const info = { ...a, ...Object.fromEntries(Object.entries(d ?? {}).filter(([, v]) => v !== null)) };
        const released = isoDate(info.released);
        // Game đã ra từ lâu (danh sách của store đổi thứ tự, hoặc game cũ mới mở thêm nước) thì bỏ.
        if (released && released < recentFrom) continue;
        const { app_id, ...rest } = info;
        const clean = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null && v !== ''));
        apps[`${source.id}:${app_id}`] = { first_seen: date, via: 'dev', ...clean, details_at: date };
        out.found.push(info.name);
        log(`${name}: game mới "${info.name}"`);
      }

      const ids = [...new Set([...known, ...list.map((a) => a.app_id)])].sort();
      if (!prev || ids.length !== known.size) {
        state[stateKey] = { name, apps: ids };
        dirty = true;
      }
      await sleep(cfg.delayMs);
    }
  }

  if (dirty) writeJsonLines(FILE, state);
  console.log(`[publishers] đã xem ${out.checked} nhà phát hành, ${out.found.length} game mới, ${out.errors} lỗi`);
  return out;
}
