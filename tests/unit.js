// ルール・座標変換・多数決の単体テスト
// 使い方: /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/unit.js
load('rules.js'); load('vision.js');
let fail = 0, n = 0;
function eq(name, got, want) { n++; const g = JSON.stringify(got), w = JSON.stringify(want); if (g !== w) { fail++; print('NG ' + name + ': ' + g + ' != ' + w); } }
const { calcDamage, formula } = DiceRules;
eq('通常', calcDamage([3, 5], null).damage, 8);
eq('初回はリンクなし', calcDamage([3, 5], null).linkMult, 1);
eq('揃い目', calcDamage([4, 4], [1, 2]).damage, 16);
eq('リンク', calcDamage([2, 5], [5, 6]).damage, 14);
eq('揃い目+リンク', calcDamage([6, 6], [6, 1]).damage, 48);
eq('リンクは目の一致', calcDamage([1, 2], [3, 4]).linkMult, 1);
eq('内訳', formula(calcDamage([3, 3], [3, 1])), '(3+3) × 揃い目2 × リンク2 = 24');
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
print(`単体テスト ${n - fail}/${n} 合格`);
