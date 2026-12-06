// questions.js — 問題の定義（レベルごとの出題音・長さ・当たりの音・お手本）
//
// 音はすべてハ長調（ドレミファソラシ）の中で考える。♯ は出てこない。
//  レベル 1: 1 音を 3 秒のばす。出題音は ド レ ミ ファ ソ ラ（C4〜A4）からランダム。
//  レベル 2: 途中で音が変わる。となり合う 2 音を 2 秒ずつ（ド→レ、ミ→レ など 10 通り）からランダム。
//  うた（レベル 3）: 童謡のはじめのフレーズ。一覧からえらべる。速さは 3 段階（SONG_SPEEDS。標準は 1 拍 0.7 秒）。
//
// ハモリ（お手本のパターン。どれを歌っても当たり。オクターブ違いも当たり）。画面の名前はひらがな
//  うえ はもり（3 ど うえ）: 音階で 2 つ上（ド→ミ、レ→ファ）   もっと うえ（5 ど うえ）: 4 つ上（ド→ソ）
//  した はもり（3 ど した）: 2 つ下（ド→ラ、ミ→ド）           もっと した（4 ど した）: 3 つ下（ド→ソ。5 ど うえ と同じ音名で 1 オクターブ下）

const NOTE_NAMES = ['ド', 'ド♯', 'レ', 'レ♯', 'ミ', 'ファ', 'ファ♯', 'ソ', 'ソ♯', 'ラ', 'ラ♯', 'シ'];
const SCALE = [0, 2, 4, 5, 7, 9, 11]; // ハ長調

/** MIDI ノート番号 → 周波数（A4 = 69 = 440 Hz） */
export function midiToHz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
/** MIDI ノート番号 → 音名（オクターブは付けない） */
export function noteName(midi) { return NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12]; }

/** ハ長調の音階の上で steps 個ぶん動かす（+2 = 3 度上、-2 = 3 度下）。midi は音階の音であること */
export function diatonic(midi, steps) {
  const pc = ((midi % 12) + 12) % 12;
  const deg = SCALE.indexOf(pc);
  if (deg < 0) throw new Error(`音階にない音: ${midi}`);
  const idx = deg + steps;
  return (Math.floor(midi / 12) + Math.floor(idx / 7)) * 12 + SCALE[((idx % 7) + 7) % 7];
}

export const HARMONIES = [
  { id: 'up3', label: 'うえ はもり', interval: '3ど うえ', steps: 2 },
  { id: 'up5', label: 'もっと うえ', interval: '5ど うえ', steps: 4 },
  { id: 'down3', label: 'した はもり', interval: '3ど した', steps: -2 },
  { id: 'down4', label: 'もっと した', interval: '4ど した', steps: -3 },
];

const ROOTS = [60, 62, 64, 65, 67, 69]; // ド レ ミ ファ ソ ラ（C4〜A4）
const PAIRS = [];
for (let i = 0; i + 1 < ROOTS.length; i++) { PAIRS.push([ROOTS[i], ROOTS[i + 1]]); PAIRS.push([ROOTS[i + 1], ROOTS[i]]); }

// うた: はじめのフレーズだけ。[MIDI 番号, 拍数]。旋律は古くから伝わる外国の民謡・童謡で、歌詞は入れない。
// シ を含む旋律は入れない（シ の 5 度上が音階の中で濁るため）。
export const SONG_SPEEDS = [
  { id: 'slow', label: '🐢 ゆっくり', beat: 0.9 },  // テンポ 約 67（v0.4.0 の ふつう）
  { id: 'normal', label: 'ふつう', beat: 0.7 },     // テンポ 約 86（v0.4.0 の はやい）
  { id: 'fast', label: '🐇 はやい', beat: 0.55 },   // テンポ 約 109
];
export const DEFAULT_SPEED = 'normal';
export const BEAT = SONG_SPEEDS.find((x) => x.id === DEFAULT_SPEED).beat; // 標準の 1 拍の長さ（秒）
const beatOf = (speed) => (SONG_SPEEDS.find((x) => x.id === speed) || SONG_SPEEDS.find((x) => x.id === DEFAULT_SPEED)).beat;
const C = 60, D = 62, E = 64, F = 65, G = 67, A = 69;
export const SONGS = [
  { key: 'kaeru', title: 'かえるのうた', icon: '🐸', notes: [[C, 1], [D, 1], [E, 1], [F, 1], [E, 1], [D, 1], [C, 1]] },
  { key: 'bunbun', title: 'ぶんぶんぶん', icon: '🐝', notes: [[G, 1], [F, 1], [E, 2], [D, 0.5], [E, 0.5], [F, 0.5], [D, 0.5], [C, 2]] },
  { key: 'kirakira', title: 'きらきらぼし', icon: '⭐', notes: [[C, 1], [C, 1], [G, 1], [G, 1], [A, 1], [A, 1], [G, 2], [F, 1], [F, 1], [E, 1], [E, 1], [D, 1], [D, 1], [C, 2]] },
  { key: 'chocho', title: 'ちょうちょう', icon: '🦋', notes: [[G, 1], [E, 1], [E, 2], [F, 1], [D, 1], [D, 2]] },
  { key: 'mary', title: 'メリーさんのひつじ', icon: '🐑', notes: [[E, 1.5], [D, 0.5], [C, 1], [D, 1], [E, 1], [E, 1], [E, 2]] },
];

