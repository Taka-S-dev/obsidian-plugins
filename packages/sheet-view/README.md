# Sheet View

English | [日本語](README.ja.md)

Adds a table view to Obsidian Bases that works like a spreadsheet. Click a column header to sort by that column, or to tick the values whose rows to keep. Select ranges of cells to type, delete, copy, paste and undo.

The interface follows Obsidian's language: Japanese when Obsidian is in Japanese, English otherwise. Requires Obsidian 1.10 or later.

## Use

In a base's view list choose **Add view**, and set its type to **Sheet**. Pick columns from **Properties** in the toolbar, as with the built-in table.

Clicking a column header opens a menu:

- **Sort ascending / Sort descending**: makes the column the first sort key. This is the same setting as **Sort** in the toolbar.
- **The value list**: the column's values, each with the number of rows holding it. Untick a value to hide its rows. **(Select all)** ticks or unticks every value shown. **OK** applies; **Cancel** or Esc closes.
- **Search values**: narrows the list by text. Enter is the same as OK. Pressing OK while searching keeps only the ticked values shown, as in a spreadsheet.
- **Filter by text**: choose equals, does not equal, contains, does not contain, starts with or ends with, type the text, and press **Apply** or Enter. Case is ignored. The condition itself is saved, so values added later follow it.
  - Unticking a value in the list keeps the values listed at that moment, so values added later are hidden. Does not equal hides only that value and shows values added later.
  - In a list or tags, equals, contains and the like keep a row when any item matches; does not equal and does not contain hide a row when any item matches. An empty cell contains nothing.
  - Changing the ticks in the value list and pressing OK replaces the condition with the ticked values.
- **Clear this column's filter**: shows every row again for that column.

While other columns are filtered, the list offers only the values left in the remaining rows. A filtered column's header is coloured, and **Clear all filters** appears above the table.

## Opening notes

Click a note name to open it. Modifier keys choose where, as elsewhere in Obsidian.

| Action | Opens in |
|---|---|
| Click | This tab |
| Ctrl+click | A new tab |
| Ctrl+Alt+click | The side pane |
| Ctrl+Alt+Shift+click | A new window |

- The side pane is reused: later notes open in the same pane, so going down a list does not add a split each time. If that pane is closed or pinned, the next note gets a new one.
- Opening a note in the side pane leaves the focus on the table, so the arrow keys keep moving through the rows.
- Set **Clicking a note opens it in** in the view's settings to **The side pane** to open notes there with a plain click. This suits a view used to read through notes from a list. Each view keeps its own setting.

## Editing cells

Note properties are edited the way a spreadsheet's cells are.

| Action | Does |
|---|---|
| Click, arrows, Tab, Enter | Select and move (Enter moves down; Shift reverses) |
| Shift+click, Shift+arrows, drag | Select a range |
| Ctrl+arrows, Home, End, Ctrl+A | Jump to an edge, select all |
| Type, F2, double-click | Edit (input methods work). Enter or Tab saves, Esc cancels, Alt+Enter adds a line break |
| Delete, Backspace | Empty the selected cells |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut and paste as tab-separated text, to and from spreadsheets |
| Ctrl+Z, Ctrl+Y (Ctrl+Shift+Z) | Undo, redo |
| Ctrl+Enter | Open the row's note in a new tab |

- Values are stored as the type Obsidian assigned to the property. Lists and tags split on commas, and tags drop their `#`. Text that is not a number or a true/false is not stored in such a property. In a date property, `2026/12/19` is stored as `2026-12-19`. An emptied cell leaves the property without a value.
- While editing, the values the property has in this base's notes are suggested. Set **Suggest values from** in the view's settings to **The whole vault** to suggest from every note (for tags, the vault's tags). When something is typed, the closest one is highlighted and Enter takes it; arrows pick another. To keep exactly what was typed, Esc closes the list, then Enter. With nothing typed, every value is listed and Enter keeps the text. In a list or tags, Enter adds the suggestion and keeps editing, so a comma adds another; Tab adds it and saves.
- One copied cell pasted over several fills them all; a block repeats when the selection is a whole multiple of it.
- Editing the note name column renames the note, and links follow. Names change one cell at a time, never by paste or delete. File information and formula columns cannot be edited.
- Changing 10 or more cells at once asks first. The undo history is kept by this plugin across views, until Obsidian closes. Ctrl+Z and Ctrl+Y work with the focus anywhere in the base view except a text field, and the commands "Undo the last edit in a sheet" and "Redo the last undone edit in a sheet" do the same from anywhere.
- F2 renames the open file in Obsidian; while the table has focus it edits the cell instead.
- With two or more cells selected, the status bar shows their average, count and sum, as in a spreadsheet. The count is the cells that are not empty; the sum and average use the cells that hold a single number.
- The table's text is the size of a note's text. With **Quick font size adjustment** on in Obsidian's appearance settings, Ctrl+scroll over the table changes it, as it does over a note.

## Replacing a value

In a column header's menu, the pencil next to a value replaces it in every note shown in the table. Type the new value to see how many notes change.

- For example `stew` to `soup`, or `#Stew` to `stew`. Replacing with a value that is already there merges them.
- In a list or tags only that item changes (`[Stew, soup]` to `[stew, soup]`).
- Replacing **(Blank)** fills the empty cells.
- An empty new value removes the value.
- While filtered, only the rows shown change. Ctrl+Z in the table undoes the whole replacement.
- Rows for files other than Markdown notes (a canvas, a PDF) have no properties and are not changed.

## Values

- A list property, such as tags, counts each item as a value. A row stays when any of its items is kept.
- An empty cell has the value **(Blank)**.
- Ticking every value and pressing OK removes the column's filter, so values added later are not hidden.

## Saving

Filters are saved in that view's entry of the `.base` file, as `columnFilters`: ticked values as a list, a condition as an `op` and a `text`. They survive reopening and do not affect other views. The base's own filters, sort and grouping still apply; column filters narrow the result further.

Without this plugin the view cannot be shown, but no note's properties change. Switch the view's type to **Table** to use it as a built-in table, which ignores `columnFilters`.
