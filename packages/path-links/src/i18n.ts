// UI text in English and Japanese. Pure module (no Obsidian imports) so key parity is testable.
// The language follows Obsidian's own setting; anything but Japanese falls back to English.

const en = {
  pasteCommand: "Paste clipboard paths and URLs as links",
  pastedBelowProperties: "The cursor was not in the note body, so the links went below the properties.",
  openTitle: (path: string) => `Open: ${path}`,
  opening: (path: string) => `Opening: ${path}`,
  copy: "Copy",
  copied: "Copied",
  copyTitle: "Copy only the original path",
  copyPathLabel: (path: string) => `Copy path: ${path}`,
  pathCopied: "Path copied",
  menuCopyPath: "Copy Windows path",
  copyFailed: (error: string) => `Could not copy: ${error}`,
  openFailed: (path: string, error: string) => `Could not open: ${path}\n${error}`,
  finderCommand: "Find a link in notes and open it",
  urlCopied: "URL copied",
  finder: {
    placeholder: "Type a note's name or a link's text",
    empty: "No links found.",
    recent: "Opened lately",
    move: "to move",
    open: "to open",
    copy: "to copy the path or URL",
    reveal: "to go to it in the note",
    folder: "to open its folder",
  },
  confirm: {
    title: "This file runs as a program",
    body: "Opening this link runs it as a program or script. Open it only if you know where the file came from.",
    cancel: "Cancel",
    open: "Open",
  },
  settings: {
    finderName: "Notes the link finder leaves out",
    // Text between backquotes shows as code.
    finderDesc: "One folder or note per line, written as in a .gitignore file. For example, `Daily/` leaves out that folder; `*`, `!*/` and `!Knowledge/**`, one per line, search only Knowledge.",
    finderCount: (shown: number, total: number) => `Searches ${shown} of ${total} notes.`,
    trustedName: "Folders whose programs open without asking",
    trustedDesc: "One folder per line, on this PC's own drives (such as C:\\tools). Programs and scripts inside open without the confirmation. Add only folders that no one else writes to: not shared folders, Downloads or the Desktop.",
    rejected: (lines: string) => `Not used, as only folders on this PC's own drives count: ${lines}`,
  },
  inputErrors: {
    empty: "The clipboard has no path or URL.",
    notAbsolute: "Copy an absolute Windows path, such as \\\\server\\share or C:\\Users.",
  },
};

export type Strings = typeof en;

const ja: Strings = {
  pasteCommand: "クリップボードのパス・URLをリンクとして貼り付け",
  pastedBelowProperties: "カーソルが本文になかったため、プロパティの下に貼り付けました。",
  openTitle: (path) => `開く：${path}`,
  opening: (path) => `開いています：${path}`,
  copy: "コピー",
  copied: "コピー済み",
  copyTitle: "元のパスだけをコピー",
  copyPathLabel: (path) => `パスをコピー：${path}`,
  pathCopied: "パスをコピーしました",
  menuCopyPath: "Windows のパスをコピー",
  copyFailed: (error) => `コピーできませんでした：${error}`,
  openFailed: (path, error) => `開けませんでした：${path}\n${error}`,
  finderCommand: "ノートのリンクを探して開く",
  urlCopied: "URL をコピーしました",
  finder: {
    placeholder: "ノートの名前かリンクの文字で探す",
    empty: "リンクが見つかりません。",
    recent: "最近開いたもの",
    move: "で選ぶ",
    open: "で開く",
    copy: "でパスや URL をコピー",
    reveal: "でノートのその行へ",
    folder: "で入っているフォルダを開く",
  },
  confirm: {
    title: "プログラムとして実行されるファイルです",
    body: "このリンク先は、開くとプログラムやスクリプトとして実行される種類のファイルです。出どころを確認してから開いてください。",
    cancel: "キャンセル",
    open: "開く",
  },
  settings: {
    finderName: "リンクの検索に出さないノート",
    finderDesc: "フォルダやノートを 1 行に 1 つ書く。書き方は .gitignore と同じ。例：`Daily/` でそのフォルダを外す。`*` `!*/` `!Knowledge/**` を 1 行ずつ書くと、Knowledge の中だけを探す。",
    finderCount: (shown, total) => `${total} ノートのうち ${shown} ノートを探す。`,
    trustedName: "確認なしで開くプログラムのフォルダ",
    trustedDesc: "1 行に 1 つ、この PC のドライブにあるフォルダを書く（例：C:\\tools）。この中のプログラムやスクリプトは、確認なしで開く。自分しか書き込まないフォルダだけを書くこと。共有フォルダ、ダウンロード、デスクトップは書かない。",
    rejected: (lines) => `この PC のドライブのフォルダではないため使いません：${lines}`,
  },
  inputErrors: {
    empty: "クリップボードにパスやURLがありません。",
    notAbsolute: "Windowsの絶対パスをコピーしてください（例：\\\\server\\share、C:\\Users）。",
  },
};

export const STRINGS = { en, ja };

/** Obsidian language code ("ja", "en", "zh-TW", ...) -> UI strings. */
export function stringsFor(language: string): Strings {
  return language.toLowerCase().startsWith("ja") ? ja : en;
}
