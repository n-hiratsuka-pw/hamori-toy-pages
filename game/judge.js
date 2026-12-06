// judge.js — ハモリ判定（検証用スパイク）
//
// 入力: pitch.js の detectPitch() が返すピッチ列、出題音の周波数、判定する時間範囲
// 出力: 有声率・音程（出題音との差。オクターブは無視）・当たり率・点数・判定
//
// 判定の考え方
//  - 声の高さ f0 と出題音 fRef の差をセントにし、オクターブを畳んで 0〜1200 にする
//  - 目標の音程（例: 長3度=400、完全5度=700）から ±tol セント以内のフレームを「当たり」
//  - 0 セント付近（同じ音・オクターブ違い）は「つられ」

export const INTERVAL_NAMES = [
  [0, 'おなじ音'], [100, '短2度'], [200, '長2度'], [300, '短3度'], [400, '長3度'], [500, '完全4度'],
  [600, '増4度'], [700, '完全5度'], [800, '短6度'], [900, '長6度'], [1000, '短7度'], [1100, '長7度'],
];

/** 出題音との差（セント、オクターブを畳んで 0〜1200） */
export function foldedCents(f0, fRef) {
  const c = 1200 * Math.log2(f0 / fRef);
  return ((c % 1200) + 1200) % 1200;
}

/** 円周上（1200 で一周）の差。-600〜+600 */
export function centsDiff(a, b) {
  let d = (a - b) % 1200;
  if (d > 600) d -= 1200;
  if (d < -600) d += 1200;
  return d;
}

/** 出題音とその倍音だけを細く削る（スピーカーからマイクへの回り込み対策） */
export function notchReference(pcm, sampleRate, fRef, { q = 30, maxHz = 5000, passes = 2 } = {}) {
  let x = pcm;
  for (let k = 1; k * fRef <= maxHz; k++) {
    const w0 = 2 * Math.PI * (k * fRef) / sampleRate;
    const alpha = Math.sin(w0) / (2 * q);
    const cosw = Math.cos(w0);
    const a0 = 1 + alpha;
    const b0 = 1 / a0, b1 = -2 * cosw / a0, b2 = 1 / a0, a1 = -2 * cosw / a0, a2 = (1 - alpha) / a0;
    for (let p = 0; p < passes; p++) {
      const y = new Float32Array(x.length);
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < x.length; i++) {
        const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
      }
      x = y;
    }
  }
  return x;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = Array.from(arr).sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * @param track  detectPitch() の戻り値
 * @param fRef   出題音（Hz）
 * @param opt.tStart, opt.tEnd  判定する時間範囲（秒）
 * @param opt.targets  当たりとする音程（セント）の配列
 * @param opt.tol      許容幅（±セント）
 */
export function judgeHarmony(track, fRef, { tStart = 0, tEnd = Infinity, targets = [400, 700], tol = 40 } = {}) {
  let total = 0, voiced = 0, hit = 0, unison = 0;
  const cents = [], hz = [];
  for (let i = 0; i < track.f0.length; i++) {
    const t = track.times[i];
    if (t < tStart || t > tEnd) continue;
    total++;
    const f = track.f0[i];
    if (!(f > 0)) continue;
    voiced++;
    const c = foldedCents(f, fRef);
    cents.push(c); hz.push(f);
    if (Math.abs(centsDiff(c, 0)) <= tol) unison++;
    if (targets.some((tg) => Math.abs(centsDiff(c, tg)) <= tol)) hit++;
  }
  // 中央値は円周上で取る（0 と 1200 の境目をまたぐ場合に備え、最頻の半音を基準に寄せる）
  let medC = 0, nearest = null, dev = 0;
  if (cents.length) {
    const bins = new Array(12).fill(0);
    for (const c of cents) bins[Math.round(c / 100) % 12]++;
    const center = bins.indexOf(Math.max(...bins)) * 100;
    medC = ((center + median(cents.map((c) => centsDiff(c, center)))) % 1200 + 1200) % 1200;
    const idx = Math.round(medC / 100) % 12;
    nearest = INTERVAL_NAMES[idx];
    dev = centsDiff(medC, nearest[0]);
  }
  const voicedRatio = total ? voiced / total : 0;
  const hitRatio = total ? hit / total : 0;
  const unisonRatio = total ? unison / total : 0;
  let verdict;
  if (voicedRatio < 0.2) verdict = 'silent';
  else if (hitRatio >= 0.5) verdict = 'harmony';
  else if (unisonRatio >= 0.5) verdict = 'unison';
  else verdict = 'off';
  return {
    frames: total, voicedRatio, hitRatio, unisonRatio,
    medianHz: median(hz), medianCents: medC,
    nearestName: nearest ? nearest[1] : '', nearestDev: dev,
    score: Math.round(100 * hitRatio), verdict,
  };
}