export const LEVELS = {
  1: { id: 1, name: 'レベル 1', tol: 40, items: ROOTS.map((m) => ({ notes: [[m, 3.0]] })) },
  2: { id: 2, name: 'レベル 2', tol: 40, items: PAIRS.map((p) => ({ notes: p.map((m) => [m, 2.0]) })) },
  3: { id: 3, name: 'うた', tol: 40, items: SONGS.map((s) => ({ key: s.key, title: s.title, icon: s.icon, beats: s.notes })) },
};

function build(lv, item, speed) {
  // うたは拍数で持ち、速さに合わせて秒にする
  const beat = item.beats ? beatOf(speed) : null;
  const seq = item.beats ? item.beats.map(([m, beats]) => [m, beats * beat]) : item.notes;
  const notes = seq.map(([midi, seconds]) => {
    const harm = HARMONIES.map((h) => ({ id: h.id, midi: diatonic(midi, h.steps) }));
    const targets = []; // 当たりの音程（出題音からのセント。オクターブを畳んで 0〜1200）。同じ音名はまとめる
    for (const h of harm) {
      const cents = (((h.midi - midi) * 100) % 1200 + 1200) % 1200;
      if (!targets.some((t) => t.cents === cents)) targets.push({ cents, name: noteName(h.midi) });
    }
    return { midi, fRef: midiToHz(midi), name: noteName(midi), seconds, harm, targets };
  });
  const midis = notes.map((n) => n.midi);
  return {
    id: `${lv.id}:${item.key || midis.join('-')}`, level: lv.id, levelName: lv.name, tol: lv.tol,
    key: item.key || null, title: item.title || null, icon: item.icon || null,
    speed: item.beats ? (SONG_SPEEDS.some((x) => x.id === speed) ? speed : DEFAULT_SPEED) : null, beat,
    notes, seconds: notes.reduce((s, n) => s + n.seconds, 0),
    name: item.title || notes.map((n) => n.name).join('→'),
    // お手本のパターン: 出題音の 1 音ごとに重ねる音
    hints: HARMONIES.map((h, i) => ({
      id: h.id, label: h.label, interval: h.interval, midis: notes.map((n) => n.harm[i].midi),
      name: notes.map((n) => noteName(n.harm[i].midi)).join('→'),
    })),
  };
}

/** そのレベルの問題をすべて作る。speed はうたの速さ（SONG_SPEEDS の id。レベル 1・2 では使わない） */
export function allQuestions(levelId, speed = DEFAULT_SPEED) { const lv = LEVELS[levelId]; return lv.items.map((it) => build(lv, it, speed)); }

/** レベル 1・2 の問題を出題音の並びから作る（例: makeQuestion(2, [60, 62]) ＝ ド→レ）。うたは key で（makeQuestion(3, 'kaeru', 'slow')） */
export function makeQuestion(levelId, spec, speed = DEFAULT_SPEED) {
  const want = Array.isArray(spec) ? `${levelId}:${spec.join('-')}` : `${levelId}:${spec}`;
  const q = allQuestions(levelId, speed).find((x) => x.id === want);
  if (!q) throw new Error(`問題がない: ${want}`);
  return q;
}

/** ランダムに 1 問えらぶ。直前と同じ問題は続けて出さない */
export function pickQuestion(levelId, prevId = null, rand = Math.random, speed = DEFAULT_SPEED) {
  const all = allQuestions(levelId, speed);
  const pool = all.filter((q) => q.id !== prevId);
  const list = pool.length ? pool : all;
  return list[Math.floor(rand() * list.length) % list.length];
}
