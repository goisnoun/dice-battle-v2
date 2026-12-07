/*
 * app.js — 画面・ゲームの流れ・カメラ・読み取り結果の表示
 * ルールの計算は rules.js、画像解析は vision.js
 */
(function () {
  'use strict';
  const { MAX_HP, calcDamage, formula } = window.DiceRules;
  const { VISION, analyze, coverCrop, Vote } = window.DiceVision;

  const INTERVAL = 300;          // 判定の間隔(ms)
  const vote = new Vote(5, 3);   // 直近5回のうち3回以上同じなら確定
  const NAMES = ['あなた', '敵'];
  const FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const $ = id => document.getElementById(id);

  /* ---------- GA4 ---------- */
  function track(name, params) {
    console.log('[GA4]', name, JSON.stringify(params));
    try { window.gtag('event', name, params); } catch (e) { /* GA が無くても遊べる */ }
  }

  /* ---------- 状態 ---------- */
  const game = { hp: [MAX_HP, MAX_HP], last: [null, null], turn: 0, turns: 0, busy: false, over: false };
  let stable = null;          // 多数決で確定した読み取り
  let confirmed = null;       // 確認中の読み取り（2個とも緑で確定した瞬間に固定。「合ってますか？」の対象）
  let rereads = 0;            // このターンで「読み取り直す」を押した回数
  let latest = null;          // 最新1回の読み取り
  let showDebug = true;
  let lockUntil = 0;          // 交代直後の誤タップ防止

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

  function beginTurn() {
    vote.reset(); stable = null; latest = null; confirmed = null; rereads = 0;
    lockUntil = performance.now() + 1200;
    const t = game.turn, prev = game.last[1 - t];
    const el = $('turn');
    el.classList.toggle('foe', t === 1);
    el.innerHTML = `${t === 0 ? '🧑' : '👹'} ${NAMES[t]}のターン：サイコロを2個振って映してね<br><small>` +
      (prev ? `相手の前の目 <b>${prev.map(v => FACE[v] + v).join(' ')}</b> → どれかが出たらリンク×2` : '最初のターンはリンクなし（×1）') + '</small>';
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
    if (r.unknown.length) return { ok: false, reason: '読めない目があります（オレンジの「？」）' };
    if (n === 0) return { ok: false, reason: 'サイコロが見つかりません' };
    if (n === 1) return { ok: false, reason: 'サイコロが1個しか読めていません' };
    if (n > 2) return { ok: false, reason: `サイコロが${n}個に見えます（2個だけ映してね）` };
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
      $('btn-fix').textContent = camera.error ? '✏️ 目を入力' : '✏️ 目を直す';
      return;
    }
    $('btn-fix').textContent = '✏️ 目を直す';
    $('btn-reread').disabled = game.busy || game.over;
    if (confirmed) {
      // 確認状態：読み取った目を大きく出して「合ってますか？」
      const read = confirmed.dice.map(d => d.value), res = calcDamage(read, game.last[1 - game.turn]);
      box.classList.remove('bad'); box.classList.add('confirm');
      main.innerHTML = `<span class="ask-dice">${read.map(v => FACE[v] + v).join(' と ')}</span><span class="ask">合ってますか？</span>`;
      calc.textContent = formula(res) + (res.same ? '　揃い目！' : '') + (res.linked ? '　リンク！' : '');
      hints.hidden = true;
      $('btn-ok').disabled = game.busy || game.over;
      return;
    }
    // 読み取り中：2個とも緑で確定するまで攻撃できない（「？」や個数違いは理由とヒントを表示）
    const j = judge(stable);
    const read = stable ? stable.dice.map(d => d.value) : [];
    const shown = read.map(v => FACE[v] + v).join('　') + (stable && stable.unknown.length ? '　？' : '');
    box.classList.add('bad');
    main.innerHTML = (j.wait && rereads ? '読み取り直し中…' : j.reason) + (shown ? `　<span class="dice">${shown}</span>` : '');
    calc.textContent = j.wait && rereads ? 'カメラの角度や距離を少し変えると、読み直しやすくなります' : '';
    hints.hidden = !!j.wait;
    $('btn-ok').disabled = true;
  }

  function reread() { // その場でカメラ読み取りに戻る（候補と多数決をリセット）
    if (game.busy || game.over || !camera.on) return;
    confirmed = null; stable = null; latest = null;
    vote.reset();
    rereads++;
    renderRead();
  }

  /* ---------- 攻撃 ---------- */
  function attack(dice, method) {
    if (game.busy || game.over) return;
    game.busy = true;
    const t = game.turn, foe = 1 - t, res = calcDamage(dice, game.last[foe]);
    game.turns++;
    track('dice_read', {
      player: t === 0 ? 'you' : 'enemy', method, turn: game.turns, dice: dice.join(','),
      die1: dice[0], die2: dice[1], sum: res.sum, same_mult: res.sameMult, link_mult: res.linkMult, damage: res.damage, rereads
    });
    game.hp[foe] -= res.damage;
    game.last[t] = dice.slice();
    renderRead();

    const pop = $('f-' + foe).querySelector('.pop');
    pop.hidden = true; void pop.offsetWidth;
    pop.textContent = '-' + res.damage; pop.hidden = false;
    setTimeout(() => { pop.hidden = true; }, 1100);

    const special = res.same && res.linked ? 'ダブル必殺！ ×4' : res.same ? '揃い目！ ×2' : res.linked ? 'リンク！ ×2' : '';
    if (special) {
      $('cutin-text').textContent = special;
      const c = $('cutin'); c.hidden = true; void c.offsetWidth; c.hidden = false;
      setTimeout(() => { c.hidden = true; }, 1600);
    }
    $('turn').innerHTML = `${NAMES[t]}の攻撃！ ${formula(res)} → <b>${res.damage}ダメージ</b>`;
    renderStatus();

    setTimeout(() => {
      game.busy = false;
      if (game.hp[foe] <= 0) return finish(t);
      game.turn = foe;
      beginTurn();
    }, special ? 1900 : 1300);
  }

  function finish(winner) {
    game.over = true;
    track('battle_result', { result: winner === 0 ? 'win' : 'lose', winner: winner === 0 ? 'you' : 'enemy', turns: game.turns, hp_you: Math.max(0, game.hp[0]), hp_enemy: Math.max(0, game.hp[1]) });
    $('result-title').textContent = winner === 0 ? '🎉 あなたの勝ち！' : '👹 敵の勝ち！';
    $('result-text').textContent = `${game.turns}ターンで決着　（あなた HP ${Math.max(0, game.hp[0])} ／ 敵 HP ${Math.max(0, game.hp[1])}）`;
    show('screen-result');
  }

  /* ---------- 目を直す／手で入力 ---------- */
  const fix = [null, null];
  function openFix() {
    if (game.busy || game.over) return;
    const src = confirmed || stable || latest, read = src ? src.dice.map(d => d.value) : [];
    fix[0] = read[0] || null; fix[1] = read[1] || null;    // 読めた分は入れておく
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
    const ok = fix[0] && fix[1];
    $('fix-ok').disabled = !ok;
    $('fix-calc').textContent = ok ? formula(calcDamage(fix, game.last[1 - game.turn])) : '2個とも選んでね';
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
    if (!vw || !vh || !bw || !bh || document.hidden) return;
    // 画面に見えている範囲（cover で切り抜かれた部分）だけを解析する
    const c = coverCrop(vw, vh, bw, bh);
    const pw = Math.round(Math.min(VISION.PROC_WIDTH, c.sw)), ph = Math.round(pw * c.sh / c.sw);
    if (proc.width !== pw || proc.height !== ph) { proc.width = pw; proc.height = ph; }
    pctx.drawImage(video, c.sx, c.sy, c.sw, c.sh, 0, 0, pw, ph);
    const t0 = performance.now();
    const r = analyze(pctx.getImageData(0, 0, pw, ph));
    r.ms = performance.now() - t0;
    latest = r;
    if (!confirmed) { // 確認中は読み取り結果を固定（映像の上の表示だけ更新し続ける）
      const v = vote.push(r);
      stable = v ? v.reading : null;
      if (stable && judge(stable).ok && !game.busy && !game.over) confirmed = stable; // 2個とも緑で確定した瞬間に確認状態へ
    }
    draw(r, bw, bh);
    if (!game.busy && !game.over) renderRead();
  }

  /* ---------- デバッグ表示 ---------- */
  // 解析画像と表示枠は同じ範囲・同じ縦横比なので、座標は k 倍するだけで重なる
  function draw(r, bw, bh) {
    const dpr = window.devicePixelRatio || 1, W = Math.round(bw * dpr), H = Math.round(bh * dpr);
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    octx.clearRect(0, 0, W, H);
    if (!showDebug) return;
    const k = W / r.width, lw = Math.max(1.5, 2 * dpr);
    const circle = (p, color, width) => {
      octx.beginPath(); octx.arc(p.x * k, p.y * k, Math.max(3, p.r * k + 2 * dpr), 0, Math.PI * 2);
      octx.strokeStyle = color; octx.lineWidth = width; octx.stroke();
    };
    for (const p of r.ignored) circle(p, 'rgba(170,176,186,.85)', lw);
    octx.font = `bold ${Math.round(18 * dpr)}px sans-serif`; octx.textBaseline = 'top';
    for (const d of r.dice) {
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
      label('？', (x + w / 2) * k, y * k - 26 * dpr, '#ff9f1c', dpr);
    }
  }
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
    if (confirmed) attack(confirmed.dice.map(d => d.value), 'camera');
  };
  $('btn-reread').onclick = reread;
  $('btn-fix').onclick = openFix;
  $('fix-cancel').onclick = () => closeModal('dlg-fix');
  $('fix-ok').onclick = () => {
    if (!fix[0] || !fix[1]) return;
    const read = confirmed ? confirmed.dice.map(d => d.value).sort().join() : null;
    closeModal('dlg-fix');
    attack(fix.slice(), !camera.on ? 'manual' : read === fix.slice().sort().join() ? 'camera' : 'edited');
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
