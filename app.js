/*
 * app.js — 画面・ゲームの流れ・カメラ・読み取り結果の表示
 * ルールの計算は rules.js、画像解析は vision.js
 */
(function () {
  'use strict';
  const { MAX_HP, DICE, calcDamage, formula, SUMMON } = window.DiceRules;
  const { VISION, analyze, coverCrop, Vote, Stabilizer } = window.DiceVision;

  const INTERVAL = 300;          // 判定の間隔(ms)
  const SHOT_WIDTH = 1280;       // タップ読み取り（静止画）の最大処理幅
  const SHOT_FRAMES = 3;         // タップした1枚＋直後の2枚で多数決
  const SHOT_GAP = 110;          // その間隔(ms)
  const TAP_HINT_AFTER = 1500;   // 「？」がこれだけ続いたら「タップしてみて」を出す(ms)
  const vote = new Vote(5, 3);   // 直近5回のうち3回以上同じなら確定
  const stab = new Stabilizer(); // オレンジ「？」でも目の数が0.5秒変わらなければ緑に昇格（フォールバック）
  const NAMES = ['あなた', '相手'];
  const ICON = ['🔵', '🔴'];
  const BIG_RATIO = 1.25;        // 「大きいサイコロ×2」：いちばん大きいサイコロが、いちばん小さいもののこれ以上（1辺の長さ）なら2倍にする
  const FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const $ = id => document.getElementById(id);

  /* ---------- GA4 ---------- */
  function track(name, params) {
    console.log('[GA4]', name, JSON.stringify(params));
    try { window.gtag('event', name, params); } catch (e) { /* GA が無くても遊べる */ }
  }

  /* ---------- 状態 ---------- */
  const game = { hp: [MAX_HP, MAX_HP], last: [null, null], turn: 0, turns: 0, busy: false, over: false };
  const opt = { big: false };   // 設定：大きいサイコロ×2
  let held = null;            // 目の数チップで決めている途中の読み取り（そのときの読み取りを止めて、「？」に数を入れていく）
  let stable = null;          // 多数決で確定した読み取り
  let confirmed = null;       // 確認中の読み取り（3個とも緑で確定した瞬間に固定。「合ってますか？」の対象）
  let rereads = 0;            // このターンで「読み取り直す」を押した回数
  let latest = null;          // 最新1回の読み取り
  let showDebug = true;
  let lockUntil = 0;          // 交代直後の誤タップ防止
  let still = null;           // タップ読み取りで止めた画像 { frames, idx, reading, shaky, hints }
  let shooting = false;
  let unknownSince = 0;       // ライブで「？」が続いている時間の起点
  let paused = false;         // 攻撃したら次のターン開始まで読み取りを止める（置かれたままの前のサイコロを拾わない）

  /* ---------- 画面切り替え ---------- */
  function show(id) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
    $('cutin').hidden = true;
    if (id === 'screen-battle') startCamera(); else stopCamera();
  }
  const openModal = id => { $(id).hidden = false; };
  const closeModal = id => { $(id).hidden = true; };

  function newGame() {
    Object.assign(game, { hp: [MAX_HP, MAX_HP], last: [null, null], turn: 0, turns: 0, busy: false, over: false });
    show('screen-battle');
    renderStatus();
    beginTurn();
    track('game_start', { players: 2, max_hp: MAX_HP });
  }

  // 読み取りの一時停止：カメラ自体は止めず（iPad で止める・つけ直すと重い）、映像を暗くして「読んでいない」と分かるようにし、
  // フレームの解析だけを止める。再開は次のターン開始（beginTurn）のときだけ
  function pauseReading() {
    paused = true;
    leaveStill();
    octx.clearRect(0, 0, overlay.width, overlay.height);
    $('stage-pause').hidden = false;
  }
  function resumeReading() {
    paused = false;
    $('stage-pause').hidden = true;
  }

  function beginTurn() {
    // まっさらな状態から読む：前のターンの候補・緑・オレンジ（多数決・安定昇格の追跡）をすべて消してから再開
    vote.reset(); stab.reset(); stable = null; latest = null; confirmed = null; rereads = 0; unknownSince = 0; held = null;
    leaveStill();
    octx.clearRect(0, 0, overlay.width, overlay.height);
    resumeReading();
    lockUntil = performance.now() + 1200;
    const t = game.turn;
    const el = $('turn');
    el.classList.toggle('foe', t === 1);
    el.innerHTML = `${ICON[t]} ${NAMES[t]}のターン：お椀でサイコロを${DICE}個振って映してね<br><small>役が出たらモンスター召喚！${opt.big ? '（大きいサイコロ×2 ルール）' : ''}</small>`;
    renderStatus();
    renderRead();
  }

  function renderStatus() {
    for (let i = 0; i < 2; i++) {
      const f = $('f-' + i), hp = game.hp[i], pct = Math.max(0, hp) / MAX_HP * 100;
      f.classList.toggle('active', i === game.turn && !game.over);
      f.querySelector('.hp').textContent = Math.max(0, hp);
      const fill = f.querySelector('.hpfill');
      fill.style.width = pct + '%';
      fill.style.background = pct > 50 ? 'var(--ok)' : pct > 20 ? '#facc15' : 'var(--foe)';
      f.querySelector('.last b').textContent = game.last[i] ? game.last[i].map(v => FACE[v]).join('') + ' ' + game.last[i].join('・') : '－';
    }
  }

  /* ---------- 読み取り結果の表示 ---------- */
  function judge(r) { // 攻撃できるか、できないならその理由
    if (!r) return { ok: false, reason: '読み取り中…（サイコロを映してね）', wait: true };
    const n = r.dice.length;
    if (r.unknown.length) return { ok: false, reason: r.unknown.some(u => u.multi) ? 'くっついて見える所があります（オレンジの「？×2」）' : r.unknown.some(u => u.edge) ? '画面のはしで切れているサイコロがあります' : '読めない目があります（オレンジの「？」）' };
    if (n === 0) return { ok: false, reason: 'サイコロが見つかりません' };
    if (n < DICE) return { ok: false, reason: `サイコロが${n}個しか読めていません（${DICE}個とも映してね）` };
    if (n > DICE) return { ok: false, reason: `サイコロが${n}個に見えます（${DICE}個だけ映してね）` };
    return { ok: true };
  }

  function renderRead() {
    const box = $('read'), main = $('read-main'), calc = $('read-calc'), hints = $('read-hints');
    box.classList.remove('confirm');
    if (!camera.on) {
      box.classList.add('bad');
      main.textContent = camera.error ? 'カメラが使えません' : 'カメラを準備中…';
      calc.textContent = camera.error ? '「✏️ 目を入力」で手で入力して遊べます' : '';
      hints.hidden = true;
      $('btn-ok').disabled = true;
      $('btn-reread').disabled = true;
      $('btn-shot').disabled = true;
      $('btn-fix').textContent = camera.error ? '✏️ 目を入力' : '✏️ 目を直す';
      return;
    }
    $('btn-fix').textContent = '✏️ 目を直す';
    $('btn-reread').disabled = game.busy || game.over;
    $('btn-shot').disabled = game.busy || game.over || shooting;
    $('hint-tap').hidden = true;
    if (confirmed) {
      // 確認状態：読み取った目を大きく出して「合ってますか？」
      const read = confirmed.dice.map(d => d.value), res = calcDamage(read, bigIndex(confirmed.dice));
      const promoted = confirmed.dice.some(d => d.promoted);
      box.classList.remove('bad'); box.classList.add('confirm');
      main.innerHTML = `<span class="ask-dice">${confirmed.dice.map((d, i) => FACE[d.value] + d.value + (i === res.big ? '<sup class="big">×2</sup>' : '') + (d.promoted ? '<sup class="pm" title="目の数が安定したので確定">⏱</sup>' : '') + (d.manual ? '<sup class="pm" title="目の数ボタンで決めた">👆</sup>' : '')).join(' と ')}</span><span class="ask">合ってますか？</span>`;
      calc.innerHTML = '';
      calc.textContent = formula(res);
      if (promoted) calc.insertAdjacentHTML('beforeend', '<span class="pm-note">　⏱＝目の数で判定（並びは未確認）</span>');
      hints.hidden = true;
      $('btn-ok').disabled = game.busy || game.over;
      $('chips').hidden = true;
      return;
    }
    // 読み取り中：2個とも緑で確定するまで攻撃できない（「？」や個数違いは理由とヒントを表示）
    const cur = held ? held.reading : still ? still.reading : stable;
    const j = still && !cur ? { ok: false, reason: '📸 読み取り中…', wait: true } : judge(cur);
    const read = cur ? cur.dice.map(d => d.value) : [];
    const shown = read.map(v => FACE[v] + v).join('　') + (cur && cur.unknown.length ? '　？' : '');
    box.classList.add('bad');
    if (still && still.shaky) {
      main.textContent = '📸 ぶれたかもしれません';
      calc.textContent = 'カメラを止めて、もう一度タップ（または「📸 読み取る」）してね';
    } else {
      main.innerHTML = (still && cur ? '📸 ' : '') + (j.wait && rereads && !still ? '読み取り直し中…' : j.reason) + (shown ? `　<span class="dice">${shown}</span>` : '');
      calc.textContent = j.wait && rereads && !still ? 'カメラの角度や距離を少し変えると、読み直しやすくなります'
        : still && still.hints.length && cur && !j.ok ? `タップ ${still.hints.length}か所を手がかりに読みました` : '';
    }
    hints.hidden = !!j.wait && !(still && still.shaky);
    // 「？」が続くとき（止めた画像で「？」のときはすぐ）、タップのヒントも出す
    const unk = cur && cur.unknown.length > 0;
    $('hint-tap').hidden = !(unk && (still || (unknownSince && performance.now() - unknownSince > TAP_HINT_AFTER)));
    $('btn-ok').disabled = true;
    renderChips(cur);
  }

  /* ---------- 目の数チップ（近道） ---------- */
  // 「？」のグループごとに、数えた目の数（★）と1〜6のボタンを出す。押すとそのときの読み取りを止めて、その「？」をその目に決める。
  // 3個そろったら、いつもの「合ってますか？」へ（確認は省かない）
  let chipSrc = null, chipKey = '';
  function renderChips(cur) {
    const box = $('chips');
    const unk = cur && !game.busy && !game.over ? cur.unknown.filter(u => !u.multi) : [];
    chipSrc = cur;
    if (!unk.length || (cur.dice.length + cur.unknown.length !== DICE && !held)) { box.hidden = true; box.innerHTML = ''; chipKey = ''; return; }
    box.hidden = false;
    // 0.3秒ごとの読み取りのたびに作り直すと、押そうとしたボタンが入れ替わって押せないことがあるので、中身が変わったときだけ作り直す
    const key = unk.map(u => cur.unknown.indexOf(u) + ':' + u.pips.length).join(',');
    if (key === chipKey) return;
    chipKey = key;
    box.innerHTML = unk.map((u, k) => {
      const n = u.pips.length;
      return `<div class="chip-row"><span>？${'①②③'[cur.unknown.indexOf(u)]} の目は</span>` +
        [1, 2, 3, 4, 5, 6].map(v => `<button data-u="${cur.unknown.indexOf(u)}" data-v="${v}" class="${v === n ? 'guess' : ''}${v === 1 ? ' one' : ''}">${v}</button>`).join('') + '</div>';
    }).join('');
    for (const b of box.querySelectorAll('button')) b.onclick = () => pickChip(chipSrc, +b.dataset.u, +b.dataset.v);
  }
  function pickChip(cur, ui, v) {
    if (game.busy || game.over || !cur) return;
    const u = cur.unknown[ui]; if (!u) return;
    // そのときの読み取りを止めて（自動の多数決で書き換わらないように）、その「？」を目 v のサイコロにする
    const r = Object.assign({}, cur, { dice: cur.dice.concat([{ value: v, manual: true, pips: u.pips, box: u.box, center: [u.box[0] + u.box[2] / 2, u.box[1] + u.box[3] / 2], size: 0 }]),
      unknown: cur.unknown.filter((x, i) => i !== ui) });
    held = { reading: r };
    if (judge(r).ok) { confirmed = r; held = null; }
    renderRead();
  }

  // 大きいサイコロ×2：いちばん大きいサイコロの番号（オプションが切れているか、大きさがそろっていれば -1）
  function dieSize(d) { return d.size || (d.pips && d.pips.length ? 10.9 * median(d.pips.map(p => (p.red ? p.r / 2.6 : p.r))) : 0); }
  function median(a) { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; }
  function bigIndex(dice) {
    if (!opt.big) return -1;
    const sz = dice.map(dieSize);
    if (sz.some(s => !s)) return -1;
    const mx = Math.max(...sz), mn = Math.min(...sz);
    return mx >= BIG_RATIO * mn ? sz.indexOf(mx) : -1;
  }

  function reread() { // その場でカメラ読み取りに戻る（候補と多数決をリセット）
    if (game.busy || game.over || !camera.on) return;
    confirmed = null; stable = null; latest = null; unknownSince = 0; held = null;
    leaveStill();
    vote.reset(); stab.reset();
    rereads++;
    renderRead();
  }

  /* ---------- 攻撃 ---------- */
  function attack(dice, method, big) {
    if (game.busy || game.over) return;
    game.busy = true;
    pauseReading(); // 攻撃が始まったら次のターン開始まで読み取りを止める
    const t = game.turn, foe = 1 - t, res = calcDamage(dice, big);
    game.turns++;
    const chips = method === 'camera' && confirmed ? confirmed.dice.filter(d => d.manual).length : 0;
    track('dice_read', {
      player: t === 0 ? 'you' : 'opponent', method, turn: game.turns, dice_count: dice.length, dice: dice.join(','),
      die1: dice[0], die2: dice[1], die3: dice[2], sum: res.sum, yaku: res.yaku.id, yaku_mult: res.mult, bonus: res.bonus, big: res.big >= 0 ? 1 : 0, damage: res.damage, rereads,
      read_mode: method !== 'camera' ? method : chips ? 'chip' : still ? (still.hints.length ? 'tap_hint' : 'tap') : 'auto', taps: still ? still.hints.length : 0,
      promoted: method === 'camera' && confirmed ? confirmed.dice.filter(d => d.promoted).length : 0, chips,
      split: method === 'camera' && confirmed ? confirmed.dice.filter(d => d.split).length : 0
    });
    game.hp[foe] -= res.damage;
    game.last[t] = dice.slice();
    renderRead();

    const pop = $('f-' + foe).querySelector('.pop');
    pop.hidden = true; void pop.offsetWidth;
    pop.textContent = '-' + res.damage; pop.hidden = false;
    setTimeout(() => { pop.hidden = true; }, 1100);

    // 役が出たら召喚テキスト（モンスターの絵はまだない）。ピンゾロは超必殺技の特別なカットイン
    const sm = SUMMON[res.yaku.id], special = !!(sm && sm.text);
    if (special) {
      $('cutin-text').textContent = sm.title;
      $('cutin-sub').textContent = sm.text;
      const c = $('cutin'); c.hidden = true; c.className = 'cutin ' + res.yaku.id; void c.offsetWidth; c.hidden = false;
      setTimeout(() => { c.hidden = true; }, res.yaku.id === 'pinzoro' ? 2400 : 1600);
    }
    $('turn').innerHTML = `${ICON[t]} ${NAMES[t]}の攻撃！ ${formula(res)}` + (special ? `<br><small>${sm.text}</small>` : '');
    renderStatus();

    setTimeout(() => {
      game.busy = false;
      if (game.hp[foe] <= 0) return finish(t);
      game.turn = foe;
      beginTurn();
    }, res.yaku.id === 'pinzoro' ? 2700 : special ? 1900 : 1300);
  }

  function finish(winner) {
    game.over = true;
    track('battle_result', { result: winner === 0 ? 'win' : 'lose', winner: winner === 0 ? 'you' : 'opponent', turns: game.turns, hp_you: Math.max(0, game.hp[0]), hp_opponent: Math.max(0, game.hp[1]) });
    $('result-title').textContent = winner === 0 ? '🎉 あなたの勝ち！' : '🔴 相手の勝ち！';
    $('result-text').textContent = `${game.turns}ターンで決着　（あなた HP ${Math.max(0, game.hp[0])} ／ 相手 HP ${Math.max(0, game.hp[1])}）`;
    show('screen-result');
  }

  /* ---------- 目を直す／手で入力 ---------- */
  const fix = [null, null, null];
  let fixBig = -1;
  function openFix() {
    if (game.busy || game.over) return;
    const src = confirmed || (held && held.reading) || (still && still.reading) || stable || latest, read = src ? src.dice.map(d => d.value) : [];
    for (let i = 0; i < DICE; i++) fix[i] = read[i] || null;  // 読めた分は入れておく
    fixBig = src && src.dice.length === DICE ? bigIndex(src.dice) : -1;
    $('fix-big').hidden = !opt.big;
    for (const r of document.querySelectorAll('#fix-big input')) r.checked = +r.value === fixBig;
    $('fix-title').textContent = camera.on ? '目を直す' : '目を入力';
    renderFix();
    openModal('dlg-fix');
  }
  function renderFix() {
    for (const pick of document.querySelectorAll('.pick')) {
      const slot = +pick.dataset.slot;
      if (!pick.children.length) {
        for (let v = 1; v <= 6; v++) {
          const b = document.createElement('button');
          b.textContent = v; b.dataset.v = v; if (v === 1) b.className = 'one';
          b.setAttribute('aria-label', slot + 1 + '個目を' + v + 'にする');
          b.onclick = () => { fix[slot] = v; renderFix(); };
          pick.appendChild(b);
        }
      }
      for (const b of pick.children) b.classList.toggle('on', +b.dataset.v === fix[slot]);
    }
    const ok = fix.every(Boolean);
    $('fix-ok').disabled = !ok;
    $('fix-calc').textContent = ok ? formula(calcDamage(fix, opt.big ? fixBig : -1)) : `${DICE}個とも選んでね`;
  }

  /* ---------- カメラ ---------- */
  const camera = { on: false, error: null, stream: null, timer: 0, gen: 0 };
  const video = $('video'), overlay = $('overlay'), octx = overlay.getContext('2d');
  const proc = document.createElement('canvas'), pctx = proc.getContext('2d', { willReadFrequently: true });

  async function startCamera() {
    if (camera.stream) return;
    const gen = ++camera.gen;
    camera.error = null; camera.on = false;
    stageMsg('カメラを起動しています…');
    renderRead();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return cameraFail(location.protocol === 'http:' && location.hostname !== 'localhost'
        ? 'このページは https ではないため、カメラを使えません。' : 'このブラウザはカメラに対応していません。');
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
      if (gen !== camera.gen) { stream.getTracks().forEach(t => t.stop()); return; }
      camera.stream = stream;
      video.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => { stopCamera(); cameraFail('カメラが止まりました。メニューから再起動できます。'); });
      await video.play().catch(() => {});
      camera.on = true;
      stageMsg(null);
      renderRead();
      loop();
    } catch (e) {
      cameraFail(e && e.name === 'NotAllowedError' ? 'カメラの使用が許可されませんでした。' : 'カメラを起動できませんでした（' + (e && e.name || e) + '）。');
    }
  }
  function cameraFail(msg) {
    camera.on = false; camera.error = msg;
    stageMsg(msg + '\n「✏️ 目を入力」で手で入力して遊べます。');
    renderRead();
  }
  function stopCamera() {
    camera.gen++;
    clearTimeout(camera.timer);
    if (camera.stream) camera.stream.getTracks().forEach(t => t.stop());
    camera.stream = null; camera.on = false;
    video.srcObject = null;
    leaveStill();
    resumeReading(); // 画面を離れたら一時停止の幕も片付ける（次の対戦は beginTurn から）
    octx.clearRect(0, 0, overlay.width, overlay.height);
  }
  function stageMsg(text) {
    const m = $('stage-msg');
    m.hidden = !text;
    if (text) m.innerText = text;
  }

  // 約0.3秒ごとに判定
  function loop() {
    const gen = camera.gen;
    const t0 = performance.now();
    try { step(); } catch (e) { console.error(e); }
    if (gen !== camera.gen) return;
    camera.timer = setTimeout(loop, Math.max(30, INTERVAL - (performance.now() - t0)));
  }

  function step() {
    const vw = video.videoWidth, vh = video.videoHeight, bw = video.clientWidth, bh = video.clientHeight;
    if (paused || !vw || !vh || !bw || !bh || document.hidden || still || shooting) return; // 攻撃後の一時停止中・止めた画像を見ている間は休む
    // 画面に見えている範囲（cover で切り抜かれた部分）だけを解析する
    const c = coverCrop(vw, vh, bw, bh);
    const pw = Math.round(Math.min(VISION.PROC_WIDTH, c.sw)), ph = Math.round(pw * c.sh / c.sw);
    if (proc.width !== pw || proc.height !== ph) { proc.width = pw; proc.height = ph; }
    pctx.drawImage(video, c.sx, c.sy, c.sw, c.sh, 0, 0, pw, ph);
    const t0 = performance.now();
    const r = stab.apply(analyze(pctx.getImageData(0, 0, pw, ph)), t0); // 時刻は撮った瞬間（解析時間の長短で0.3秒の判定がぶれないように）
    r.ms = performance.now() - t0;
    latest = r;
    if (!confirmed && !held) { // 確認中・目の数チップで決めている途中は読み取り結果を固定（映像の上の表示だけ更新し続ける）
      const v = vote.push(r);
      stable = v ? v.reading : null;
      if (stable && judge(stable).ok && !game.busy && !game.over && !held) confirmed = stable; // 3個とも緑で確定した瞬間に確認状態へ
      if (stable && stable.unknown.length) { if (!unknownSince) unknownSince = performance.now(); } else unknownSince = 0;
    }
    draw(r, bw, bh);
    if (!game.busy && !game.over) renderRead();
  }

  /* ---------- デバッグ表示 ---------- */
  // 解析画像と表示枠は同じ範囲・同じ縦横比なので、座標は k 倍するだけで重なる
  // xf：解析画像の座標 → 表示枠の座標（CSS px）。ライブは切り抜きが枠と同じなので拡大だけ
  function draw(r, bw, bh, xf) {
    const dpr = window.devicePixelRatio || 1, W = Math.round(bw * dpr), H = Math.round(bh * dpr);
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    octx.clearRect(0, 0, W, H);
    xf = xf || { s: bw / r.width, ox: 0, oy: 0 };
    const k = xf.s * dpr, lw = Math.max(1.5, 2 * dpr);
    octx.setTransform(1, 0, 0, 1, xf.ox * dpr, xf.oy * dpr);  // 以下は (画像座標 × k) で描けば枠に重なる
    if (!showDebug) { drawTaps(k, dpr); octx.setTransform(1, 0, 0, 1, 0, 0); return; }
    const circle = (p, color, width) => {
      octx.beginPath(); octx.arc(p.x * k, p.y * k, Math.max(3, p.r * k + 2 * dpr), 0, Math.PI * 2);
      octx.strokeStyle = color; octx.lineWidth = width; octx.stroke();
    };
    for (const p of r.ignored) circle(p, 'rgba(170,176,186,.85)', lw);
    octx.font = `bold ${Math.round(18 * dpr)}px sans-serif`; octx.textBaseline = 'top';
    for (const d of r.dice) {
      if (d.promoted) { // 安定昇格：並びは確かめていないので点線の枠＋⏱の印
        const [x, y, w, h] = d.box;
        octx.setLineDash([8 * dpr, 6 * dpr]); octx.strokeStyle = '#2ee66b'; octx.lineWidth = lw; octx.strokeRect(x * k, y * k, w * k, h * k); octx.setLineDash([]);
        for (const p of d.pips) circle(p, '#2ee66b', lw * 1.4);
        label(d.value + '⏱', (x + w / 2) * k, y * k - 26 * dpr, '#2ee66b', dpr);
        continue;
      }
      octx.beginPath();
      d.quad.forEach((q, i) => (i ? octx.lineTo(q[0] * k, q[1] * k) : octx.moveTo(q[0] * k, q[1] * k)));
      octx.closePath(); octx.strokeStyle = '#2ee66b'; octx.lineWidth = lw; octx.stroke();
      for (const p of d.pips) circle(p, '#2ee66b', lw * 1.4);
      const top = d.quad.reduce((a, b) => (b[1] < a[1] ? b : a));
      label(String(d.value), top[0] * k, top[1] * k - 26 * dpr, '#2ee66b', dpr);
    }
    for (const u of r.unknown) {
      const [x, y, w, h] = u.box;
      octx.strokeStyle = '#ff9f1c'; octx.lineWidth = lw * 1.4; octx.strokeRect(x * k, y * k, w * k, h * k);
      for (const p of u.pips) circle(p, '#ff9f1c', lw);
      label(u.multi ? '？×2' : u.edge ? '？はし' : '？' + ('①②③'[r.unknown.indexOf(u)] || ''), (x + w / 2) * k, y * k - 26 * dpr, '#ff9f1c', dpr);
    }
    drawTaps(k, dpr);
    octx.setTransform(1, 0, 0, 1, 0, 0);
  }
  function drawTaps(k, dpr) { // タップした場所の印（①②）
    if (!still) return;
    still.hints.forEach((h, i) => {
      const x = h.x * k, y = h.y * k, rr = 16 * dpr;
      octx.lineWidth = 3 * dpr; octx.strokeStyle = '#36c5ff';
      octx.beginPath(); octx.arc(x, y, rr, 0, Math.PI * 2); octx.stroke();
      octx.beginPath(); octx.moveTo(x - rr * 1.6, y); octx.lineTo(x - rr * 0.5, y); octx.moveTo(x + rr * 0.5, y); octx.lineTo(x + rr * 1.6, y);
      octx.moveTo(x, y - rr * 1.6); octx.lineTo(x, y - rr * 0.5); octx.moveTo(x, y + rr * 0.5); octx.lineTo(x, y + rr * 1.6); octx.stroke();
      label('①②'[i], x, y + rr * 1.7, '#36c5ff', dpr);
    });
  }

  /* ---------- タップ読み取り（シャッター）と場所ヒント ---------- */
  function grab(maxW) { // 今のフレームのうち、画面に見えている範囲を切り出す
    const vw = video.videoWidth, vh = video.videoHeight, bw = video.clientWidth, bh = video.clientHeight;
    if (!vw || !vh || !bw || !bh) return null;
    const c = coverCrop(vw, vh, bw, bh);
    const pw = Math.round(Math.min(maxW, c.sw)), ph = Math.round(pw * c.sh / c.sw);
    if (proc.width !== pw || proc.height !== ph) { proc.width = pw; proc.height = ph; }
    pctx.drawImage(video, c.sx, c.sy, c.sw, c.sh, 0, 0, pw, ph);
    return pctx.getImageData(0, 0, pw, ph);
  }
  // 止めた画像を今の枠に「いっぱいに切り抜いて」置くときの変換（枠の大きさが変わっても、画像・枠表示・タップ位置がそろう）
  function stillXform() {
    const f = still.frames[0], bw = video.clientWidth, bh = video.clientHeight;
    const sc = Math.max(bw / f.width, bh / f.height);
    return { s: sc, ox: (bw - f.width * sc) / 2, oy: (bh - f.height * sc) / 2 };
  }
  const wait = ms => new Promise(res => setTimeout(res, ms));

  async function shutter(tapAt) { // tapAt: 画面内の割合 {fx, fy}（その場所をヒントにする）
    if (shooting || !camera.on || game.busy || game.over) return;
    shooting = true; confirmed = null; held = null;
    const frames = [];
    for (let i = 0; i < SHOT_FRAMES; i++) {
      const f = grab(SHOT_WIDTH);
      if (f && (!frames.length || (f.width === frames[0].width && f.height === frames[0].height))) frames.push(f);
      if (i < SHOT_FRAMES - 1) await wait(SHOT_GAP);
    }
    shooting = false;
    if (!frames.length || paused || game.busy || game.over) return;
    const w = frames[0].width, h = frames[0].height;
    still = { frames, idx: 0, reading: null, shaky: false, hints: tapAt ? [{ x: tapAt.fx * w, y: tapAt.fy * h }] : [] };
    showStill();
    renderRead();
    setTimeout(readStill, 0);                                // 「読み取り中」を先に描いてから解析
  }

  function readStill() { // 止めた数枚を（タップがあればヒントつきで）解析し、2枚以上一致した結果を採用
    if (!still) return;
    const rs = still.frames.map(f => analyze(f, { hints: still.hints }));
    const keys = rs.map(r => window.DiceVision.readingKey(r)), count = {};
    keys.forEach(k => { count[k] = (count[k] || 0) + 1; });
    const need = Math.min(2, rs.length);
    const winner = Object.keys(count).filter(k => count[k] >= need).sort((a, b) => count[b] - count[a])[0];
    still.idx = winner === undefined ? 0 : keys.indexOf(winner);
    still.reading = rs[still.idx];
    still.shaky = winner === undefined;
    showStill();
    if (!still.shaky && judge(still.reading).ok && !game.busy && !game.over) confirmed = still.reading; // 「合ってますか？」へ
    renderRead();
  }

  function showStill() { // 止めた画像を映像の上に重ねる（映像と同じ切り抜き・同じ大きさなので枠もずれない）
    const f = still.frames[still.idx], cv = $('still');
    cv.width = f.width; cv.height = f.height;
    cv.getContext('2d').putImageData(f, 0, 0);
    cv.hidden = false;
    $('still-tag').hidden = false;
    $('btn-clear-taps').hidden = !still.hints.length;
    redrawStill();
  }
  function redrawStill() {
    if (!still) return;
    const bw = video.clientWidth, bh = video.clientHeight, xf = stillXform(), f = still.frames[0], cv = $('still');
    Object.assign(cv.style, { left: xf.ox + 'px', top: xf.oy + 'px', width: f.width * xf.s + 'px', height: f.height * xf.s + 'px', right: 'auto', bottom: 'auto' });
    if (still.reading) draw(still.reading, bw, bh, xf);
    else { // まだ解析前：タップの印だけ
      const dpr = window.devicePixelRatio || 1;
      overlay.width = Math.round(bw * dpr); overlay.height = Math.round(bh * dpr);
      octx.clearRect(0, 0, overlay.width, overlay.height);
      octx.setTransform(1, 0, 0, 1, xf.ox * dpr, xf.oy * dpr);
      drawTaps(xf.s * dpr, dpr);
      octx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  function leaveStill() {
    still = null;
    $('still').hidden = true; $('still-tag').hidden = true; $('btn-clear-taps').hidden = true;
    octx.clearRect(0, 0, overlay.width, overlay.height);
  }

  function addTap(cx, cy) { // 止めた画像の上のタップ＝サイコロ1個の中心候補（3個まで。4回目は古い方と入れ替え）
    if (!still || !still.reading) return;
    const xf = stillXform();
    still.hints.push({ x: (cx - xf.ox) / xf.s, y: (cy - xf.oy) / xf.s });
    if (still.hints.length > DICE) still.hints.shift();
    held = null;
    still.reading = null; confirmed = null;
    showStill(); renderRead();
    setTimeout(readStill, 0);
  }

  // 映像エリアのタップ：ライブ中ならシャッター（「？」が続いていたらその場所をヒントに）、止めた画像なら場所ヒント
  $('stage').addEventListener('click', e => {
    if (e.target.closest('button') || !camera.on || paused || game.busy || game.over) return;
    const rect = video.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width, fy = (e.clientY - rect.top) / rect.height;
    if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return;
    if (still) return addTap(e.clientX - rect.left, e.clientY - rect.top);
    shutter($('hint-tap').hidden ? null : { fx, fy });
  });
  // 枠の大きさが変わったら（下の欄の高さが変わった・回転した）止めた画像と枠表示を置き直す
  new ResizeObserver(() => redrawStill()).observe($('stage'));
  function label(text, x, y, color, dpr) {
    const w = octx.measureText(text).width + 12 * dpr;
    octx.fillStyle = 'rgba(0,0,0,.65)'; octx.fillRect(x - w / 2, y, w, 24 * dpr);
    octx.fillStyle = color; octx.textAlign = 'center'; octx.fillText(text, x, y + 3 * dpr);
  }

  /* ---------- ボタン ---------- */
  $('btn-start').onclick = newGame;
  $('btn-again').onclick = newGame;
  $('btn-top').onclick = () => show('screen-start');
  $('btn-howto').onclick = () => openModal('dlg-howto');
  $('howto-close').onclick = () => closeModal('dlg-howto');
  $('btn-ok').onclick = () => {
    if (performance.now() < lockUntil) return;
    if (confirmed) attack(confirmed.dice.map(d => d.value), 'camera', bigIndex(confirmed.dice));
  };
  $('btn-reread').onclick = reread;
  $('btn-shot').onclick = () => { leaveStill(); shutter(null); };
  $('btn-clear-taps').onclick = () => {
    if (!still) return;
    still.hints = []; still.reading = null; confirmed = null;
    showStill(); renderRead(); setTimeout(readStill, 0);
  };
  $('btn-fix').onclick = openFix;
  $('fix-cancel').onclick = () => closeModal('dlg-fix');
  for (const r of document.querySelectorAll('#fix-big input')) r.onchange = () => { fixBig = +r.value; renderFix(); };
  // 設定：大きいサイコロ×2（スタート画面とメニューの両方。端末に覚えておく）
  try { opt.big = localStorage.getItem('chinchiro.big') === '1'; } catch (e) { /* 保存できない環境 */ }
  const setBig = on => { opt.big = on; $('opt-big').checked = on; $('menu-big').checked = on; try { localStorage.setItem('chinchiro.big', on ? '1' : '0'); } catch (e) { /* 無視 */ } if (!$('screen-battle').hidden) { renderRead(); } };
  setBig(opt.big);
  $('opt-big').onchange = e => setBig(e.target.checked);
  $('menu-big').onchange = e => setBig(e.target.checked);
  $('fix-ok').onclick = () => {
    if (!fix.every(Boolean)) return;
    const read = confirmed ? confirmed.dice.map(d => d.value).sort().join() : null;
    closeModal('dlg-fix');
    attack(fix.slice(), !camera.on ? 'manual' : read === fix.slice().sort().join() ? 'camera' : 'edited', opt.big ? fixBig : -1);
  };
  $('btn-debug').onclick = () => {
    showDebug = !showDebug;
    $('btn-debug').textContent = '表示:' + (showDebug ? 'ON' : 'OFF');
    if (!showDebug) octx.clearRect(0, 0, overlay.width, overlay.height);
  };
  $('btn-menu').onclick = () => openModal('dlg-menu');
  $('menu-close').onclick = () => closeModal('dlg-menu');
  $('menu-howto').onclick = () => { closeModal('dlg-menu'); openModal('dlg-howto'); };
  $('menu-camera').onclick = () => { closeModal('dlg-menu'); stopCamera(); startCamera(); };
  $('menu-quit').onclick = () => { closeModal('dlg-menu'); show('screen-start'); };

  // ホーム画面に戻ってから復帰したとき、iOS はカメラを止めることがあるので取り直す
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || $('screen-battle').hidden) return;
    const track = camera.stream && camera.stream.getVideoTracks()[0];
    if (!track || track.readyState === 'ended') { stopCamera(); startCamera(); }
  });

  // 初期状態：スタート画面だけ。演出やダイアログは hidden から始める
  show('screen-start');
})();
