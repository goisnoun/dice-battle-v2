#!/bin/sh
# 引数に数字を渡すと乱数の種が変わる（例: tests/run_all.sh 1）
# 全グループを並列で実行（Mac標準の jsc を使用。Node不要）
cd "$(dirname "$0")/.." || exit 1
J=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
OUT=$(mktemp -d)
seq 0 51 | xargs -P 8 -I{} sh -c "$J tests/run.js -- {} ${1:-0} > $OUT/{}.txt 2>&1"
for i in $(seq 0 51); do grep -v 合計 "$OUT/$i.txt"; done
cat "$OUT"/*.txt | awk '/^合計/{gsub(/[^0-9. ]/," "); n+=$1; ok+=$2; s+=$3; w+=$4; pok+=$5; ps+=$6; pw+=$7} END{printf "総計 %d枚: 期待どおり %d / 読めず(安全) %d / 誤読 %d  ｜安定昇格あり: 期待どおり %d / 読めず %d / 誤読 %d\n",n,ok,s,w,pok,ps,pw}'
