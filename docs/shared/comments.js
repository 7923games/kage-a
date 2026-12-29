// One-line verdicts. Losing is the funny part, so the low bands get the most lines. {t} = theme name.
export const COMMENTS = [
  [70, ['うっかり{t}ができました', 'もう{t}にしか見えない', '{t}です。解散！', '{t}本人ですか？']],
  [50, ['だいたい{t}', 'わりと{t}', '{t}って言い張れる', '{t}の親せき']],
  [30, ['薄目で見ると{t}', '遠くから見れば{t}', '{t}……かもしれない', '{t}になりたかった何か', '急いで描いた{t}']],
  [12, ['{t}、のつもり', '言われてみれば{t}', '{t}を見たことがない人の{t}', '心の目で見る{t}', '{t}のうわさ', '寝起きの{t}']],
  [0, ['{t}に謝ってください', '{t}とは', '{t}ではない何か', '現場は混乱しています', '{t}、行方不明', 'ただの影です', '打ち合わせ不足']],
];
const EMPTY = ['壁です', '誰もいませんでした', 'きれいな壁ですね'];

export function pickComment(theme, { score, empty }, rand = Math.random) {
  const lines = empty ? EMPTY : COMMENTS.find(([min]) => score >= min)[1];
  return lines[Math.floor(rand() * lines.length)].replaceAll('{t}', theme.name);
}

/** Text of a post on X. It asks for the solution only where there is one, and nobody has just found it. */
export function postText(theme, { score, comment }, url) {
  const ask = theme.solution && score < 100 ? '100点の並び方、わかる人いる？\n' : '';
  return `お題「${theme.name}」\n結果「${comment}」${score}点\n${ask}#KAGEA #影絵ゲーム\n${url}`;
}
