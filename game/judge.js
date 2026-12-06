// judge.js — ハモリ判定（検証版）
//
// 入力: pitch.js の detectPitch() が返すピッチ列、出題音の周波数、判定する時間範囲
// 出力: 有声率・音程（出題音との差。オクターブは無視）・当たり率・点数・判定
//
// 出題音が途中で変わる問題は analyseTake() が 1 音ごとの区間に分け、区間ごとに
// 「その区間の出題音をけずる → 声の高さを測る → その区間の当たりと比べる」を行って合算する。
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
  return {
    frames: total, voicedFrames: voiced, hitFrames: hit, unisonFrames: unison,
    voicedRatio, hitRatio, unisonRatio,
    medianHz: median(hz), medianCents: medC,
    nearestName: nearest ? nearest[1] : '', nearestDev: dev,
    score: Math.round(100 * hitRatio), verdict: verdictOf(voicedRatio, hitRatio, unisonRatio),
  };
}

/** 判定: 声が聞こえない／ハモれた／つられ／音がずれている */
export function verdictOf(voicedRatio, hitRatio, unisonRatio) {
  if (voicedRatio < 0.2) return 'silent';
  if (hitRatio >= 0.5) return 'harmony';
  if (unisonRatio >= 0.5) return 'unison';
  return 'off';
}

/**
 * 1 音のうち、判定に使う範囲を決める。
 *  - 最初の音: 歌い出しの猶予として、頭の 0.7 秒（短い音はその半分）を入れない
 *  - 2 音目以降: 音が変わった直後を入れない（音の長さの 4 割。0.22〜0.6 秒）
 *  - 次の音がある場合: 終わりの 0.1 秒（1.5 秒より短い音は 0.05 秒）を入れない
 *  - 0.5 秒より短い音は判定しない（うたの 8 分音符など）
 * @returns {{ judged: boolean, skip: number, tail: number }}
 */
export function judgeWindow(seconds, index, count) {
  if (seconds < 0.5) return { judged: false, skip: 0, tail: 0 };
  const skip = index === 0 ? Math.min(0.7, seconds * 0.5) : Math.max(0.22, Math.min(0.6, seconds * 0.4));
  const tail = index < count - 1 ? (seconds >= 1.5 ? 0.1 : 0.05) : 0;
  return { judged: true, skip, tail };
}

function energy(x, a, b) { let s = 0; a = Math.max(0, a | 0); b = Math.min(x.length, b | 0); for (let i = a; i < b; i++) s += x[i] * x[i]; return { sum: s, n: Math.max(0, b - a) }; }

/**
 * 1 回の録音を、出題音 1 音ごとの区間に分けて判定し、合算する。
 * @param o.pcm, o.sampleRate  録音
 * @param o.toneOffset         録音の中で出題音が始まる時刻（秒）
 * @param o.notes              出題音の並び [{ fRef, seconds, targets:[{cents}] }]
 * @param o.detectPitch        pitch.js の detectPitch（このファイルは pitch.js を読み込まない）
 * @param o.useNotch           出題音をけずってから測るか
 */
export function analyseTake({ pcm, sampleRate: sr, toneOffset, notes, tol = 40, detectPitch, useNotch = true, preRoll = 0.2 }) {
  const segments = [];
  let t = toneOffset, frames = 0, voiced = 0, hit = 0, unison = 0, rawSum = 0, restSum = 0, n = 0;
  notes.forEach((note, k) => {
    const segStart = t, segEnd = t + note.seconds; t = segEnd;
    // この音の少し前から終わりまでだけを取り出す（前の音やそれ以前の音を解析に入れない）
    const s0 = Math.max(0, Math.floor((segStart - preRoll) * sr));
    const s1 = Math.min(pcm.length, Math.ceil((segEnd + 0.05) * sr));
    const slice = pcm.subarray(s0, Math.max(s0, s1));
    const notched = notchReference(slice, sr, note.fRef);
    const track = detectPitch(useNotch ? notched : slice, sr);
    for (let i = 0; i < track.times.length; i++) track.times[i] += s0 / sr; // 録音全体の時刻に戻す
    const w = judgeWindow(note.seconds, k, notes.length);
    const tStart = segStart + w.skip, tEnd = w.judged ? segEnd - w.tail : segStart + w.skip; // 判定しない音は長さ 0 の範囲
    const j = judgeHarmony(track, note.fRef, { tStart, tEnd: w.judged ? tEnd : -Infinity, targets: note.targets.map((x) => x.cents), tol });
    frames += j.frames; voiced += j.voicedFrames; hit += j.hitFrames; unison += j.unisonFrames;
    const a = tStart * sr - s0, b = tEnd * sr - s0;
    const e1 = energy(slice, a, b), e2 = energy(notched, a, b);
    rawSum += e1.sum; restSum += e2.sum; n += e1.n;
    segments.push({ note, segStart, segEnd, tStart, tEnd, judged: w.judged, track, j });
  });
  const voicedRatio = frames ? voiced / frames : 0, hitRatio = frames ? hit / frames : 0, unisonRatio = frames ? unison / frames : 0;
  const raw = n ? Math.sqrt(rawSum / n) : 0, rest = n ? Math.sqrt(restSum / n) : 0;
  return {
    frames, voicedRatio, hitRatio, unisonRatio,
    score: Math.round(100 * hitRatio), verdict: verdictOf(voicedRatio, hitRatio, unisonRatio),
    segments, useNotch,
    levels: { raw, rest, ref: Math.sqrt(Math.max(0, raw * raw - rest * rest)) }, // ref: 出題音の回り込み（目安）
  };
}

