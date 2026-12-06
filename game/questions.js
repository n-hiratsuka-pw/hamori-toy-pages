// questions.js — 問題の定義（レベルごとの出題音・長さ・当たりの音程）
//
// レベル 1: 1 音を 3 秒のばす。出題音は ド レ ミ ファ ソ ラ（C4〜A4）からランダム。
//           当たりは出題音の長3度上と完全5度上（オクターブ違いも当たり）。

const NOTE_NAMES = ['ド', 'ド♯', 'レ', 'レ♯', 'ミ', 'ファ', 'ファ♯', 'ソ', 'ソ♯', 'ラ', 'ラ♯', 'シ'];

/** MIDI ノート番号 → 周波数（A4 = 69 = 440 Hz） */
export function midiToHz(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
/** MIDI ノート番号 → 音名（オクターブは付けない） */
export function noteName(midi) { return NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12]; }

export const LEVELS = {
  1: {
    id: 1,
    name: 'レベル 1',
    seconds: 3.0,                     // 出題音の長さ
    roots: [60, 62, 64, 65, 67, 69],  // ド レ ミ ファ ソ ラ（C4〜A4）
    targets: [400, 700],              // 当たりの音程（セント）: 長3度・完全5度
    tol: 40,                          // 許容幅（±セント）
    hintCents: 400,                   // お手本で重ねる音
  },
};

/** レベルと出題音から 1 問を作る */
export function makeQuestion(levelId, rootMidi) {
  const lv = LEVELS[levelId];
  return {
    level: lv.id, levelName: lv.name, rootMidi,
    fRef: midiToHz(rootMidi), seconds: lv.seconds,
    targets: lv.targets.slice(), tol: lv.tol, hintCents: lv.hintCents,
    rootName: noteName(rootMidi),
    targetNames: lv.targets.map((c) => noteName(rootMidi + c / 100)),
    hintName: noteName(rootMidi + lv.hintCents / 100),
  };
}

/** ランダムに 1 問えらぶ。直前と同じ出題音は続けて出さない */
export function pickQuestion(levelId, prevRootMidi = null, rand = Math.random) {
  const lv = LEVELS[levelId];
  const pool = lv.roots.filter((m) => m !== prevRootMidi);
  const list = pool.length ? pool : lv.roots;
  return makeQuestion(levelId, list[Math.floor(rand() * list.length) % list.length]);
}
