// Ghép cùng một game giữa các store. Thứ tự tin cậy:
// 1. package name Android (Google Play, TapTap, Huawei) và mã App Store (iOS, TapTap);
// 2. tên + nhà phát hành giống nhau (Google Play và iOS);
// 3. file data/matches.json do người dùng tự ghép cho trường hợp máy không nhận ra.
import path from 'node:path';
import { DATA, readJson } from './lib.js';

// Hậu tố mà bản trên kho khác hay gắn thêm vào package name.
const PACKAGE_SUFFIX = /\.(huawei|hms|hw|flexion|appgallery|taptap|tap)$/;
const COMPANY_WORDS = /\b(inc|ltd|llc|limited|corp|corporation|co|gmbh|pte|sa|srl|bv|ab|oy|kk|games?|studios?|entertainment|interactive|mobile)\b/g;

const norm = (s) => (s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');
const normDev = (s) => norm((s ?? '').toLowerCase().replace(/[.,]/g, ' ').replace(COMPANY_WORDS, ' '));

function keysOf(store, appId, a) {
  const keys = [];
  const pkg = (p) => {
    if (!p) return;
    const v = p.toLowerCase();
    keys.push('pkg:' + v, 'pkg:' + v.replace(PACKAGE_SUFFIX, ''));
  };
  if (store === 'gplay') pkg(appId);
  else pkg(a.bundle_id);
  if (store === 'ios') keys.push('ios:' + appId);
  if (a.itunes_id) keys.push('ios:' + a.itunes_id);
  if (store === 'gplay' || store === 'ios') {
    const n = norm(a.name);
    const d = normDev(a.developer);
    // Tên quá ngắn hoặc thiếu nhà phát hành thì dễ ghép nhầm, bỏ qua.
    if (n.length >= 4 && d.length >= 3) keys.push(`nd:${n}|${d}`);
  }
  return keys;
}

// Trả về hàm groupOf("store:id") -> mảng các "store:id" cùng game (kể cả chính nó).
export function buildMatches(apps) {
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => {
    for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x);
    parent.set(find(a), find(b));
  };

  for (const [key, a] of Object.entries(apps)) {
    const cut = key.indexOf(':');
    for (const k of keysOf(key.slice(0, cut), key.slice(cut + 1), a)) union(key, 'k|' + k);
  }
  const manual = readJson(path.join(DATA, 'matches.json'), { groups: [] });
  for (const group of manual.groups ?? []) {
    for (const member of group.slice(1)) union(group[0], member);
  }

  const groups = new Map();
  for (const key of Object.keys(apps)) {
    if (!parent.has(key)) continue;
    const root = find(key);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(key);
  }
  // Luôn trả về cùng một mảng cho cùng một nhóm, để dùng được làm khóa của Map.
  const single = new Map();
  return (key) =>
    parent.has(key) ? groups.get(find(key)) : single.get(key) ?? single.set(key, [key]).get(key);
}
