// 第42弾：オフライン対応（サービスワーカー）。ライブラリなし。
// ・一度ネットにつないで開けば、ゲームに要るファイルを端末に保存し、次からは通信なしでも起動して遊べる。
// ・ページ本体（index.html）は「ネット優先」：つながれば最新を取りに行き、だめなら（または3秒待っても来なければ）保存した版。
// ・ほかのファイルは「保存優先」：URL に ?v= が付いているので、版を上げれば新しい URL として取り直す。
//   取り直したら、同じファイルの古い版は消す（保存がふくらまないように）。オフラインで版が合わないときは、ある版で代用する。
// ・何を保存するかは app.js が送ってくる（warmOffline。ページが実際に使う URL をそのまま集めるので、ここに一覧は持たない）。
// ・GA4 などほかのサイトへの通信には手を出さない（オフラインなら送れないだけで、遊ぶのには影響しない）。
// ・保存のしくみ自体を変えたときだけ CACHE の名前を変える（ゲームの更新では変えなくてよい）。
const CACHE = 'chinchiro-v1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.add('./')).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('chinchiro-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const sameOrigin = url => new URL(url, self.location.href).origin === self.location.origin;
const pathOf = url => { const u = new URL(url, self.location.href); return u.origin + u.pathname; };

// 保存して、同じファイルの別の版（?v= ちがい）を消す
async function store(cache, req, res) {
  if (!res || !res.ok || res.type !== 'basic') return;
  const path = pathOf(req.url);
  const old = await cache.keys();
  await Promise.all(old.filter(k => k.url !== req.url && pathOf(k.url) === path).map(k => cache.delete(k)));
  await cache.put(req, res);
}

async function page(req) {
  const cache = await caches.open(CACHE);
  const net = fetch(req).then(async res => { await store(cache, new Request(pathOf(req.url)), res.clone()); return res; });
  net.catch(() => {}); // 先に保存の版を返したあとで失敗しても、エラーにしない
  const cached = () => cache.match(pathOf(req.url)).then(r => r || cache.match('./'));
  const timeout = new Promise(ok => setTimeout(ok, 3000)).then(cached);
  try {
    const res = await Promise.race([net, timeout]);
    if (res) return res;
    return await net; // 3秒たっても保存が無ければ、ネットを待ちつづける
  } catch (err) {
    const r = await cached();
    if (r) return r;
    throw err;
  }
}

async function file(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    await store(cache, req, res.clone());
    return res;
  } catch (err) {
    const any = await cache.match(req, { ignoreSearch: true }); // オフライン：版がちがっても、ある版で遊べるように
    if (any) return any;
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !sameOrigin(req.url)) return;
  if (req.headers.has('range')) return; // 動画・音声の部分読み込みはそのまま
  e.respondWith(req.mode === 'navigate' ? page(req) : file(req));
});

// app.js から「このページで使うファイル」の一覧が届いたら、まだ無いものを保存する
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type !== 'warm' || !Array.isArray(d.urls)) return;
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const u of d.urls) {
      if (!sameOrigin(u)) continue;
      const req = new Request(new URL(u, self.location.href).href);
      if (await cache.match(req)) continue;
      try { await store(cache, req, await fetch(req)); } catch (err) { /* 届かなければ次の機会に */ }
    }
    if (e.source) e.source.postMessage({ type: 'warm-done' });
  })());
});
