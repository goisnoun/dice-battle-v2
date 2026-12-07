// 使い方（Macのターミナル）: cd ~/dice-battle-v2 && /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/run.js
if (typeof arguments !== 'undefined' && arguments[1]) globalThis.SEED_OFFSET = Number(arguments[1]); // 2番目の引数：乱数の種を変える
load('vision.js'); load('tests/synth.js'); load('tests/cases.js');
const only = (typeof arguments !== 'undefined' && arguments[0]) ? arguments[0].split(',').map(Number) : null; // 例: -- 0,3 で番号指定（詳細も出る）
function judge(r, expect) {
  const vals = r.dice.map(d => d.value).sort(), can = vals.length === 2 && !r.unknown.length;
  if (!expect) return can ? 'wrong' : 'ok';
  return !can ? 'safe' : vals.join() === expect.slice().sort().join() ? 'ok' : 'wrong';
}
// タップ位置：サイコロの上面の中心に、人の指のずれ（1辺の±30%ほど）を足して画像座標へ
function taps(opt, img, mode, i) {
  const R = Synth.rng(777 + i * 31), pt = (d, dx, dy) => img.project(d.x + dx, d.y + dy, 2 * d.half);
  const jitter = d => { const a = R() * 6.283, m = R() * 0.6 * d.half; return [Math.cos(a) * m, Math.sin(a) * m]; };
  const [A, B] = opt.dice;
  if (mode === 'first') return [pt(A, ...jitter(A))];
  if (mode === 'same') return [pt(A, ...jitter(A)), pt(A, ...jitter(A))];
  if (mode === 'off') { // サイコロから2個ぶん以上離れた机の上
    const cx = (A.x + B.x) / 2, cy = (A.y + B.y) / 2, a = R() * 6.283;
    return [img.project(cx + Math.cos(a) * 5, cy + Math.sin(a) * 5, 0), img.project(cx - Math.cos(a) * 5, cy - Math.sin(a) * 5, 0)];
  }
  return [pt(A, ...jitter(A)), pt(B, ...jitter(B))];
}
let P = { ok: 0, safe: 0, wrong: 0 };
let T = { ok: 0, safe: 0, wrong: 0, n: 0 }, time = 0;
function run(g, neg) {
  const c = { ok: 0, safe: 0, wrong: 0 }, notes = [];
  for (let i = 0; i < g.n; i++) {
    const { opt, expect } = g.make(i), img = Synth.render(opt), t0 = preciseTime();
    let r = DiceVision.analyze(img); time += preciseTime() - t0; T.n++;
    if (g.tap) { // タップなしの結果を記録してから、タップありで読み直す
      const b = judge(r, expect); g.before = g.before || { ok: 0, safe: 0, wrong: 0 }; g.before[b]++;
      r = DiceVision.analyze(img, { hints: taps(opt, img, g.tap, i) });
    }
    const vals = r.dice.map(d => d.value).sort(), can = vals.length === 2 && !r.unknown.length;
    const got = vals.join(',') + (r.unknown.length ? ' ?x' + r.unknown.length : '');
    const k = neg ? (can ? 'wrong' : 'ok') : judge(r, expect);
    c[k]++; T[k]++;
    const gone = x => expect && x.dice.length === 1 && !x.unknown.length; // もう1個が「？」にもならずに消えた
    if (gone(r)) c.gone = (c.gone || 0) + 1;
    // 安定昇格あり：同じ画像を0.3秒おきに3回見せた扱い（画像が動かないので、「？」は必ず昇格する＝いちばん甘い条件）
    const st = new DiceVision.Stabilizer(); let rp;
    for (const t of [0, 300, 600]) rp = st.apply(r, t);
    const kp = neg ? (rp.dice.length === 2 && !rp.unknown.length ? 'wrong' : 'ok') : judge(rp, expect);
    c['p_' + kp] = (c['p_' + kp] || 0) + 1; P[kp]++;
    if (gone(rp)) c.p_gone = (c.p_gone || 0) + 1;
    if (kp !== k) notes.push(`昇格で変化 #${i}[${opt.bg}] 正解${expect} 昇格なし${k}→昇格あり${kp}「${rp.dice.map(d => d.value + (d.promoted ? '*' : '')).sort()}${rp.unknown.length ? ' ?' : ''}」`);
    if (k !== 'ok') notes.push(`${k === 'wrong' ? '★WRONG' : 'safe'} #${i}[${opt.bg}] 正解${expect} 結果「${got}」`);
  }
  if (g.before) print(`${g.name}（タップなしだと: OK ${g.before.ok} / 読めず ${g.before.safe} / 誤読 ${g.before.wrong}）`);
  print(`${g.before ? '  → タップあり' : g.name}: OK ${c.ok}/${g.n}  読めず(押せない) ${c.safe}  誤読 ${c.wrong}${c.gone ? `（うち1個が消えた ${c.gone}）` : ''}   ｜安定昇格あり: OK ${c.p_ok || 0}  読めず ${c.p_safe || 0}  誤読 ${c.p_wrong || 0}${c.p_gone ? `（うち1個が消えた ${c.p_gone}）` : ''}`);
  if (only) notes.forEach(s => print('    ' + s));
  else notes.filter(s => s[0] === '★' || s.includes('→昇格ありwrong')).forEach(s => print('    ' + s));
}
const ALL = Cases.GROUPS.map(g => [g, false]).concat(Cases.NEG.map(g => [g, true]), Cases.TAP.map(g => [g, false]), (Cases.RED || []).map(g => [g, false]));
ALL.forEach(([g, neg], k) => { if (!only || only.includes(k)) run(g, neg); });
print(`合計 ${T.n}枚: 期待どおり ${T.ok} / 読めず(安全) ${T.safe} / 誤読 ${T.wrong}  ｜安定昇格あり: 期待どおり ${P.ok} / 読めず ${P.safe} / 誤読 ${P.wrong}   解析 平均 ${(time / T.n * 1000).toFixed(1)}ms`);