/**
 * 録音に回り込んだ出題音の「鳴り始め」を探し、録音の中で出題音が始まった時刻を返す（音のずれの自動測定）。
 *
 * 歌う人は、スピーカーから実際に聞こえた出題音に合わせて歌う。その出題音もマイクに入り、声と同じ遅れで
 * 録音される。だから録音の中の出題音の鳴り始めが、声を重ねるときの正しい基準になる。
 * ブラウザが返す遅れの値（outputLatency など）にはマイク側の遅れが入っておらず、端末によっては大きくずれる。
 *
 * 方法: 出題音の周波数だけを取り出した強さ（複素復調＋三角窓の平滑）を 0.5 ms ごとに求め、
 *  1) 出題音の前の静かな部分（雑音）と、出題音が鳴っている部分の強さの比が 18 dB 以上あるか確かめる
 *  2) 雑音と鳴っている強さの中間（対数）を最初に超えた時刻を大まかな鳴り始めとする
 *  3) その直後 0.05〜0.15 秒の強さの半分を超えた時刻を求め、立ち上がり（rampSec）の半分を引く
 *  4) 見つけた音が本当に出題音の高さか確かめる。鳴り始めの 0.08〜0.2 秒後を、長い三角窓（±40 ms）で
 *     出題音の周波数に合わせて取り出し、その位相が回る速さ（＝周波数の差）が 4 Hz 以内であること。
 *     イヤホンで回り込みが無いときに、ほかの高さで歌った声の立ち上がりを出題音と取り違えないため。
 *     長い窓にするのは、回り込みより大きい声が近い高さ（例：ラに対するド）で重なっても影響を受けにくくするため
 * 回り込みが小さい（イヤホン、エコーキャンセル）ときは ok: false を返す。呼ぶ側は見積もりを使う。
 *
 * @param pcm, sampleRate  録音
 * @param fRef             最初の出題音の周波数
 * @param tExpect          ずれがゼロなら出題音が始まるはずの、録音の中の時刻（秒）
 * @param o.maxLate        探す範囲（tExpect から何秒後まで）
 * @param o.rampSec        出題音の立ち上がりの長さ（アプリは 0.04 秒で直線的に大きくする）
 * @returns {{ ok: boolean, offset: number|null, snrDb: number, reason: string }}
 */
