// UI text in English and Japanese. Pure module (no Obsidian imports) so key parity is testable.
// The language follows Obsidian's own setting; anything but Japanese falls back to English.

const en = {
  indent: {
    heading: "Indent",
    on: "Indent",
    onDesc: "Off leaves every line where it is, guides too; heading styles still apply. The command \"Turn indenting on or off\" does the same.",
    narrow: "Half as wide on a narrow screen",
    narrowDesc: (px: number) => `On a phone, or in a window ${px} px wide or less, every step is half as wide, so the text keeps its room.`,
    desc: "How far the text moves right at each level, in pixels. The steps add up: text under an H2 moves by the first step and the second. 0 adds nothing.",
    all: "Make every step the same",
    allDesc: "Sets every step below to this width.",
    allButton: "Apply",
    step: (n: number) => `Step ${n} (under H${n})`,
    px: (n: number) => `${n} px`,
    guides: "Guide lines",
    guidesDesc: "A thin vertical line in each step, so it shows which heading a line sits under.",
    fromTop: "Count from the highest heading in the note",
    fromTopDesc: "In a note whose headings start at H2, H2 counts as step 1, so its text is not pushed one empty step right.",
  },
  style: {
    heading: "Heading styles",
    desc: "Anything left on the theme's value is drawn as the theme draws it.",
    suggested: "Use the suggested styles",
    suggestedDesc: "Larger and heavier from H1 down, a thin line under H1, H5 and H6 a little muted. Colours stay the theme's.",
    apply: "Apply",
    reset: "Set all back to the theme's",
    resetLevel: "Set this level back to the theme's",
    resetButton: "Reset",
    level: (n: number) => `H${n}`,
    size: "Size",
    weight: "Weight",
    color: "Colour",
    underline: "Underline",
    theme: "Theme's",
    sizeTimes: (x: number) => `${x}×`,
    weights: { normal: "Normal", semibold: "Semibold", bold: "Bold" },
    colors: { muted: "Muted", custom: "Pick a colour" },
    underlines: { none: "None", thin: "Thin", thick: "Thick" },
  },
  sample: {
    label: "Sample",
    lines: ["# Heading 1", "Text under heading 1.", "## Heading 2", "Text under heading 2.", "### Heading 3", "Text under heading 3.", "## Heading 2", "Text under heading 2."],
  },
  off: {
    heading: "Turning it off for one note",
    desc: (cls: string) => `The command "Turn off for this note, or back on" adds ${cls} to the note's cssclasses property, or takes it out. A note with it is shown as without this plugin.`,
  },
  commands: {
    toggleIndent: "Turn indenting on or off",
    indentOn: "Indenting is on.",
    indentOff: "Indenting is off.",
    toggleNote: "Turn off for this note, or back on",
    noteOff: (name: string) => `Off for ${name}.`,
    noteOn: (name: string) => `On again for ${name}.`,
  },
};

export type Strings = typeof en;

const ja: Strings = {
  indent: {
    heading: "字下げ",
    on: "字下げする",
    onDesc: "オフにすると、ガイド線も含めてどの行もずらさない。見出しの見た目は変わらず効く。コマンド「字下げのオン／オフを切り替える」でも同じ。",
    narrow: "狭い画面では幅を半分にする",
    narrowDesc: (px) => `スマホと、幅 ${px} px 以下のウィンドウでは、各段の幅を半分にして本文の幅を残す。`,
    desc: "レベルごとに本文を右へずらす幅（px）。幅は足し合わされ、H2 の下の本文は 1 段目と 2 段目を足した分だけずれる。0 でずらさない。",
    all: "全段を同じ幅に揃える",
    allDesc: "下の 1〜6 段目を、この幅にする。",
    allButton: "揃える",
    step: (n) => `${n} 段目（H${n} の下）`,
    px: (n) => `${n} px`,
    guides: "ガイド線",
    guidesDesc: "段ごとに細い縦線を引き、どの見出しの下の行かを分かりやすくする。",
    fromTop: "ノートでいちばん上のレベルの見出しから数える",
    fromTopDesc: "見出しが H2 から始まるノートでは H2 を 1 段目として数え、本文が 1 段余分に右へずれないようにする。このとき「1 段目（H1 の下）」の幅が H2 の下に使われる。",
  },
  style: {
    heading: "見出しの見た目",
    desc: "「テーマのまま」にした項目は、テーマの見た目で表示する。",
    suggested: "おすすめの見た目を使う",
    suggestedDesc: "H1 から順に大きく太く、H1 の下に細い線、H5・H6 は少し薄く。色はテーマのまま。",
    apply: "使う",
    reset: "すべてテーマのままに戻す",
    resetLevel: "このレベルをテーマのままに戻す",
    resetButton: "戻す",
    level: (n) => `H${n}`,
    size: "大きさ",
    weight: "太さ",
    color: "色",
    underline: "下線",
    theme: "テーマのまま",
    sizeTimes: (x) => `${x} 倍`,
    weights: { normal: "普通", semibold: "やや太い", bold: "太い" },
    colors: { muted: "薄く", custom: "色を選ぶ" },
    underlines: { none: "なし", thin: "細い", thick: "太い" },
  },
  sample: {
    label: "見本",
    lines: ["# 見出し 1", "見出し 1 の下の本文。", "## 見出し 2", "見出し 2 の下の本文。", "### 見出し 3", "見出し 3 の下の本文。", "## 見出し 2", "見出し 2 の下の本文。"],
  },
  off: {
    heading: "ノートごとにオフにする",
    desc: (cls) => `コマンド「このノートだけオフ／オンにする」で、ノートのプロパティ cssclasses に ${cls} を書き足す、または消す。書いてあるノートは、このプラグインが無いときと同じ表示になる。`,
  },
  commands: {
    toggleIndent: "字下げのオン／オフを切り替える",
    indentOn: "字下げをオンにしました。",
    indentOff: "字下げをオフにしました。",
    toggleNote: "このノートだけオフ／オンにする",
    noteOff: (name) => `「${name}」でオフにしました。`,
    noteOn: (name) => `「${name}」でオンに戻しました。`,
  },
};

export const STRINGS = { en, ja };

export function stringsFor(language: string): Strings {
  return language === "ja" || language.startsWith("ja-") ? ja : en;
}
