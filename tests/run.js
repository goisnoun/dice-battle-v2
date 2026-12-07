// 使い方（Macのターミナル）: cd ~/dice-battle-v2 && /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/run.js
if (typeof arguments !== 'undefined' && arguments[1]) globalThis.SEED_OFFSET = Number(arguments[1]); // 2番目の引数：乱数の種を変える
load('vision.js'); load('tests/synth.js'); load('tests/cases.js');
const only = (typeof arguments !== 'undefined' && arguments[0]) ? arguments[0].split(',').map(Number) : null; // 例: -- 0,3 で番号指定（詳細も出る）
let T = { ok: 0, safe: 0, wrong: 0, n: 0 }, time = 0;
function run(g, neg) {
  const c = { ok: 0, safe: 0, wrong: 0 }, notes = [];
  for (let i = 0; i < g.n; i++) {
    const { opt, expect } = g.make(i), img = Synth.render(opt), t0 = preciseTime();
    const r = DiceVision.analyze(img); time += preciseTime() - t0; T.n++;
    const vals = r.dice.map(d => d.value).sort(), can = vals.length === 2 && !r.unknown.length;
    const got = vals.join(',') + (r.unknown.length ? ' ?x' + r.unknown.length : '');
    let k;
    if (neg) k = can ? 'wrong' : 'ok';
    else if (!can) k = 'safe';
    else k = vals.join() === expect.slice().sort().join() ? 'ok' : 'wrong';
    c[k]++; T[k]++;
    if (k !== 'ok') notes.push(`${k === 'wrong' ? '★WRONG' : 'safe'} #${i}[${opt.bg}] 正解${expect} 結果「${got}」`);
  }
  print(`${g.name}: OK ${c.ok}/${g.n}  読めず(押せない) ${c.safe}  誤読 ${c.wrong}`);
  if (only) notes.forEach(s => print('    ' + s));
  else notes.filter(s => s[0] === '★').forEach(s => print('    ' + s));
}
const ALL = Cases.GROUPS.map(g => [g, false]).concat(Cases.NEG.map(g => [g, true]));
ALL.forEach(([g, neg], k) => { if (!only || only.includes(k)) run(g, neg); });
print(`合計 ${T.n}枚: 期待どおり ${T.ok} / 読めず(安全) ${T.safe} / 誤読 ${T.wrong}   解析 平均 ${(time / T.n * 1000).toFixed(1)}ms`);