export function findToneOnset(pcm, sr, fRef, tExpect, { maxLate = 0.8, rampSec = 0.04 } = {}) {
  const fail = (reason, snrDb = 0) => ({ ok: false, offset: null, snrDb, reason });
  const noiseFrom = Math.max(0, tExpect - 0.28), noiseTo = tExpect - 0.03;
  if (noiseTo - noiseFrom < 0.08) return fail('出題音の前の録音が短い');
  const L = Math.max(8, Math.round(sr * 4 / fRef));   // 4 周期の箱型窓を 2 回（三角窓）
  const a = Math.max(0, Math.floor(noiseFrom * sr) - 2 * L);
  const b = Math.min(pcm.length, Math.ceil((tExpect + maxLate + 0.25) * sr) + 2 * L);
  if (b - a < 4 * L) return fail('録音が短い');
  const n = b - a, w = 2 * Math.PI * fRef / sr;
  const re = new Float64Array(n + 1), im = new Float64Array(n + 1); // 1 回目の累積和
  for (let i = 0; i < n; i++) { const v = pcm[a + i], ph = w * (a + i); re[i + 1] = re[i] + v * Math.cos(ph); im[i + 1] = im[i] + v * Math.sin(ph); }
  const re1 = new Float64Array(n + 1), im1 = new Float64Array(n + 1);  // 箱型窓 1 回目の値の累積和
  for (let i = 0; i < n; i++) {
    const j0 = Math.max(0, i - L + 1);
    re1[i + 1] = re1[i] + (re[i + 1] - re[j0]) / L; im1[i + 1] = im1[i] + (im[i + 1] - im[j0]) / L;
  }
  const delay = L - 1;                    // 2 回の箱型窓の遅れ（中心に戻す）
  const step = Math.max(1, Math.round(sr / 2000));
  const times = [], env = [];
  for (let i = 2 * L; i < n; i += step) {
    const r = (re1[i + 1] - re1[i + 1 - L]) / L, q = (im1[i + 1] - im1[i + 1 - L]) / L;
    times.push((a + i - delay) / sr); env.push(Math.hypot(r, q));
  }
  const pick = (t0, t1) => { const v = []; for (let k = 0; k < times.length; k++) if (times[k] >= t0 && times[k] <= t1) v.push(env[k]); return v; };
  const pct = (v, p) => { if (!v.length) return 0; const s = v.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const noise = Math.max(1e-9, pct(pick(noiseFrom, noiseTo), 0.5));
  const loud = pct(pick(tExpect, tExpect + maxLate), 0.95);
  const snrDb = 20 * Math.log10(loud / noise);
  if (snrDb < 18) return fail('出題音の回り込みが小さい', snrDb);
  const firstAbove = (from, thr, hold) => {
    for (let k = 0; k < times.length; k++) {
      if (times[k] < from || env[k] < thr) continue;
      let stay = true;
      for (let m = k; m < times.length && times[m] < times[k] + hold; m++) if (env[m] < thr) { stay = false; break; }
      if (stay) return k;
    }
    return -1;
  };
  const k1 = firstAbove(tExpect - 0.05, Math.sqrt(noise * loud), 0.02);
  if (k1 < 0 || times[k1] > tExpect + maxLate) return fail('鳴り始めが見つからない', snrDb);
  const plateau = pct(pick(times[k1] + 0.05, times[k1] + 0.15), 0.5);
  const k2 = firstAbove(times[k1] - 0.05, plateau * 0.5, 0.01);
  if (k2 < 0) return fail('鳴り始めが見つからない', snrDb);
  let t = times[k2];
  if (k2 > 0 && env[k2] > env[k2 - 1]) t = times[k2 - 1] + (times[k2] - times[k2 - 1]) * (plateau * 0.5 - env[k2 - 1]) / (env[k2] - env[k2 - 1]);
  const offset = t - rampSec / 2;
  if (offset < tExpect - 0.05 || offset > tExpect + maxLate) return fail('鳴り始めが範囲の外', snrDb);
  // 4) 出題音の高さか確かめる
  const half = Math.round(0.04 * sr), hop = 0.005;
  let cr = 0, ci = 0, pr = 0, pi = 0, first = true;
  for (let c = offset + 0.08; c <= offset + 0.2 + 1e-9; c += hop) {
    const ic = Math.round(c * sr);
    if (ic - half < 0 || ic + half >= pcm.length) break;
    let r = 0, q = 0;
    for (let m = -half; m <= half; m++) { const v = pcm[ic + m] * (1 - Math.abs(m) / half), ph = w * (ic + m); r += v * Math.cos(ph); q -= v * Math.sin(ph); }
    if (!first) { cr += r * pr + q * pi; ci += q * pr - r * pi; }
    pr = r; pi = q; first = false;
  }
  const freqDiff = Math.abs(Math.atan2(ci, cr)) / (2 * Math.PI * hop);
  if (!(freqDiff <= 4)) return fail(`見つけた音が出題音の高さでない（${freqDiff.toFixed(0)} Hz ちがう）`, snrDb);
  return { ok: true, offset, snrDb, freqDiff, reason: '' };
}
