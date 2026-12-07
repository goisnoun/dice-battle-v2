/*
 * rules.js — ゲームのルール（画面やカメラに関係しない計算だけ）
 *
 * ダメージ ＝ 出目の合計 × 揃い目倍率 × リンク倍率
 *   揃い目倍率：2個が同じ目なら ×2、違えば ×1
 *   リンク倍率：自分の目のどれかが、相手が直前のターンに出した目のどれかと一致したら ×2（初回は ×1）
 */
(function (root) {
  'use strict';
  const MAX_HP = 30;

  function calcDamage(dice, opponentLast) {
    const sum = dice[0] + dice[1];
    const sameMult = dice[0] === dice[1] ? 2 : 1;
    const linked = Array.isArray(opponentLast) && opponentLast.length > 0 && dice.some(d => opponentLast.includes(d));
    const linkMult = linked ? 2 : 1;
    return { dice: dice.slice(), sum, sameMult, linkMult, damage: sum * sameMult * linkMult, linked, same: sameMult === 2 };
  }

  // 計算の内訳（画面表示用）例: "(3+3) × 揃い目2 × リンク2 = 24"
  function formula(r) {
    return `(${r.dice[0]}+${r.dice[1]}) × 揃い目${r.sameMult} × リンク${r.linkMult} = ${r.damage}`;
  }

  root.DiceRules = { MAX_HP, calcDamage, formula };
})(typeof globalThis !== 'undefined' ? globalThis : this);
