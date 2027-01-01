# Path Links

English | [日本語](README.ja.md)

An Obsidian plugin that pastes Windows local and network (UNC) paths as standard Markdown links, then opens them in Explorer or copies the original path. Windows, Obsidian 1.8.7 or later, desktop only.

The interface follows Obsidian's language: Japanese when Obsidian is in Japanese, English otherwise.

## Approach

Notes should read naturally in any Markdown editor (VS Code, GitHub, ...).

- Only standard Markdown links are saved. There is no custom syntax, so notes stay readable without the plugin.
- Link targets keep the path readable. Only `%` and `#`, which would break the link, are percent-encoded.
- The label is the original Windows path. Only what Markdown would interpret is escaped (the leading `\\` of a UNC path, a `\` before punctuation, `[` `]` `$` and the like), so most backslashes stay single in the source too.

```markdown
[C:\Users\me\project\target\release](<file:///C:/Users/me/project/target/release>)
[\\\server\share\Reports](<file://server/share/Reports>)
<https://example.sharepoint.com/sites/team>
```

## Usage

1. Copy a path in Explorer (the surrounding `"` from "Copy as path" are removed).
2. Run "Path Links: Paste clipboard paths and URLs as links" from the command palette, or bind it to a hotkey.
   - Selected text becomes the label.
   - Several lines become a bullet list.
   - If the cursor is in or above the frontmatter (for example, right after opening a note, when it sits hidden behind the Properties panel), the links go on the line right below the frontmatter instead, so the properties are never broken.
   - `https://` URLs become `<…>` autolinks, or `[selection](<URL>)` when text is selected.
3. In Reading view and Live Preview, `file://` links get a copy button that copies the original Windows path.
4. Clicking a link opens the folder. A spinner shows after the link while it opens, and further clicks on it meanwhile are ignored, so one click opens one Explorer window. A link that takes longer than 1.5 seconds, such as an unreachable network share, also shows a notice.
5. Right-clicking any `file://` link adds "Copy Windows path" to Obsidian's link menu.

Source mode shows the file exactly as stored. In Live Preview the button is hidden while the cursor is inside the link.

### Properties and Bases

`file://` links in note properties open the same way, both in the Properties panel and in Bases tables: Explorer comes to the front, and files that run as programs ask first. These places get no copy button, since Obsidian manages those cells; use "Copy Windows path" from the right-click menu instead. Path Links handles clicks on the link itself only; the rest of the property value behaves as before.

```yaml
---
target: "[Reports](<file://server/share/Reports>)"
---
```

### Finding a link

Ctrl+P → "Path Links: Find a link in notes and open it" (a hotkey can be assigned) shows a box like the quick switcher, to open a link without opening its note first.

- What is typed narrows notes by name (or by an alias in their `aliases` property) and lists each note's name with its links indented under it; a link's text, path or URL, the heading above it, the words on its line and the item it is listed under match too.
- A link pasted as its path is named after the words on its line ("Reports" in `- Reports: [path](...)`), else the list item it is indented under, else the nearest heading above it (`# Archive path`). A link in a table is named after the leftmost other cell with words; the other cells find it without being shown.
- The heading goes to the right of the name and the path under it, in small type; for the links in frequent use shown at the top, the note too. The icon tells a folder, file, program or web page apart, judged by the name alone without reading the target. Words separated by spaces must all appear, and each is marked where it was found.
- The links found that are in frequent use (up to 5) come first, judged by both how often and how lately they were opened, so a link opened every day is not pushed out by one opened once yesterday. A link found only by its path or URL is not lifted there: typing "fol" means a link named folder, not one inside it. The notes with links follow: first those found by their name or alias, then by a link's name, then by the heading or the words around a link, then only by a path, URL or another cell of its table row; within each, most recently changed first. With several words, the word found in the latest of these places decides. Within a note, links found only by a path or URL come after the others.
- Besides ↑↓, Ctrl+N / Ctrl+J move down and Ctrl+P / Ctrl+K up.
- Enter on a link opens it (a folder in Explorer, a URL in the browser, as a click on the link would). Shift+Enter copies the path or URL; Ctrl+Enter opens the folder a file is in, in Explorer, with the file picked (a URL opens as with Enter); Alt+Enter opens the note at that line.
- The arrow keys move between links only, skipping the note names. A click on a note's name opens the note.
- It finds `file://` and `http(s)://` links (`[name](...)`, `<...>` and bare URLs), not those in code blocks.
- When links were opened (the last 10 times per link, up to 200 links) is kept in the plugin's `data.json`.
- Notes written under "Notes the link finder leaves out" in the settings are not searched. The lines are written exactly as in a `.gitignore` file and matched against each note's path in the vault: `Daily/` leaves out that folder, and the three lines `*`, `!*/` and `!Knowledge/**` search only Knowledge. The count under the box shows how many notes are searched. Only the finder is narrowed; links in those notes still open as usual.

It can also be opened from outside Obsidian: opening `obsidian://path-links-find?vault=<vault name>` brings Obsidian to the front with the box open, so a system-wide shortcut that opens this URL works from any app. Without `vault=`, Obsidian picks the vault; one URL per vault gives each shortcut its own vault.

Without any extra tool, a desktop shortcut works: create a shortcut to the URL on the desktop or in the Start menu, then set a key in the Shortcut key box of its properties. Windows may only flash Obsidian's taskbar button instead of bringing it to the front; if the tool behind the shortcut can activate a window, have it bring Obsidian forward before opening the URL.

## How links open

Folders are opened by passing the original path to explorer.exe as a single argument. Obsidian's default handling opens folders behind the Obsidian window. Files open in their associated application. If the folder check or the launch fails, Obsidian's default handling is used. No shell command string is ever built. Bringing Explorer to the front is subject to Windows' focus rules, so it is not guaranteed on every system.

### Files that run as programs ask first

Some Markdown previews do not open `file://` links at all, because one click on a link in an untrusted note could run a program.
Path Links opens them, but asks first for file types Windows runs rather than displays (`.exe` `.bat` `.cmd` `.ps1` `.vbs` `.js` `.msi` `.lnk` `.url` `.reg` and others). Cancel is the default, and closing the dialog with Esc also cancels.
Folders, documents and images open without asking. Trailing dots or spaces (`setup.exe.`) and alternate data streams (`a.txt:b.exe`) are treated as executables too.

Folders listed one per line under "Folders whose programs open without asking" in the settings let the programs and scripts inside open without the confirmation, for a folder of tools in daily use. The list starts empty, so everything asks.

- Only folders on this PC's own drives (`C:\tools`) can be listed, not shared folders (`\\server\share`).
- A link's path is judged by where it really leads, after `..`, junctions and symbolic links. A path that looks inside a listed folder but leads outside it or onto a share still asks, as does one with trailing dots or an alternate data stream.
- List only folders no one else writes to. A shared folder, Downloads or the Desktop would let a script someone else or a download put there run with one click on a link.

## Caution

- This plugin opens Windows files and folders from links in notes. What an opened file does depends on the file and its associated application.
- The confirmation is based on the file extension and cannot catch every dangerous file. For example, Office documents with macros (`.docm`, `.xlsm`) open without asking and rely on Office's macro settings.
- Check the target path before opening links in web clippings or notes from other people.
- Provided without warranty. Use at your own risk; the author is not liable for any damage arising from its use (see [LICENSE](../../LICENSE)).

## `file://localhost`

Following RFC 8089 and Windows, `localhost` means this machine.

| Link target | Opens |
|---|---|
| `file://localhost/C:/a` | `C:\a` |
| `file://localhost/Users` (no drive) | Not handled (Windows does not resolve it to a valid path either) |
| `file:////localhost/Users` (UNC form) | `\\localhost\Users` |

The UNC form (four slashes) is written only when pasting a `\\localhost\…` path. To try share paths locally, `\\127.0.0.1\Users` resolves the same way in other editors.

## Formats it reads

- `[name](<file:///C:/a b/c>)`, `[name](<file://server/share/x>)`, `[name](file:///C:/x)`
- The older `[name](<file:///%5C%5Cserver/share>)` form
- The older `path-links` code block (display only; there is no command to insert it)

````markdown
```path-links
\\localhost\Users
[Users](<C:\Users>)
```
````

## Development

See the repository README. `npm test -w path-links`, `npm run build -w path-links`.
`tests/fixtures/sample-note.md` is test data containing the older code block.
