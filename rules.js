/*
 * rules.js — ゲームのルール（画面やカメラに関係しない計算だけ）
 *
 * サイコロは同じ大きさの3個（お椀で振る）。ダメージ ＝ 出目の合計 × 役倍率（チンチロ準拠）
 *   ピンゾロ（1・1・1）         ×5（超必殺技）
 *   ゾロ目（3つ同じ目）          ×3
 *   シゴロ（4・5・6）           ×2
 *   目あり（ペア＋残り1個）       ×1 ＋ 残りの目（＝「目」）の数だけ追加ダメージ
 *   役なし                     ×1
 *   ヒフミ（1・2・3）           ×0.5（切り上げ）
 */
(function (root) {
  'use strict';
  const MAX_HP = 50;
  const DICE = 3;
  const TITLE = 'チンチロモンスター'; // 公式タイトル（略称は公式表記に使わない）

  // 役を決める。dice は3つの目
  function yaku(dice) {
    const s = dice.slice().sort((a, b) => a - b), [a, b, c] = s;
    if (a === 1 && b === 1 && c === 1) return { id: 'pinzoro', name: 'ピンゾロ', mult: 5 };
    if (a === b && b === c) return { id: 'zorome', name: 'ゾロ目', mult: 3, face: a };
    if (a === 4 && b === 5 && c === 6) return { id: 'shigoro', name: 'シゴロ', mult: 2 };
    if (a === 1 && b === 2 && c === 3) return { id: 'hifumi', name: 'ヒフミ', mult: 0.5 };
    if (a === b || b === c) { const me = a === b ? c : a; return { id: 'me', name: `目あり（${me}の目）`, mult: 1, me }; }
    return { id: 'none', name: '役なし', mult: 1 };
  }

  function calcDamage(dice) {
    const sum = dice.reduce((x, y) => x + y, 0), y = yaku(dice);
    const bonus = y.id === 'me' ? y.me : 0;
    const damage = Math.ceil(sum * y.mult) + bonus;
    return { dice: dice.slice(), sum, yaku: y, mult: y.mult, bonus, damage };
  }

  // 計算の内訳（画面表示用）例: "シゴロ！ 合計15 ×2 ＝ 30ダメージ"
  function formula(r) {
    const head = r.yaku.id === 'none' ? '役なし' : r.yaku.name + '！';
    if (r.yaku.id === 'me') return `${head} 合計${r.sum} ＋ 目${r.bonus} ＝ ${r.damage}ダメージ`;
    if (r.yaku.id === 'none') return `${head} 合計${r.sum} ＝ ${r.damage}ダメージ`;
    if (r.yaku.id === 'hifumi') return `${head} 合計${r.sum} ×0.5 ＝ ${r.damage}ダメージ（半減）`;
    return `${head} 合計${r.sum} ×${r.mult} ＝ ${r.damage}ダメージ`;
  }

  /* ---------- 役 → モンスターの対応表（ここだけ直せば名前・文言が全部変わる） ----------
   * モンスター名は仮レギュラー（デザイン段階で入れ替わる前提）。文言の {name} にモンスター名が入る。
   * 役なしは list からランダムに1体。 */
  const MONSTERS = {
    pinzoro: { name: 'ゴチサマ', title: '超必殺技！', text: '{name} あらわる！' },
    zorome: { title: 'ゾロ目！ ×3', text: '{name}召喚！', byFace: { 2: 'ニヤニヤドン', 3: 'サンサンバード', 4: 'ダンマリン', 5: 'ニョーウイング', 6: 'ロクロック' } },
    shigoro: { name: 'ジマンダー', title: 'シゴロ！ ×2', text: '{name}召喚！' },
    me: { title: '目あり', text: '{name}召喚！', byMe: { 1: 'なんパンダ', 2: 'ダジャレっクス', 3: 'ミツメタイガー', 4: 'ヨイショマン', 5: 'ゴマスリーヌ', 6: 'ベタベター' } },
    hifumi: { name: 'スヤスーヤン', title: 'ヒフミ… ×0.5', text: '{name}が眠ってしまった…' },
    none: { title: '役なし', text: '{name}があらわれた…', list: ['カラオケン', 'タイムリザード', 'ヨッパライオン', 'ムチャブリ', 'クライング'] }
  };

  // 役に対応するモンスターと文言。rand: 0〜1 の乱数（役なしの1体を選ぶ。テストでは固定できる）
  function summon(y, rand) {
    const m = MONSTERS[y.id];
    const name = m.name || (m.byFace && m.byFace[y.face]) || (m.byMe && m.byMe[y.me]) ||
      (m.list && m.list[Math.min(m.list.length - 1, Math.floor((rand === undefined ? Math.random() : rand) * m.list.length))]) || TITLE;
    const title = y.id === 'me' ? `目あり（${y.me}の目）` : m.title;
    return { id: y.id, name, title, text: m.text.replace('{name}', name) };
  }

  root.DiceRules = { MAX_HP, DICE, TITLE, yaku, calcDamage, formula, MONSTERS, summon };
})(typeof globalThis !== 'undefined' ? globalThis : this);
