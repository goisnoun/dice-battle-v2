// ルール・座標変換・多数決の単体テスト
// 使い方: /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/unit.js
load('rules.js'); load('vision.js');
let fail = 0, n = 0;
function eq(name, got, want) { n++; const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { fail++; print('NG ' + name + ': ' + g + ' != ' + w); } }
const { calcDamage, formula, yaku } = DiceRules;
const Y = d => yaku(d).id, D = d => calcDamage(d).damage;
eq('ピンゾロ', [Y([1, 1, 1]), D([1, 1, 1])], ['pinzoro', 15]);
eq('ゾロ目', [Y([4, 4, 4]), D([4, 4, 4])], ['zorome', 36]);
eq('シゴロ（順不同）', [Y([6, 4, 5]), D([6, 4, 5])], ['shigoro', 30]);
eq('ヒフミ（切り上げ）', [Y([3, 1, 2]), D([3, 1, 2])], ['hifumi', 3]);
eq('目あり：残りが目', [Y([2, 5, 2]), yaku([2, 5, 2]).me, D([2, 5, 2])], ['me', 5, 14]);
eq('目あり：ペアが大きい', [yaku([6, 6, 1]).me, D([6, 6, 1])], [1, 14]);
eq('役なし', [Y([1, 3, 6]), D([1, 3, 6])], ['none', 10]);
eq('1・1・2は目あり', Y([1, 2, 1]), 'me');
eq('4・5・5はシゴロではない', Y([4, 5, 5]), 'me');
eq('内訳 シゴロ', formula(calcDamage([4, 5, 6])), 'シゴロ！ 合計15 ×2 ＝ 30ダメージ');
eq('内訳 目あり', formula(calcDamage([2, 2, 5])), '目あり（5の目）！ 合計9 ＋ 目5 ＝ 14ダメージ');
eq('内訳 ヒフミ', formula(calcDamage([1, 2, 3])), 'ヒフミ！ 合計6 ×0.5 ＝ 3ダメージ（半減）');
eq('内訳 役なし', formula(calcDamage([1, 3, 6])), '役なし 合計10 ＝ 10ダメージ');
// 役 → モンスター（対応表から引く）
const { summon, MONSTERS } = DiceRules, S = (d, r) => summon(yaku(d), r);
eq('ピンゾロ→ゴチサマ', [S([1, 1, 1]).name, S([1, 1, 1]).text], ['ゴチサマ', 'ゴチサマ あらわる！']);
eq('ゾロ目は目ごと', [2, 3, 4, 5, 6].map(v => S([v, v, v]).name), ['ニヤニヤドン', 'サンサンバード', 'ダンマリン', 'ニョーウイング', 'ロクロック']);
eq('ゾロ目の文言', S([6, 6, 6]).text, 'ロクロック召喚！');
eq('シゴロ→ジマンダー', S([5, 4, 6]).text, 'ジマンダー召喚！');
eq('目ありは目の数ごと', [[2, 2, 1], [1, 1, 2], [1, 1, 3], [1, 1, 4], [1, 1, 5], [1, 1, 6]].map(d => S(d).name), ['なんパンダ', 'ダジャレっクス', 'ミツメタイガー', 'ヨイショマン', 'ゴマスリーヌ', 'ベタベター']);
eq('ヒフミ→スヤスーヤン', S([3, 2, 1]).text, 'スヤスーヤンが眠ってしまった…');
eq('役なしは5体からランダム', [0, 0.25, 0.5, 0.75, 0.999].map(r => S([1, 3, 6], r).name), ['カラオケン', 'タイムリザード', 'ヨッパライオン', 'ムチャブリ', 'クライング']);
eq('役なしの文言に名前', S([1, 3, 6], 0).text, 'カラオケンがあらわれた…');
{ // 仮レギュラー19体がそろっていて、重複がない
  const names = []; for (const k in MONSTERS) { const m = MONSTERS[k]; if (m.name) names.push(m.name); for (const t of ['byFace', 'byMe']) if (m[t]) for (const v in m[t]) names.push(m[t][v]); if (m.list) names.push(...m.list); }
  eq('モンスターは19体・重複なし', [names.length, new Set(names).size], [19, 19]);
  eq('「チロモン」が文言に無い', JSON.stringify(MONSTERS).includes('チロモン'), false);
}
const { coverCrop, Vote } = DiceVision;
eq('横長映像→縦枠', coverCrop(1920, 1080, 800, 1000), { sx: 528, sy: 0, sw: 864, sh: 1080 });
eq('縦長映像→横枠', coverCrop(1080, 1920, 1000, 500), { sx: 0, sy: 690, sw: 1080, sh: 540 });
eq('同じ比率', coverCrop(1280, 720, 640, 360), { sx: 0, sy: 0, sw: 1280, sh: 720 });
const R = (vals, unk) => ({ dice: vals.map(v => ({ value: v })), unknown: unk ? [{}] : [] });
const v = new Vote(5, 3);
eq('1回目は未確定', v.push(R([3, 5])), null);
v.push(R([3, 6]));
eq('3,5が2回ではまだ未確定', v.push(R([5, 3])), null);
eq('3回そろったら確定', v.push(R([5, 3])).votes, 3);
v.reset();
[R([3, 5]), R([3, 5]), R([3, 5], 1), R([3, 5], 1), R([3, 5], 1)].forEach(r => v.push(r));
eq('?付きが多数なら?付き', v.push(R([3, 5], 1)).reading.unknown.length, 1);
// 安定昇格：「？」グループの目の数が0.5秒変わらなければ緑に
const { Stabilizer } = DiceVision;
const pip = (x, y, r) => ({ x, y, r: r || 10 });
const U = (pips, dice) => ({ dice: dice || [], unknown: [{ pips, box: [0, 0, 1, 1] }] });
const three = [pip(100, 100), pip(120, 120), pip(140, 140)];
let st = new Stabilizer();
eq('0秒は昇格しない', st.apply(U(three), 0).unknown.length, 1);
eq('0.3秒も昇格しない', st.apply(U(three), 300).unknown.length, 1);
const pr = st.apply(U(three, [{ value: 5 }]), 490);
eq('0.5秒（判定のゆらぎ込み）で昇格（3として緑）', [pr.unknown.length, pr.dice.map(d => d.value + (d.promoted ? '*' : '')).join()], [0, '3*,5']);
st = new Stabilizer();
st.apply(U(three), 0); st.apply(U(three.slice(0, 2)), 300);
eq('数が変わったら数え直し', st.apply(U(three.slice(0, 2)), 600).unknown.length, 1);
st = new Stabilizer();
st.apply(U(three), 0);
eq('大きく動いたら昇格しない', st.apply(U(three.map(p => pip(p.x + 25, p.y, 10))), 300).unknown.length, 1);
st = new Stabilizer();
const seven = Array.from({ length: 7 }, (_, i) => pip(100 + i * 20, 100));
st.apply(U(seven), 0); st.apply(U(seven), 300);
eq('7個以上は昇格しない', st.apply(U(seven), 600).unknown.length, 1);
st = new Stabilizer();
const mixed = [pip(100, 100, 6), pip(130, 130, 12)];
st.apply(U(mixed), 0); st.apply(U(mixed), 300);
eq('大きさがばらばらなグループは昇格しない', st.apply(U(mixed), 600).unknown.length, 1);
// 3個前提：2個以上が入っているはずのまとまり（multi）、ふちで切れた（edge）、目を取りこぼしている疑い（partial）は昇格しない
for (const flag of ['multi', 'edge', 'partial']) {
  st = new Stabilizer();
  const F = () => ({ dice: [], unknown: [Object.assign({ pips: three, box: [0, 0, 1, 1] }, { [flag]: true })] });
  st.apply(F(), 0); st.apply(F(), 300);
  eq(flag + ' は昇格しない', st.apply(F(), 600).unknown.length, 1);
}
eq('数えるのは既定で3個', DiceVision.VISION.DICE, 3);
print(`単体テスト ${n - fail}/${n} 合格`);
