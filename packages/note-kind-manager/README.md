# Note Kind Manager

English | [日本語](README.ja.md)

An Obsidian plugin that uses a template's front matter as the definition of each kind of note. A form fills in the kind's properties, suggesting the values other notes of the kind use; properties added to a template can be added to its existing notes; and an overview shows how full each kind's properties are, and its bases.

The interface follows Obsidian's language: Japanese when Obsidian is in Japanese, English otherwise.

## Kinds of note

In the settings under **Kinds of note**, press **Add a kind** and enter a name, a folder and a template.

- The keys of the template's front matter, in their order, are the kind's properties. Their values are the defaults for a note that does not have the property yet.
- A note's kind is named by the setting **Kind property** (note_type at first). If the template gives note_type: knowledge, a note with note_type: knowledge is of that kind in any folder. A note with any other value (a kind not set up) is of no kind.
- A note without the kind property takes its folder's kind: notes in the folder, or in folders inside it. Where kinds' folders nest, a note takes the deepest one. Saving the form writes the kind property too.
- Changing the template changes the next form opened; there is no other place to keep the definition.
- A script block at the top of the template is skipped to find the front matter. Values with `<% %>` or `{{ }}`, such as a creation date, are left to the template and not edited in the form.

## The overview

The ribbon icon, or the command **Open the property overview**, shows each kind at a glance.

- The kinds are listed on the left, each with its number of notes and a badge counting notes with properties still empty; the selected kind's details are on the right. The selection is remembered when the overview is opened again. When narrow (a split pane or a sidebar), the kinds go above as a row.
- Values of the kind property that no set-up kind gives are listed below the kinds as **Not set up**, with their counts: a kind still to set up, or a misspelling. The value lists its notes; **Set up** opens the settings with a row added for it and a hint. Once a template gives that value, those notes are of the kind.
- How many notes the kind has, and for each property how many notes have a value (with a bar) and how many lack the property.
- **Empty in n**: the notes with that property empty. Picking one opens it with its form (one note opens straight away).
- **Add to notes**, on a property's row, adds that property to the notes without it; **Add all missing**, by the kind's name, adds every missing one. Both show the same list as below.
- **Notes**: the kind's notes, newest first, each with how many properties are still empty (their names on hover) and when it changed, searchable by name or alias. The name opens the note in a new tab; the pencil opens it with its form. Ctrl+Alt+click opens it in a side pane instead, reused for the next note so splits do not pile up, and Ctrl+Alt+Shift+click in a new window. The list folds away.
- **In notes but not in the template**: for each such property, the notes that have it, to find properties no longer used or spelt two ways.
- Notes in the kind's folder whose kind property names something else, if any, with their list.
- **Bases**: the bases whose filters name the kind by its property and value (such as fileClass == "knowledge"), each opening on a click. With none, **Make a base** makes one listing the kind's notes in a table with the template's properties as columns, and opens it. It goes in the setting **Folder for new bases** (empty: the kind's folder, or the vault's top).
- **Template** opens the template and **New note** a new note in the kind's folder. Notes open in another tab, leaving the overview where it is.
- While it is open, it is drawn again when notes or templates change.
- Hovering over a note's name with Ctrl held previews the note, as elsewhere in Obsidian. The need for Ctrl can be turned off for **Properties** in the Page preview settings.
- Its text is the size of a note's text. With **Quick font size adjustment** on in Obsidian's appearance settings, Ctrl+scroll over it changes the size, as it does over a note.

## Adding a template's properties to its notes

A property added to a template can be added to the kind's notes too.

- A little after a template is changed, its notes are checked; if some lack a property, a notice says so, with **Add to the notes…**. The same difference is not announced twice.
- That button, or the command **Add the template's properties to its notes**, lists each property, how many notes lack it and the value to add, and **Add** writes them. The value starts as the template's and can be changed, or emptied to add the property without a value, since a template's value suits new notes but not always older ones. The command checks the open note's kind, or each kind in the settings when the note has none.
- Properties are only added; values already in a note stay. A property taken out of the template stays in the notes, and the list only counts it. Properties the template fills in itself (with <% %> and the like) are not added, as their value is not known.
- **Undo** in the notice that follows takes the added properties out again, except any whose value has since changed.

## The form

It opens from:

- The command **Fill in properties**, for the open note
- **Fill in properties** in a note's context menu, as in the file explorer
- A new note, once its properties arrive and give it a kind: made in a kind's folder, or anywhere from a kind's template (setting **Open the form for new notes**, on at first)

Each property gets an input for its type. Text, lists and tags suggest the values other notes of the kind use. Dates get a date input and checkboxes a switch.

Lists and tags are entered as chips, as in Obsidian's properties panel. Enter or a comma turns the typed text into a chip, and so does picking a suggestion; the x on a chip removes it. With nothing typed, Backspace removes the last chip and Enter moves to the next field. Pasting comma-separated text makes several chips.

- The kind property is shown but not edited, as changing it changes the note's kind.
- A property the note does not have yet shows the template's value, and says so.
- Properties only this note has, not in the template, come last.
- Enter moves to the next field and saves from the last; Ctrl+Enter saves from anywhere.
- Saving writes the properties that changed, and those the note did not have. A property left empty stays, without a value.
