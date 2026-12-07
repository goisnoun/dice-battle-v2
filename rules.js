/*
 * rules.js — ゲームのルール（画面やカメラに関係しない計算だけ）
 *
 * サイコロは3個。ダメージ ＝ 出目の合計 × 役倍率（チンチロ準拠）
 *   ピンゾロ（1・1・1）         ×5（超必殺技）
 *   ゾロ目（3つ同じ目）          ×3
 *   シゴロ（4・5・6）           ×2
 *   目あり（ペア＋残り1個）       ×1 ＋ 残りの目（＝「目」）の数だけ追加ダメージ
 *   役なし                     ×1
 *   ヒフミ（1・2・3）           ×0.5（切り上げ）
 * オプション「大きいサイコロ×2」：いちばん大きいサイコロの目を2倍にし、役もその目で判定する（例：大きい3は6として扱う）
 */
(function (root) {
  'use strict';
  const MAX_HP = 50;
  const DICE = 3;

  // 役を決める。dice は3つの目（大きいサイコロ×2 のときは2倍した値も来る）
  function yaku(dice) {
    const s = dice.slice().sort((a, b) => a - b), [a, b, c] = s;
    if (a === 1 && b === 1 && c === 1) return { id: 'pinzoro', name: 'ピンゾロ', mult: 5 };
    if (a === b && b === c) return { id: 'zorome', name: 'ゾロ目', mult: 3 };
    if (a === 4 && b === 5 && c === 6) return { id: 'shigoro', name: 'シゴロ', mult: 2 };
    if (a === 1 && b === 2 && c === 3) return { id: 'hifumi', name: 'ヒフミ', mult: 0.5 };
    if (a === b || b === c) { const me = a === b ? c : a; return { id: 'me', name: `目あり（${me}の目）`, mult: 1, me }; }
    return { id: 'none', name: '役なし', mult: 1 };
  }

  // big: 2倍にするサイコロの番号（-1 / undefined ならなし）
  function calcDamage(dice, big) {
    const vals = dice.map((v, i) => (i === big ? v * 2 : v));
    const sum = vals.reduce((x, y) => x + y, 0), y = yaku(vals);
    const bonus = y.id === 'me' ? y.me : 0;
    const damage = Math.ceil(sum * y.mult) + bonus;
    return { dice: dice.slice(), vals, big: big >= 0 ? big : -1, sum, yaku: y, mult: y.mult, bonus, damage };
  }

  // 計算の内訳（画面表示用）例: "シゴロ！ 合計15 ×2 ＝ 30ダメージ"
  function formula(r) {
    const head = r.yaku.id === 'none' ? '役なし' : r.yaku.name + '！';
    const big = r.big >= 0 ? `（大きい${r.dice[r.big]}→${r.vals[r.big]}）` : '';
    if (r.yaku.id === 'me') return `${head} 合計${r.sum}${big} ＋ 目${r.bonus} ＝ ${r.damage}ダメージ`;
    if (r.yaku.id === 'none') return `${head} 合計${r.sum}${big} ＝ ${r.damage}ダメージ`;
    if (r.yaku.id === 'hifumi') return `${head} 合計${r.sum}${big} ×0.5 ＝ ${r.damage}ダメージ（半減）`;
    return `${head} 合計${r.sum}${big} ×${r.mult} ＝ ${r.damage}ダメージ`;
  }

  // 役ごとの召喚テキスト（モンスターの絵はまだない。文言だけ）
  // ※「チンチロモンスター」の略称は公式表記に使わない約束なので、ここでは「モンスター」と書く（MON を変えれば全部変わる）
  const MON = 'モンスター';
  const SUMMON = {
    pinzoro: { title: '超必殺技！', text: `伝説の${MON} あらわる！` },
    zorome: { title: 'ゾロ目！ ×3', text: `${MON}召喚！ 三つ子の力だ！` },
    shigoro: { title: 'シゴロ！ ×2', text: `${MON}召喚！ 4・5・6で突撃！` },
    me: { title: '目あり', text: `${MON}が目を光らせた！` },
    none: { title: '', text: '' },
    hifumi: { title: 'ヒフミ… ×0.5', text: `ヒフミ…${MON}がしょんぼりしている` }
  };

  root.DiceRules = { MAX_HP, DICE, MON, yaku, calcDamage, formula, SUMMON };
})(typeof globalThis !== 'undefined' ? globalThis : this);
