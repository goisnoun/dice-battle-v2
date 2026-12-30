/*
 * app.js — 画面・ゲームの流れ・カメラ・読み取り結果の表示
 * ルールの計算は rules.js、画像解析は vision.js
 */
(function () {
  'use strict';
  const R = window.DiceRules, { MAX_HP, WINS_TO_WIN, DICE, PLAYERS, calcDamage, applyDamage, formula, summon, MODE_LABEL } = R;
  const { VISION, analyze, coverCrop, Vote, Stabilizer, ShonbenWatch } = window.DiceVision;

  const INTERVAL = 300;          // 判定の間隔(ms)
  const SHOT_WIDTH = 1280;       // タップ読み取り（静止画）の最大処理幅
  const SHOT_FRAMES = 3;         // タップした1枚＋直後の2枚で多数決
  const SHOT_GAP = 110;          // その間隔(ms)
  const TAP_HINT_AFTER = 1500;   // 「？」がこれだけ続いたら「タップしてみて」を出す(ms)
  const vote = new Vote(5, 3);   // 直近5回のうち3回以上同じなら確定
  const stab = new Stabilizer(); // オレンジ「？」でも目の数が0.5秒変わらなければ緑に昇格（フォールバック）
  const sbw = new ShonbenWatch(); // ションベン：ちょうど2個がきれいに読めた状態が1.5秒続いたら確定（3個の確定フローとは別の追加パス）
  const NAMES = PLAYERS.map(p => p.name);   // ブルーファースト（青の先攻）／レッドセカンド（赤の後攻）
  const ICON = PLAYERS.map(p => p.icon);
  const GA_P = PLAYERS.map(p => p.color);    // GA4 のプレイヤー値（blue / red）
  const FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  // 第29弾：画面に出すサイコロの絵（SVG）。1の目だけ赤く大きく。大きさは文字の大きさ（1em）に合わせる
  const PIPS = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]],
    5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]] };
  const die = v => `<svg class="die" viewBox="0 0 100 100" role="img" aria-label="${v}"><rect x="5" y="5" width="90" height="90" rx="18" fill="#fff" stroke="#17161d" stroke-width="7"/>` +
    (PIPS[v] || []).map(([x, y]) => v === 1 ? `<circle cx="50" cy="50" r="15" fill="#e0262c"/>` : `<circle cx="${x}" cy="${y}" r="9.5" fill="#17161d"/>`).join('') + '</svg>';
  const $ = id => document.getElementById(id);

  /* ---------- GA4 ---------- */
  function track(name, params) {
    console.log('[GA4]', name, JSON.stringify(params));
    try { window.gtag('event', name, params); } catch (e) { /* GA が無くても遊べる */ }
  }

  /* ---------- 状態 ---------- */
  const game = { hp: [MAX_HP, MAX_HP], last: [null, null], mon: [null, null], turn: 0, turns: 0, busy: false, over: false, wins: [0, 0], round: 1 };
  const disp = [MAX_HP, MAX_HP]; // 画面に出しているHP（攻撃演出の第2段で、game.hp に向かって減っていく）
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
  // ターンの流れ（状態遷移）：banner（ターン開始バナー。サイコロを取る→振る間。認識停止）→「振った！」→ reading（認識・確認）
  //   →「合ってる（攻撃）」→ attacking（与ダメージ・召喚。認識停止）→ 次の人の banner …。攻撃後に勝手に認識が再開することはない
  let phase = 'banner';
  const reading = () => phase === 'reading';

  /* ---------- 保存（モード・図鑑） ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 保存できなくても遊べる */ } }
  };
  // おとなモードは初期非表示。タイトル画面のコナミコマンドで解放（localStorage に保存）。解放前はいつもキッズ
  let adultOpen = store.get('chinchiro.adult', false) === true;
  let mode = adultOpen ? R.mode(store.get('chinchiro.mode', 'kids')) : 'kids';
  let zukan = R.zukanList(store.get('chinchiro.zukan', [])).filter(x => x.registered).map(x => x.key);

  /* ---------- 画面切り替え ---------- */
  // 第25弾：バトル中の背景は、いまのターンの人の色1色（青＝左半分を、赤＝右半分を鏡に映して全面に）。タイトル・結果は左右分けのまま
  function turnBg(t) {
    document.body.classList.toggle('turn-blue', t === 0);
    document.body.classList.toggle('turn-red', t === 1);
  }
  function show(id) {
    if (id !== 'screen-battle') turnBg(-1);
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
    endShow(); endRoulette(); setBanner(false); $('skipnote').hidden = true; $('roundnote').hidden = true;
    if (id === 'screen-start') renderStart();
    if (id === 'screen-battle') startCamera(); else stopCamera();
  }
  const openModal = id => { $(id).hidden = false; };
  const closeModal = id => { $(id).hidden = true; };

  // 1ラウンド分をまっさらに（HP・前の目・モンスター・休み）。2本先取の勝ち数（wins）とラウンド数はそのまま
  function resetRound(first) {
    Object.assign(game, { hp: [MAX_HP, MAX_HP], last: [null, null], mon: [null, null], turn: first, turns: 0, busy: false, over: false, instant: false, atodashi: 0, bousou: 0, lastAtodashi: false, lastBousou: false, skip: [null, null], shonben: 0, skips: 0 });
    disp[0] = disp[1] = MAX_HP;
  }
  function newGame() {
    game.wins = [0, 0]; game.round = 1;
    resetRound(0);
    show('screen-battle');
    stopReading('banner');
    renderStatus(); renderRead();
    preloadCutin();
    track('game_start', { players: 2, max_hp: MAX_HP, mode });
    runRoulette(() => showBanner()); // 先攻決めルーレット → 最初のターンも、ターン開始バナー →「振った！」から
  }

  // 読み取りの停止：カメラ自体は止めず（iPad で止める・つけ直すと重い）、フレームの解析だけを止める。
  // 再開するのは「振った！」を押したとき（beginTurn）だけ
  function stopReading(next) {
    phase = next;
    leaveStill();
    octx.clearRect(0, 0, overlay.width, overlay.height);
    $('stage-pause').hidden = next !== 'attacking'; // 攻撃中は映像を暗くして「読んでいない」と分かるように
  }

  // ターン開始（第27弾：カメラ枠の中）：映像は暗くして見せたまま、認識は完全に止める。サイコロを取って振り終わったら「振ったらタップ」
  // 下のボタンの場所は「振ったらタップ」だけにする（#screen-battle.on-banner）
  function setBanner(on) {
    $('banner').hidden = !on;
    $('screen-battle').classList.toggle('on-banner', on);
  }
  function showBanner() {
    stopReading('banner');
    const t = game.turn, b = $('banner');
    b.className = 'banner' + (t === 1 ? ' foe' : '');
    $('banner-who').textContent = `${ICON[t]} ${NAMES[t]}のターン`;
    // 第33弾：出目越えのボーナスはターンが進むほど大きくなる（何ターン目か×3）。相手の前の目があるときだけ、いまのボーナスを大きく出す
    const prev = game.last[1 - t], ato = $('banner-ato');
    ato.hidden = !prev;
    // 第34弾：比べる相手の目はステータスの「前の目」で見えるので、ここは何ターン目といまのボーナスだけ
    // 第35弾：2行で「○ターン目／○○を超えるとボーナスダメージ ＋○」。点滅して目立たせる
    if (prev) ato.innerHTML = `<span class="ato-turn">${game.turns + 1}ターン目</span><span class="ato-line"><b>${prev.reduce((x, y) => x + y, 0)}</b>を超えるとボーナスダメージ <em>＋${R.atodashiBonus(game.turns + 1)}</em></span>`;
    setBanner(true);
    turnBg(t);
    $('turn').classList.toggle('foe', t === 1);
    $('turn').innerHTML = `${ICON[t]} ${NAMES[t]}のターン：サイコロを振ったら「振った！」`;
    $('btn-rolled').textContent = '🎲 振ったらタップ';
    renderStatus(); renderRead();
    setTimeout(() => { if (!b.hidden) $('btn-rolled').focus(); }, 0);
  }

  function beginTurn() {
    // まっさらな状態から読む：前のターンの候補・緑・オレンジ（多数決・安定昇格の追跡）をすべて消してから再開
    vote.reset(); stab.reset(); sbw.reset(); stable = null; latest = null; confirmed = null; rereads = 0; unknownSince = 0; held = null;
    leaveStill();
    octx.clearRect(0, 0, overlay.width, overlay.height);
    setBanner(false); $('stage-pause').hidden = true;
    phase = 'reading';
    lockUntil = performance.now() + 1200;
    const t = game.turn;
    turnBg(t);
    const el = $('turn');
    el.classList.toggle('foe', t === 1);
    const prev = game.last[1 - t];
    el.innerHTML = `${ICON[t]} ${NAMES[t]}のターン：お椀のサイコロ${DICE}個を映してね` +
      (prev ? `<br><small class="atodashi">${R.atodashiText(PLAYERS[1 - t].short, prev, game.turns + 1)}（${prev.join('・')}）</small>` : '');
    $('stage-ask').textContent = `${ICON[t]} お椀のサイコロ${DICE}個を映してね`;
    renderStatus();
    renderRead();
  }

  function renderStatus() {
    for (let i = 0; i < 2; i++) {
      const f = $('f-' + i), hp = disp[i], pct = Math.max(0, hp) / MAX_HP * 100;
      f.classList.toggle('active', i === game.turn && !game.over);
      f.querySelector('.hp').textContent = Math.max(0, hp);
      f.querySelector('.f-wins').textContent = '★'.repeat(game.wins ? game.wins[i] : 0) + '☆'.repeat(WINS_TO_WIN - (game.wins ? game.wins[i] : 0)); // 2本先取の勝ち数
      const fill = f.querySelector('.hpfill');
      fill.style.width = pct + '%';
      paintHp(fill, i, pct);
      const last = f.querySelector('.last');
      last.querySelector('b').innerHTML = game.last[i] ? game.last[i].map(die).join('') : '－'; // 第27弾：サイコロの絵だけ（数字なし）
      last.classList.toggle('none', !game.last[i]);
      last.querySelector('.last-sum').textContent = game.last[i] ? `合計 ${game.last[i].reduce((x, y) => x + y, 0)}` : ''; // 第35弾：出目越えで比べる合計をひと目で
      paintMonFace(f.querySelector('.f-mon'), game.mon[i]);
    }
  }
  // 召喚中のモンスター：丸い枠に顔だけ（rules.js の artFace の顔の位置で切り抜く）。絵が無いときは名前の1文字目
  function paintMonFace(box, mon) {
    const key = mon ? mon.no + ':' + mode : '';
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = '';
    box.classList.toggle('on', !!mon);
    box.title = mon ? '召喚中：' + mon.name : '';
    if (!mon) return;
    const src = R.artPath(mon, mode), fallback = () => { box.textContent = mon.name[0]; };
    if (artMissing.has(src)) return fallback();
    const f = R.artFace(mon, mode), w = 120 / f.s, img = new Image();
    img.alt = mon.name;
    img.onerror = () => { artMissing.add(src); if (box.dataset.key === key) { box.innerHTML = ''; fallback(); } };
    Object.assign(img.style, { width: w + '%', left: (50 - f.x * w) + '%', top: (50 - f.y * w) + '%' });
    img.src = src;
    box.appendChild(img);
  }

  // HPバーの色：プレイヤーカラー（青／赤）。残りが少なくなったら警告色に寄せる
  function paintHp(fill, i, pct) {
    fill.style.background = pct > 30 ? (i === 0 ? 'var(--me)' : 'var(--foe)') : pct > 15 ? '#f59e0b' : '#facc15';
    fill.style.width = pct + '%';
    fill.classList.toggle('low', pct > 0 && pct <= 15);
  }

  /* ---------- 読み取り結果の表示 ---------- */
  function judge(r) { // 攻撃できるか、できないならその理由
    if (phase === 'banner') return { ok: false, reason: 'サイコロを振ったら「🎲 振ったらタップ」を押してね', wait: true };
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
      $('btn-input').hidden = !camera.error; // 手入力はカメラが使えないときだけ（ふだんの修正UIは置かない）
      return;
    }
    $('btn-input').hidden = true;
    $('btn-reread').disabled = game.busy || game.over || !reading();
    $('hint-tap').hidden = true;
    if (confirmed) {
      // 確認状態：「○と○と○を読み取った！」と目だけを出す（役名・ダメージは攻撃演出まで取っておく）
      const read = confirmed.dice.map(d => d.value);
      box.classList.remove('bad'); box.classList.add('confirm');
      // 第29弾：1行で「⚀⚁⚂ を読み取った！」（数字と⏱は出さない）
      main.innerHTML = `<span class="ask-line"><span class="ask-dice">${confirmed.dice.map(d => die(d.value) + (d.manual ? '<sup class="pm" title="目の数ボタンで決めた">👆</sup>' : '')).join('')}</span><span class="ask">を読み取った！</span></span>`;
      calc.textContent = '';
      hints.hidden = true;
      $('btn-ok').disabled = game.busy || game.over;
      $('chips').hidden = true;
      return;
    }
    // 読み取り中：2個とも緑で確定するまで攻撃できない（「？」や個数違いは理由とヒントを表示）
    const cur = held ? held.reading : still ? still.reading : stable;
    const j = still && !cur ? { ok: false, reason: '📸 読み取り中…', wait: true } : judge(cur);
    const read = cur ? cur.dice.map(d => d.value) : [];
    const shown = read.map(die).join('') + (cur && cur.unknown.length ? '　？' : '');
    box.classList.add('bad');
    if (still && still.shaky) {
      main.textContent = '📸 ぶれたかもしれません';
      calc.textContent = 'サイコロを動かさずに、もう一度映像をタップしてね';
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

  function reread() { // その場でカメラ読み取りに戻る（候補と多数決をリセット）
    if (game.busy || game.over || !camera.on || !reading()) return;
    confirmed = null; stable = null; latest = null; unknownSince = 0; held = null;
    leaveStill();
    vote.reset(); stab.reset(); sbw.reset();
    rereads++;
    renderRead();
  }

  /* ---------- 攻撃（演出は2段：第1段 モンスター出現 → 第2段 ダメージ発表。タップでスキップできる） ---------- */
  // opts.shonben：ションベン（読めた2個の合計で役なし攻撃。出目越え・天丼なし。自分の次のターンは1回休み）
  function attack(dice, method, opts) {
    if (game.busy || game.over) return;
    game.busy = true;
    const shonben = !!(opts && opts.shonben);
    stopReading('attacking'); // 攻撃が始まったら認識を止める（次は「振った！」まで再開しない）
    const t = game.turn, foe = 1 - t;
    // 出目越え（合計が相手の直近の合計を超えたら +ターン数×3。ヒフミにも付く）・天丼（相手の前の目と同じ組み合わせ）。ションベンはどちらも無し
    const res = shonben ? R.resolveShonben(dice) : R.resolveAttack(dice, game.last[foe], game.turns + 1); // 第33弾：出目越えのボーナスは「何ターン目か×3」
    const sm = summon(res.yaku); // 役に対応するモンスター（rules.js の対応表から。ションベンは役なしの4体から1体）
    const target = res.bousou ? t : foe, winner = res.bousou ? foe : t; // 天丼ならダメージは自分に
    const hit = applyDamage(game.hp[target], res);  // ピンゾロは一撃必殺：相手の残りHPをすべて削る
    const fx = R.effect(res, hit.dealt);
    const z = R.zukanRegister(zukan, sm.key);     // 初登場なら図鑑に登録
    if (z.isNew) { zukan = z.reg; store.set('chinchiro.zukan', zukan); }
    game.turns++;
    // ターンスキップ：シゴロは相手（天丼なら無し）、ヒフミとションベンは自分が1回休む（1人1回分まで。決着した攻撃なら関係なし）
    const sk = R.skipBy(res), skipWho = !sk ? -1 : sk.who === 'self' ? t : foe;
    const skipNew = skipWho >= 0 && !hit.ko && R.addSkip(game.skip, skipWho, sk.why);
    if (shonben) { game.shonben++; track('shonben', { player: GA_P[t], dice: dice.join(','), damage: hit.dealt, turn: game.turns }); }
    if (skipNew) { game.skips++; track('turn_skip', { player: GA_P[t], skipped: GA_P[skipWho], reason: sk.why === 'sleep' ? 'hifumi' : sk.why, turn: game.turns }); }
    const chips = method === 'camera' && confirmed ? confirmed.dice.filter(d => d.manual).length : 0;
    track('dice_read', {
      player: GA_P[t], method, turn: game.turns, dice_count: dice.length, dice: dice.join(','),
      die1: dice[0], die2: dice[1], die3: dice[2], sum: res.sum, yaku: res.yaku.id, yaku_mult: res.mult, bonus: res.bonus,
      instant_win: res.instant, shonben, atodashi_bonus: res.atodashi, bousou: res.bousou, prev_sum: res.prevSum, monster: sm.name, monster_id: sm.monster.id, monster_new: z.isNew, mode, damage: hit.dealt, rereads,
      read_mode: method !== 'camera' ? method : chips ? 'chip' : still ? (still.hints.length ? 'tap_hint' : 'tap') : 'auto', taps: still ? still.hints.length : 0,
      promoted: method === 'camera' && confirmed ? confirmed.dice.filter(d => d.promoted).length : 0, chips,
      split: method === 'camera' && confirmed ? confirmed.dice.filter(d => d.split).length : 0
    });
    const from = disp[target];
    game.hp[target] = hit.hp;
    game.lastAtodashi = res.atodashi; game.lastBousou = res.bousou;
    if (res.atodashi) game.atodashi++;
    if (res.bousou) game.bousou++;
    if (!shonben) game.last[t] = dice.slice(); // ションベンの2個は「前の目」にしない（3個と比べられないので、前の目を据え置く）
    game.mon[t] = sm;
    if (res.instant) game.instant = true;
    renderRead();
    $('turn').innerHTML = `${ICON[t]} ${NAMES[t]}の${R.SUMMON_WORD}召喚！`;

    const show = $('show'), s1 = $('show-1'), s2 = $('show-2');
    show.className = 'show p' + t + ' y-' + res.yaku.id + (fx.cutin ? ' cut' : '') + (shonben ? ' shonben' : '');
    $('show-0').hidden = true; $('show-ci').hidden = true;
    const ciSrc = R.artPath(sm.monster, mode), useCi = !shonben && !artMissing.has(ciSrc); // 第20弾：すべての役（ションベンは専用の演出のまま）
    runShow((useCi ? [
      { ms: fx.ciMs, enter() { // 第0段：カットイン（ピンゾロ・ゾロ目・シゴロは約1.5秒、ほかは約0.8秒）。タップで飛ばせる（runShow）
        s1.hidden = true; s2.hidden = true;
        cutin(sm.monster, ciSrc, !fx.cutin);
      } }
    ] : []).concat(shonben ? [
      { ms: 1300, enter() { // 第0段（ションベンだけ）：「ションベン！」のカットイン
        $('show-0').hidden = false; s1.hidden = true; s2.hidden = true;
        $('show-0-who').textContent = `${ICON[t]} ${NAMES[t]}`;
        replay($('show-0'));
      } }
    ] : []).concat([
      { ms: res.instant ? 1600 : fx.cutin ? 1500 : 1200, enter() { // 第1段：モンスター出現（名前・イラスト・役名・説明文）
        $('show-0').hidden = true; $('show-ci').hidden = true; s1.hidden = false; s2.hidden = true;
        $('show-yaku').textContent = res.instant ? 'ピンゾロ！ 一撃必殺！' : res.yaku.name;
        setArt($('show-art'), sm.monster, mode, true);
        $('show-name').textContent = sm.name;
        $('show-sub').textContent = sm.text;
        $('show-desc').textContent = R.describe(sm.key, mode);
        $('show-new').hidden = !z.isNew;
        replay(s1);
      } },
      { ms: res.instant ? 1600 : 1500, enter() { // 第2段：ダメージ発表（目3つ・合計ダメージ・シェイク・HPバーが減っていく）
        $('show-0').hidden = true; $('show-ci').hidden = true; s1.hidden = true; s2.hidden = false;
        // 第28弾：上の吹き出しは「🔵 モンスターの攻撃！」（プレイヤー名なし）。サイコロの間に＋
        $('show-who').textContent = res.bousou ? `${ICON[t]} ${sm.name}で天丼！` : `${ICON[t]} ${sm.name}の攻撃！`;
        $('show-dice').innerHTML = dice.map(v => `<span>${die(v)}<small>${v}</small></span>`).join('<i class="plus">＋</i>');
        const dmg = $('show-dmg');
        dmg.className = 'show-dmg burst-wrap size-' + fx.size; // ダメージはバースト（ぎざぎざの吹き出し）の上に
        dmg.innerHTML = '<span class="burst-bg" aria-hidden="true"></span><span class="burst-txt"></span>';
        dmg.lastChild.innerHTML = res.instant ? '一撃必殺！' : `${hit.dealt}<br><small>ダメージ</small>`;
        // 第28弾：効果（役の倍率・固定・出目越え・天丼・休み）はダメージの下に札で並べる。下の計算の枠はなし
        const tags = effectTags(res).map(e => `<span class="fx-tag ${e[0]}">${e[1]}</span>`);
        if (skipWho >= 0 && !hit.ko && sk) tags.push(`<span class="fx-tag sleep ${sk.why}">${R.SKIP_NOTE[sk.why]}</span>`);
        $('show-extra').innerHTML = tags.join('');
        $('show-extra').hidden = !tags.length;
        $('show-hp-name').textContent = ICON[target]; // 名前はなし（🔵🔴とバーで分かる）
        $('show-hp-from').textContent = Math.max(0, from) + ' →'; // 与える前 → 与えた後
        replay(s2); replay(dmg);
        shake(fx.shake);
        const pop = $('f-' + target).querySelector('.pop');
        pop.hidden = true; void pop.offsetWidth;
        pop.textContent = res.instant ? '一撃必殺！' : '-' + hit.dealt; pop.hidden = false;
        setTimeout(() => { pop.hidden = true; }, 1100);
        animHp(target, from, hit.hp, 900);
      } }
    ]), () => { // 演出のおわり → 勝敗（従来どおりすぐ）か、結果をそのまま止めて「次へ」を待つ
      finishHp();
      $('turn').innerHTML = `${ICON[t]} ${NAMES[t]}の${sm.name}！ ${res.instant ? formula(res) : calcText(res)}`;
      if (hit.ko) { $('show').hidden = true; game.busy = false; return finish(winner); }
      show.classList.add('waiting');
      $('show-next').hidden = false;
      setTimeout(() => { if (!$('show-next').hidden) $('show-next').focus(); }, 0);
    });
  }
  // 「次へ」：押されたときだけ次のプレイヤーのターン開始バナーへ
  function nextTurn() {
    if (phase !== 'attacking' || game.over || $('show-next').hidden) return;
    $('show-next').hidden = true; $('show').hidden = true; $('show').classList.remove('waiting');
    game.busy = false;
    // 次の人に休み（シゴロでしびれた／ヒフミで眠った／ションベン）があれば、相手のバナーは出さずに「1回休み」を挟んで同じ人のターンへ
    const pass = R.passTurn(game.turn, game.skip);
    game.turn = pass.turn;
    if (!pass.skipped.length) return showBanner(); // 認識は「振った！」まで止めたまま
    stopReading('skip');
    const note = $('skipnote'), who = pass.skipped[0];
    note.className = 'skipnote ' + who.why;
    $('skipnote-icon').textContent = R.SKIP_ICON[who.why] || '💤';
    $('skipnote-msg').innerHTML = pass.skipped.map(s => `<div>${ICON[s.p]} ${R.skipText(s.p, s.why)}</div>`).join('');
    $('skipnote-next').textContent = `${ICON[game.turn]} ${NAMES[game.turn]}のターンへ ▶`;
    note.hidden = false;
    renderStatus();
    setTimeout(() => { if (!note.hidden) $('skipnote-next').focus(); }, 0);
  }
  function leaveSkipNote() {
    if ($('skipnote').hidden || game.over) return;
    $('skipnote').hidden = true;
    showBanner();
  }
  // ダメージの内訳：出目越え・天丼のときはひとこと足す
  // ダメージの下に並べる効果の札：[種類, 文字]
  function effectTags(r) {
    const out = [];
    if (r.shonben || r.instant) return out;
    const id = r.yaku.id;
    if (id === 'zorome') out.push(['mult', `ゾロ目 ×${r.mult}`]);
    else if (id === 'me') out.push(['mult', `ペア${r.yaku.pair}＋${r.yaku.me} ×2`]);
    else if (id === 'shigoro') out.push(['mult', 'シゴロ ×2']); // 第32弾：役一覧の絵に合わせて「2ばい」（4＋5＋6＝15 の2倍＝30 で、ダメージは今までと同じ）
    else if (r.yaku.fixed != null) out.push(['fixed', `${r.yaku.name} ${r.damage}ダメージ`]);
    if (r.atodashi) out.push(['atodashi', `出目越え ＋${r.atodashiBonus}`]);
    if (r.bousou) out.push(['bousou', '天丼！ダメージは自分に']);
    return out;
  }
  function calcText(res) {
    if (res.atodashi) return `${formula(res)} ＋ 出目越え${res.atodashiBonus} ＝ ${res.total}ダメージ`;
    if (res.bousou) return `${formula(res)}（天丼：自分が受ける）`;
    return formula(res);
  }

  // 演出の進行：各段を ms だけ見せて次へ。演出の上をタップすると、今の段をとばして次へ
  let showRun = null;
  function runShow(steps, done) {
    let i = -1, timer = 0;
    $('show').hidden = false;
    const next = () => {
      clearTimeout(timer);
      if (++i < steps.length) { steps[i].enter(); timer = setTimeout(next, steps[i].ms); return; }
      showRun = null; done(); // 演出の画面を閉じるかどうかは done が決める（「次へ」を待つ）
    };
    showRun = { next, stop() { clearTimeout(timer); showRun = null; } };
    next();
  }
  function endShow() { if (showRun) showRun.stop(); $('show').hidden = true; $('show-ci').hidden = true; $('show-next').hidden = true; $('show').classList.remove('waiting'); finishHp(); }
  /* ---------- カットイン（第19弾）：暗転→斜めの帯が開いて顔アップが横に流れる→帯が全画面に開いて全体＋黒帯→炎・光・火の粉 ---------- */
  // 動きは style.css（.show-ci の各アニメーション。合わせて約1.5秒）。ここでは顔の位置に合わせて絵を置くだけ。色は .show.p0（青）／.p1（赤）
  function cutin(mon, src, short) {
    const ci = $('show-ci'), f = R.artFace(mon, mode), panel = R.artStyle(mode) === 'panel';
    ci.hidden = false;
    ci.classList.toggle('panel', panel);
    ci.classList.toggle('short', !!short); // ふつうの役は同じ流れを約0.8秒に縮める（style.css の .short）
    const W = ci.clientWidth || innerWidth, H = ci.clientHeight || innerHeight;
    // 顔アップ：帯（画面の高さの約3割）に顔がおさまる大きさ。背景つきのコマ絵は、横に流しても帯からはみ出さないように大きめに
    const faceW = Math.min(W * .6, H * .46);
    let iw = faceW / f.s;
    if (panel) iw = Math.max(iw, .58 * W / Math.max(.05, f.x), .58 * W / Math.max(.05, 1 - f.x), .26 * H / Math.max(.05, f.y), .26 * H / Math.max(.05, 1 - f.y));
    const face = ci.querySelector('.ci-face img');
    face.src = src;
    Object.assign(face.style, { width: iw + 'px', height: iw + 'px', left: (W / 2 - f.x * iw) + 'px', top: (H * .51 - f.y * iw) + 'px' });
    const full = ci.querySelector('.ci-full img');
    full.src = src;
    full.style.transformOrigin = `${f.x * 100}% ${f.y * 100}%`; // 全体はゆっくり顔に寄る
    const fire = ci.querySelector('.ci-fire');
    { // 炎のもや6つ・火の粉24個（CSSのグラデーションだけ。位置と速さはばらばらに）。時間は短いカットインでは k 倍に縮める
      const k = short ? R.CUTIN_MS.normal / R.CUTIN_MS.big : 1, t = x => (x * k).toFixed(3);
      let h = '';
      for (let i = 0; i < 6; i++) h += `<i class="flame" style="--y:${[6, 16, 64, 74, 82, 90][i]}%;--d:${t(.55 + i * .08)}s;--t:${t(.7 + (i % 3) * .12)}s;--s:${.8 + (i % 2) * .5}"></i>`;
      for (let i = 0; i < 24; i++) h += `<b class="spark" style="--x:${(i * 37) % 100}%;--y:${55 + (i * 23) % 45}%;--d:${t(.7 + (i % 6) * .08)}s;--dx:${((i * 29) % 21) - 10}vw;--z:${4 + (i % 4) * 2}px"></b>`;
      fire.innerHTML = h;
    }
    replay(ci);
  }
  // カットインの絵（全19体・今のモード）を先に読んでおく（カットインの最初に絵が間に合うように）
  function preloadCutin() {
    R.MONSTERS.forEach(m => { const src = R.artPath(m, mode), im = new Image(); im.onerror = () => artMissing.add(src); im.src = src; });
  }
  const replay = el => { el.classList.remove('play'); void el.offsetWidth; el.classList.add('play'); }; // CSSアニメーションをもう一度
  function shake(level) { // 画面シェイク（1回の攻撃で1回だけ）
    const b = $('screen-battle');
    b.classList.remove('shake-s', 'shake-m', 'shake-l'); void b.offsetWidth; b.classList.add('shake-' + level);
    setTimeout(() => b.classList.remove('shake-' + level), 600);
  }
  // HPバーを from → to へ ms かけて減らす（数字も一緒に減る）。スキップされたら finishHp で最後の値に
  let hpAnim = null;
  function animHp(i, from, to, ms) {
    finishHp();
    const t0 = performance.now(), fill = $('show-hp-fill');
    const me = hpAnim = { i, to, timer: 0 };
    const tick = () => {
      if (hpAnim !== me) return; // 途中でスキップ・次の演出に替わった
      const k = Math.min(1, (performance.now() - t0) / ms), e = 1 - Math.pow(1 - k, 2);
      disp[i] = Math.round(from + (to - from) * e);
      paintHp(fill, i, Math.max(0, disp[i]) / MAX_HP * 100);
      $('show-hp-num').textContent = Math.max(0, disp[i]);
      renderStatus();
      if (k < 1) me.timer = setTimeout(tick, 30); else hpAnim = null;
    };
    paintHp(fill, i, Math.max(0, from) / MAX_HP * 100); $('show-hp-num').textContent = Math.max(0, from);
    hpAnim.timer = setTimeout(tick, 120);
  }
  function finishHp() {
    if (!hpAnim) return;
    clearTimeout(hpAnim.timer); disp[hpAnim.i] = hpAnim.to; hpAnim = null; renderStatus();
  }
  // イラスト：rules.js の artPath（モードごとのファイル）があれば表示。無ければ名前テキスト＋シルエットのプレースホルダ
  // イラスト：assets/monsters/<id>_<mode>.png があれば表示。無ければ名前テキスト＋シルエットのプレースホルダ
  // 見せ方は絵のセットごと（rules.js の ART_SETS / artStyle）：cutout＝透明の切り抜き絵を正方形の枠に contain・中央揃え、sticker＝シール絵をカードで
  // 読み込めないとき（ファイルが無い・壊れている）は名前の仮表示のまま。ゲームは止まらない
  // （読み込めなかった画像は覚えておき、同じ画面で何度も取りに行かない。画像を置いたらページを読み込み直すと出る）
  const artMissing = new Set();
  function setArt(box, m, md, known) {
    const src = known ? R.artPath(m, md) : '';
    box.dataset.src = src;
    box.classList.toggle('unknown', !known);
    box.classList.remove('has-img', 'sticker', 'cutout', 'panel');
    box.innerHTML = '<div class="sil"></div><span class="art-name"></span>';
    box.querySelector('.art-name').textContent = known ? m.name : '？？？';
    if (!known || artMissing.has(src)) return;
    const img = new Image();
    img.alt = m.name;
    img.onload = () => {
      if (box.dataset.src !== src) return;
      box.innerHTML = '<span class="foot" aria-hidden="true"></span>'; box.appendChild(img); box.classList.add('has-img');
      const st = R.artStyle(md); if (st) box.classList.add(st);
      const f = footOf(img, src); // 足元の楕円の落ち影：絵の一番下（不透明な所）の位置と幅に合わせる
      let fx = f.x, fy = f.y, fw = f.w;
      img.style.transform = '';
      // 第36弾：図鑑の詳細では、切り抜き絵（キッズ）の余白を詰めて、おとなのコマ絵と同じくらいの大きさに見せる
      if (box.id === 'zd-art' && st === 'cutout' && f.box && f.box.w > 0) {
        const b = f.box, s = Math.min(1.8, .94 / Math.max(b.w, b.h, .3));
        img.style.transform = `translate(${(-(b.cx - .5) * s * 100).toFixed(2)}%, ${(-(b.cy - .5) * s * 100).toFixed(2)}%) scale(${s.toFixed(3)})`;
        fx = .5 + (f.x - b.cx) * s; fy = .5 + (f.y - b.cy) * s; fw = Math.min(.95, f.w * s);
      }
      box.style.setProperty('--foot-y', fy.toFixed(3)); box.style.setProperty('--foot-x', fx.toFixed(3)); box.style.setProperty('--foot-w', fw.toFixed(3));
    };
    img.onerror = () => artMissing.add(src);
    img.src = src;
  }

  // 透明の切り抜き絵の足元（0〜1。絵の正方形の中での位置）。下から見て最初に不透明になる行と、その少し上までの左右の広がり。
  // 読めないとき（別オリジン・古い端末など）は下寄りの中央に置く。同じ絵は1回だけ計算する
  const footCache = new Map();
  function footOf(img, src) {
    if (footCache.has(src)) return footCache.get(src);
    let f = { y: .94, x: .5, w: .5 };
    try {
      const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d', { willReadFrequently: true });
      const k = Math.min(N / img.naturalWidth, N / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.drawImage(img, (N - w) / 2, (N - h) / 2, w, h); // object-fit: contain と同じ置き方
      const a = g.getImageData(0, 0, N, N).data, op = (x, y) => a[(y * N + x) * 4 + 3] > 96;
      let bottom = -1, bl = N, bt = N, br = -1;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (op(x, y)) { if (x < bl) bl = x; if (x > br) br = x; if (y < bt) bt = y; }
      for (let y = N - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < N; x++) if (op(x, y)) { bottom = y; break; }
      if (bottom >= 0) {
        let l = N, r = -1;
        for (let y = Math.max(0, bottom - Math.round(N * .12)); y <= bottom; y++) for (let x = 0; x < N; x++) if (op(x, y)) { if (x < l) l = x; if (x > r) r = x; }
        f = { y: (bottom + 1) / N, x: (l + r + 1) / 2 / N, w: Math.max(.25, Math.min(.9, (r - l + 1) / N * 1.15)),
          // 第36弾：絵の不透明な部分の外枠（図鑑で余白を詰めて大きく見せるのに使う）
          box: { cx: (bl + br + 1) / 2 / N, cy: (bt + bottom + 1) / 2 / N, w: (br - bl + 1) / N, h: (bottom - bt + 1) / N } };
      }
    } catch (e) { /* 読めなければ既定の位置 */ }
    footCache.set(src, f);
    return f;
  }

  // WINのキャラクターの絵（ブルーは男の子、レッドは女の子。キッズ／おとなで絵が変わる）。読めたら出して fallback（文字の WIN!）を隠す
  function winArt(img, fallback, winner) {
    img.hidden = true; if (fallback) fallback.hidden = false;
    img.onload = () => { img.hidden = false; if (fallback) fallback.hidden = true; };
    img.onerror = () => { img.hidden = true; if (fallback) fallback.hidden = false; };
    img.alt = `WIN! ${NAMES[winner]}`;
    img.src = winSrc(mode, GA_P[winner]);
  }
  const winSrc = (md, color) => `assets/ui/win-${md === 'adult' ? 'adult' : 'kids'}-${color}.png?v=2`;

  // ラウンドの決着。2本先取：先に WINS_TO_WIN 回、相手のHPをなくした人の勝ち（WIN画面で終了）。まだなら次のラウンドへ（勝った人が先攻）
  function finish(winner) {
    game.over = true;
    stopReading('over');
    const instant = !!game.instant;
    game.wins[winner]++;
    const matchOver = game.wins[winner] >= WINS_TO_WIN;
    // atodashi_bonus / bousou：決着の攻撃が出目越えつきだったか／天丼（自滅）だったか（パラメータ名は旧名のまま）。*_count はそのラウンドの回数
    track('battle_result', { winner: GA_P[winner], turns: game.turns, instant_win: instant, round: game.round, match_over: matchOver, wins_blue: game.wins[0], wins_red: game.wins[1],
      atodashi_bonus: game.lastAtodashi, bousou: game.lastBousou, atodashi_count: game.atodashi, bousou_count: game.bousou, shonben_count: game.shonben, skip_count: game.skips, hp_blue: Math.max(0, game.hp[0]), hp_red: Math.max(0, game.hp[1]) });
    const how = (instant ? `ピンゾロで${game.mon[winner].name}を召喚、\n一撃必殺！　` : '') +
      (game.lastBousou ? `${NAMES[1 - winner]}の${game.mon[1 - winner].name}で天丼、自滅…！　` : '');
    renderStatus();
    if (!matchOver) {
      const rn = $('roundnote');
      rn.className = 'skipnote roundnote ' + (winner === 0 ? 'win-blue' : 'win-red');
      // 第27弾：「ラウンド○　ブルー 0 − 0 レッド」は出さない（勝ち数は上のステータスの★）
      rn.style.setProperty('--status-h', Math.round(document.querySelector('#screen-battle .status').getBoundingClientRect().bottom) + 'px');
      winArt($('round-art'), null, winner); // 第38弾：ラウンドの勝ちにもWINのキャラクター
      $('round-title').textContent = `${ICON[winner]} ${NAMES[winner]}の勝ち！`;
      $('round-msg').textContent = how;
      $('round-msg').hidden = !how;
      $('round-next').textContent = `▶ 次のラウンドへ（${ICON[winner]} ${PLAYERS[winner].short}が先攻）`;
      rn.dataset.first = winner; // 第28弾：次のラウンドは勝った人が先攻
      rn.hidden = false;
      setTimeout(() => { if (!rn.hidden) $('round-next').focus(); }, 0);
      return;
    }
    $('screen-result').className = 'screen win-' + GA_P[winner];
    // 第37弾：WIN画面のキャラクター（ブルーは男の子、レッドは女の子。キッズ／おとなで絵が変わる）。読めなければ文字の「WIN!」のまま
    winArt($('win-art'), $('win-big'), winner);
    $('result-title').textContent = `${ICON[winner]} ${NAMES[winner]}の勝ち！`;
    $('result-text').textContent = how;
    $('result-text').hidden = !how;
    show('screen-result');
  }
  $('round-next').onclick = () => {
    const rn = $('roundnote');
    if (rn.hidden) return;
    rn.hidden = true;
    game.round++;
    resetRound(+rn.dataset.first);
    renderStatus(); renderRead();
    showBanner();
  };

  /* ---------- 手で入力（カメラが使えないときだけ） ---------- */
  const fix = [null, null, null];
  function openFix() {
    if (game.busy || game.over || phase === 'banner') return;
    const src = confirmed || (held && held.reading) || (still && still.reading) || stable || latest, read = src ? src.dice.map(d => d.value) : [];
    for (let i = 0; i < DICE; i++) fix[i] = read[i] || null;  // 読めた分は入れておく
    $('fix-title').textContent = '目を入力（カメラが使えないとき）';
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
    $('fix-calc').textContent = ok ? R.readText(fix) : `${DICE}個とも選んでね`; // 役・ダメージは攻撃演出で発表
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
    $('stage-pause').hidden = true; // 画面を離れたら幕も片付ける（次の対戦はターン開始バナーから）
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
    if (!reading() || !vw || !vh || !bw || !bh || document.hidden || still || shooting) return; // ターン開始バナー・攻撃中・止めた画像を見ている間は休む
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
      if (stable && judge(stable).ok && !game.busy && !game.over && !held && reading()) confirmed = stable; // 3個とも緑で確定した瞬間に確認状態へ
      if (stable && stable.unknown.length) { if (!unknownSince) unknownSince = performance.now(); } else unknownSince = 0;
      // ションベン：3個が確定しないまま、ちょうど2個だけがきれいに読めた状態が1.5秒続いたら確定（取り消し・手直しはしない）
      const sb = !confirmed && !held && !game.busy && !game.over && reading() ? sbw.push(r, t0) : (sbw.reset(), null);
      if (sb) { draw(r, bw, bh); return attack(sb.dice, 'camera', { shonben: true }); }
    } else sbw.reset();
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
      if (d.promoted) { // 安定昇格：並びは確かめていないので点線の枠（第29弾：⏱の印はなし）
        const [x, y, w, h] = d.box;
        octx.setLineDash([8 * dpr, 6 * dpr]); octx.strokeStyle = '#2ee66b'; octx.lineWidth = lw; octx.strokeRect(x * k, y * k, w * k, h * k); octx.setLineDash([]);
        for (const p of d.pips) circle(p, '#2ee66b', lw * 1.4);
        label(String(d.value), (x + w / 2) * k, y * k - 26 * dpr, '#2ee66b', dpr);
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
    if (shooting || !camera.on || game.busy || game.over || !reading()) return;
    shooting = true; confirmed = null; held = null;
    const frames = [];
    for (let i = 0; i < SHOT_FRAMES; i++) {
      const f = grab(SHOT_WIDTH);
      if (f && (!frames.length || (f.width === frames[0].width && f.height === frames[0].height))) frames.push(f);
      if (i < SHOT_FRAMES - 1) await wait(SHOT_GAP);
    }
    shooting = false;
    if (!frames.length || !reading() || game.busy || game.over) return;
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
    still = null; sbw.reset(); // 止めた画像の間は数えていないので、ションベンの継続も最初から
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
    if (e.target.closest('button') || !camera.on || !reading() || game.busy || game.over) return;
    const rect = video.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width, fy = (e.clientY - rect.top) / rect.height;
    if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return;
    if (still) return addTap(e.clientX - rect.left, e.clientY - rect.top);
    shutter($('hint-tap').hidden ? null : { fx, fy });
  });
  // 枠の大きさが変わったら（回転したなど）止めた画像と枠表示を置き直す。
  // 第23弾：解析する範囲も変わるので、確定前なら多数決と安定化をやり直す（違う範囲の読み取りを混ぜない）
  let stageSize = '';
  new ResizeObserver(() => {
    const st = $('stage'), sz = st.clientWidth + 'x' + st.clientHeight;
    if (stageSize && sz !== stageSize && !confirmed && !held && !still) { vote.reset(); stab.reset(); sbw.reset(); stable = null; }
    stageSize = sz;
    redrawStill();
  }).observe($('stage'));
  function label(text, x, y, color, dpr) {
    const w = octx.measureText(text).width + 12 * dpr;
    octx.fillStyle = 'rgba(0,0,0,.65)'; octx.fillRect(x - w / 2, y, w, 24 * dpr);
    octx.fillStyle = color; octx.textAlign = 'center'; octx.fillText(text, x, y + 3 * dpr);
  }

  /* ---------- モード（キッズ／おとな。ボタンは rules.js の MODE_SPEC から作る） ---------- */
  function modeButtons(box) {
    box.innerHTML = '';
    for (const k of R.MODES) {
      const b = document.createElement('button');
      b.dataset.mode = k; b.textContent = `${R.MODE_SPEC[k].icon} ${R.MODE_SPEC[k].label}`;
      box.appendChild(b);
    }
  }
  modeButtons($('mode-pick')); modeButtons($('zd-mode'));
  function setMode(m) {
    mode = adultOpen ? R.mode(m) : 'kids'; store.set('chinchiro.mode', mode);
    renderStart();
  }
  function renderStart() {
    $('mode-row').hidden = !adultOpen; $('zd-mode').hidden = !adultOpen; // 解放するまでモードの切替は出さない
    document.body.classList.toggle('mode-adult', mode === 'adult'); // おとなモードは落ち着いた配色・手書き風（キッズはビビッド）
    document.body.classList.toggle('mode-kids', mode !== 'adult');
    for (const b of document.querySelectorAll('#mode-pick button')) b.classList.toggle('on', b.dataset.mode === mode);
    const n = R.zukanCount(zukan);
    $('btn-zukan').textContent = `📖 モンスター図鑑（${n.have}/${n.total}）`;
  }

  /* ---------- 先攻・後攻決めルーレット（第16弾：スタート後に全画面で。お題を出すだけ。先攻はいつもブルーファースト） ---------- */
  // お題がくるくる回って（1.1秒）止まり、結果をバーストで出して（0.7秒）バトルへ。合わせて2秒以内（1.8秒）。
  // タップでスキップ：回っている間なら結果へ、結果が出ていればすぐバトルへ。お題は表の中から等しい確率（R.pickRoulette）
  const RL_SPIN = 1100;
  let rlTopic = null, rl = null;
  // 第37弾：お題と結果の文字が長くて枠（画面）からはみ出すときは、収まるまで文字を小さくする
  function fitRl() {
    const t = $('rl-text'), reel = t.parentElement;
    t.style.fontSize = '';
    for (let s = 1; s > .5 && t.scrollWidth > reel.clientWidth - 36; s -= .05) t.style.fontSize = s.toFixed(2) + 'em';
    const r = $('rl-result'), box = $('roulette');
    if (r.hidden) return;
    r.style.fontSize = '';
    for (let i = 0; i < 12 && r.offsetWidth > box.clientWidth * .96; i++) r.style.fontSize = (parseFloat(getComputedStyle(r).fontSize) * .92).toFixed(1) + 'px';
  }
  function runRoulette(done) {
    endRoulette();
    const final = R.pickRoulette(Math.random(), rlTopic), box = $('roulette'), el = $('rl-text');
    const me = rl = { done, final, timer: 0, stage: 'spin', skipped: false };
    box.hidden = false; box.classList.remove('stopped'); $('rl-result').hidden = true; $('rl-skip').textContent = 'タップでスキップ ▶';
    const t0 = performance.now();
    const tick = () => { // だんだん遅くなるシャッフル表示
      if (rl !== me) return;
      const el2 = performance.now() - t0, k = el2 / RL_SPIN;
      if (k >= 1) return rlStop(me);
      el.textContent = R.ROULETTE[Math.floor(Math.random() * R.ROULETTE.length)];
      fitRl(); replay(el);
      me.timer = setTimeout(tick, Math.min(45 + 170 * k * k, RL_SPIN - el2)); // 止まる時刻はこえない
    };
    tick();
  }
  function rlStop(me) { // 止まった：お題と「この人がブルーファースト（先攻）！」のバースト
    clearTimeout(me.timer);
    me.stage = 'result'; rlTopic = me.final;
    $('rl-text').textContent = me.final; fitRl(); replay($('rl-text'));
    $('roulette').classList.add('stopped');
    $('rl-result').hidden = false; fitRl(); replay($('rl-result'));
    track('roulette_shown', { topic: me.final, skipped: me.skipped });
    me.shownAt = performance.now(); // 第26弾：結果は自動で進めず、タップで次へ（出た瞬間に消えてわかりにくかった）
    $('rl-skip').textContent = 'タップで次へ ▶';
  }
  function rlEnd(me) {
    if (rl !== me) return;
    clearTimeout(me.timer); rl = null;
    $('roulette').hidden = true;
    me.done();
  }
  function endRoulette() { if (rl) { clearTimeout(rl.timer); rl = null; } $('roulette').hidden = true; }
  $('roulette').onclick = () => {
    if (!rl) return;
    if (rl.stage === 'spin') { rl.skipped = true; rlStop(rl); } else if (performance.now() - rl.shownAt > 600) rlEnd(rl); // 結果が出た直後の連打では進まない
  };

  /* ---------- おとなモードの解放：タイトル画面で スワイプ 上上下下左右左右 → タップ タップ ---------- */
  // 成功したときだけ音を鳴らす（素材は使わず WebAudio で）。失敗は音も表示もなく、最初から（R.konamiStep）
  let konami = 0, touch0 = null;
  function konamiInput(x) {
    if (adultOpen || $('screen-start').hidden) return;
    const r = R.konamiStep(konami, x);
    konami = r.progress;
    if (r.done) unlockAdult();
  }
  function unlockAdult() {
    adultOpen = true; konami = 0;
    store.set('chinchiro.adult', true);
    chime();
    renderStart();
    const u = $('unlock'); u.hidden = false; replay(u.firstElementChild);
    setTimeout(() => { u.hidden = true; }, 1600);
    track('adult_unlock', {});
  }
  function chime() { // ピロリロリン（4音）
    try {
      const AC = window.AudioContext || window.webkitAudioContext, ac = new AC(), t = ac.currentTime + .02;
      [659, 784, 988, 1319].forEach((f, i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'square'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t + i * .09); g.gain.linearRampToValueAtTime(.12, t + i * .09 + .01); g.gain.exponentialRampToValueAtTime(.001, t + i * .09 + .22);
        o.connect(g); g.connect(ac.destination); o.start(t + i * .09); o.stop(t + i * .09 + .24);
      });
      setTimeout(() => ac.close && ac.close(), 1000);
    } catch (e) { /* 音が出せなくても解放はする */ }
  }
  // スワイプとタップを拾う。ボタン（スタート・図鑑など）の上で始まった操作は数えない（ボタンはふつうに押せる）
  const startEl = $('screen-start');
  const gStart = (x, y, target) => { touch0 = target.closest('button, a, .seg, .modal') ? null : { x, y, t: performance.now() }; };
  const gEnd = (x, y) => {
    if (!touch0) return;
    const d = performance.now() - touch0.t, dir = R.swipeDir(x - touch0.x, y - touch0.y);
    touch0 = null;
    konamiInput(d > 1200 ? null : dir); // ゆっくりすぎる操作・斜めは失敗
  };
  startEl.addEventListener('touchstart', e => { const p = e.changedTouches[0]; gStart(p.clientX, p.clientY, e.target); }, { passive: true });
  let lastTouch = 0; // タッチのあとに来るマウスのまねイベントは数えない
  startEl.addEventListener('touchend', e => { const p = e.changedTouches[0]; gEnd(p.clientX, p.clientY); lastTouch = performance.now(); }, { passive: true });
  startEl.addEventListener('touchcancel', () => { touch0 = null; }, { passive: true });
  startEl.addEventListener('mousedown', e => { if (performance.now() - lastTouch > 800) gStart(e.clientX, e.clientY, e.target); }); // パソコンではマウスのドラッグで
  startEl.addEventListener('mouseup', e => { if (performance.now() - lastTouch > 800) gEnd(e.clientX, e.clientY); });

  /* ---------- モンスター図鑑 ---------- */
  function openZukan() {
    const n = R.zukanCount(zukan);
    $('zukan-count').textContent = `${n.have}/${n.total}`;
    $('zukan-bar').style.width = (n.have / n.total * 100) + '%';
    const list = $('zukan-list'); list.innerHTML = '';
    for (const x of R.zukanList(zukan)) {
      const row = document.createElement('button');
      row.className = 'zk-row' + (x.registered ? '' : ' unknown');
      row.innerHTML = `<span class="zk-no">No.${String(x.no).padStart(2, '0')}</span><span class="zk-name"></span>`; // 第34弾：役のテキストは出さない
      row.querySelector('.zk-name').textContent = x.name;
      row.onclick = () => openZukanDetail(x.key, mode);
      list.appendChild(row);
    }
    openModal('dlg-zukan');
    track('zukan_open', { registered: n.have, total: n.total });
  }
  // 詳細：モードの切替ボタンで説明文とイラストが切り替わる（ここでの切替は見るだけ。保存したモードは変えない）
  function openZukanDetail(key, m) {
    const d = R.zukanDetail(zukan, key, m);
    $('zd-no').textContent = 'No.' + String(d.no).padStart(2, '0');
    $('zd-name').textContent = d.name;
    $('zd-text').textContent = d.text;
    setArt($('zd-art'), R.MONSTERS[d.no - 1], d.mode, d.registered);
    for (const b of document.querySelectorAll('#zd-mode button')) {
      b.classList.toggle('on', b.dataset.mode === d.mode);
      b.onclick = () => openZukanDetail(key, b.dataset.mode);
    }
    openModal('dlg-zukan-detail');
  }

  /* ---------- ボタン ---------- */
  $('btn-start').onclick = newGame;
  $('btn-rolled').onclick = () => { if (phase === 'banner' && !game.over) beginTurn(); }; // 振り終わったら、カメラ映像と認識を開始
  for (const b of document.querySelectorAll('#mode-pick button')) b.onclick = () => setMode(b.dataset.mode);
  $('btn-zukan').onclick = openZukan;
  $('menu-zukan').onclick = () => { closeModal('dlg-menu'); openZukan(); };
  $('zukan-close').onclick = () => { closeModal('dlg-zukan'); renderStart(); };
  $('zd-close').onclick = () => closeModal('dlg-zukan-detail');
  // 第29弾：上の枠のモンスターの顔をタップすると図鑑のポップアップ
  for (let i = 0; i < 2; i++) $('f-' + i).querySelector('.f-mon').onclick = () => { const m = game.mon[i]; if (m) openZukanDetail(m.key, mode); };
  $('btn-again').onclick = newGame;
  $('btn-top').onclick = () => show('screen-start');
  // 遊び方：1枚絵2枚（あそびかた／やくいちらん）をタブで切り替え。開くたびに「あそびかた」から
  function howtoTab(tab) {
    document.querySelectorAll('#howto-tabs button').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    $('howto-img-howto').hidden = tab !== 'howto'; $('howto-img-yaku').hidden = tab !== 'yaku';
    $('dlg-howto').querySelector('.sheet').scrollTop = 0;
  }
  document.querySelectorAll('#howto-tabs button').forEach(b => { b.onclick = () => howtoTab(b.dataset.tab); });
  const openHowto = () => { howtoTab('howto'); openModal('dlg-howto'); };
  $('btn-howto').onclick = openHowto;
  $('howto-close').onclick = () => closeModal('dlg-howto');
  $('btn-rules').onclick = () => { openModal('dlg-rules'); $('dlg-rules').querySelector('.sheet').scrollTop = 0; };
  $('rules-close').onclick = () => closeModal('dlg-rules');
  $('btn-ok').onclick = () => {
    if (performance.now() < lockUntil) return;
    if (confirmed) attack(confirmed.dice.map(d => d.value), 'camera');
  };
  $('btn-reread').onclick = reread;
  $('btn-clear-taps').onclick = () => {
    if (!still) return;
    still.hints = []; still.reading = null; confirmed = null;
    showStill(); renderRead(); setTimeout(readStill, 0);
  };
  $('btn-input').onclick = openFix;
  $('show').onclick = () => { if (showRun) showRun.next(); }; // 演出はタップでスキップ（終わったら「次へ」を押すまで止まったまま）
  $('show-next').onclick = e => { e.stopPropagation(); nextTurn(); };
  $('skipnote-next').onclick = leaveSkipNote;
  $('fix-cancel').onclick = () => closeModal('dlg-fix');
  $('fix-ok').onclick = () => {
    if (!fix.every(Boolean)) return;
    closeModal('dlg-fix');
    attack(fix.slice(), 'manual');
  };
  $('btn-debug').onclick = () => {
    showDebug = !showDebug;
    $('btn-debug').textContent = '表示:' + (showDebug ? 'ON' : 'OFF');
    if (!showDebug) octx.clearRect(0, 0, overlay.width, overlay.height);
  };
  $('btn-menu').onclick = () => openModal('dlg-menu');
  $('menu-close').onclick = () => closeModal('dlg-menu');
  $('menu-howto').onclick = () => { closeModal('dlg-menu'); openHowto(); };
  $('menu-camera').onclick = () => { closeModal('dlg-menu'); stopCamera(); startCamera(); };
  $('menu-quit').onclick = () => { closeModal('dlg-menu'); show('screen-start'); };

  // ホーム画面に戻ってから復帰したとき、iOS はカメラを止めることがあるので取り直す
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || $('screen-battle').hidden) return;
    const track = camera.stream && camera.stream.getVideoTracks()[0];
    if (!track || track.readyState === 'ended') { stopCamera(); startCamera(); }
  });

  /* 背景（第22弾）：.vs は assets/ui/bg.jpg の1枚絵。CSS（style.css の .vs）だけで描く */

  // 初期状態：スタート画面だけ。演出やダイアログは hidden から始める
  show('screen-start');

  /* 第42弾：オフライン対応。sw.js を登録し、このページが使うファイルの URL（?v= 付きのそのまま）を集めて保存してもらう。
     一度ネットにつないで開けば、次からは通信なしでも起動して遊べる。ファイル（file:）で開いたときや、使えないブラウザでは何もしない */
  function warmOffline() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(reg => {
      const urls = new Set(['./']);
      document.querySelectorAll('script[src], link[rel="stylesheet"][href], img[src]')
        .forEach(el => urls.add(el.getAttribute('src') || el.getAttribute('href')));
      for (const sh of document.styleSheets) { // CSS の背景の絵（url(...)）
        let rules; try { rules = sh.cssRules; } catch (e) { continue; }
        for (const r of rules) for (const m of r.cssText.matchAll(/url\("?([^")]+)"?\)/g)) urls.add(m[1]);
      }
      for (const md of R.MODES) for (const m of R.MONSTERS) urls.add(R.artPath(m, md)); // 図鑑・召喚の絵（キッズ・おとなの両方）
      for (const md of R.MODES) for (const c of GA_P) urls.add(winSrc(md, c));        // WIN のキャラクター
      const list = [...urls].filter(u => u && !/^(data:|blob:|https?:|\/\/)/.test(u));
      if (reg.active) reg.active.postMessage({ type: 'warm', urls: list });
    }).catch(() => { /* 保存できなくても、ふつうに遊べる */ });
  }
  window.addEventListener('load', () => setTimeout(warmOffline, 1500));
})();
