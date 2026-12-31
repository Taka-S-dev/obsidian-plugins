# Secretary

English | [日本語](README.ja.md)

A secretary inside Obsidian, made of:

- an **inbox** for things that come up
- **reminders** at a set time
- **due dates** written the Tasks plugin way
- **notices** from other programs
- a **panel** that lists them
- a **heartbeat** that checks every minute and announces them

It works on its own, without other plugins or apps. Desktop only.

Other programs (scripts, or an assistant such as GitHub Copilot CLI) hand things over by dropping one file per message into the **queue folder**. The plugin picks them up, writes them to the inbox or reminders note, or shows them as notices. The plugin never starts other programs and never accepts commands over the network.

Calendar blocks (a span of time on a day) are left to Day Planner and whatever announces its entries. A reminder is a one-line nudge at a moment, any number of days ahead.

The interface follows Obsidian's language setting (Japanese for Japanese, English otherwise).

## What it does

- **Add to inbox**: a one-line input appends `- [ ] 2026-11-20 10:32 text` to the end of the inbox. The idea is to add without deciding where things belong, then sort them later in one go. Typing a line and pressing Enter is all it takes; the **Details**, **Links** and **Attachments** that came with it can go in the fields below.
- **Add a reminder**: write what to be reminded of and, under **Remind me**, pick the date (today by default) and time from the calendar and clock. The clock button opens a list of hours and minutes (in fives) that stops at its ends rather than going round from 23 to 0; any other minute can be typed in the field. Text that starts with a time, `15:00 text` (today, or tomorrow once 15:00 has passed) or `2026-11-21 09:30 text`, fills them in, so it can be typed in one go. A line under the fields says when it will go off. An optional **Due date** is written after the text as `📅 YYYY-MM-DD`, as the Tasks plugin writes it; with a due date and no time, it is added as a task due that day, with no reminder.
- **Queue**: takes messages that other programs drop in. See "Queue" below for the contract.
- **Heartbeat**: every minute (and right away when the queue or the notes change):
  - routes queued messages to notices, reminders or the inbox;
  - shows reminders whose time has come in an alert in the middle of the screen (see below);
  - after each summary time (09:00 and 16:30 by default), announces unsorted inbox items and tasks overdue or due today or tomorrow once, if there are any.
- **Due dates**: reads open tasks with a Tasks plugin due date, `- [ ] text 📅 2026-11-25`, across the vault (or one folder, in settings). Done (`[x]`) and cancelled (`[-]`) tasks are ignored. Overdue and due-today counts go in the status bar; the panel also lists tasks due tomorrow, and counts later ones on one line ("3 after tomorrow") that opens them, soonest first. An overdue task says by how many days ("3 days over"). Clicking a task opens its note at that line. Its right-click menu moves the due date with **To tomorrow**, **A week from today** (both counted from today) or **Pick a date…**, changing only the line's 📅 date; **Undo** in the notice that follows puts the old date back. Its **Done** (also in its right-click menu) checks it off: with the Tasks plugin installed, the way Tasks does (adding the done date, and for a repeating task the next one's line); without it, only the checkbox changes. If the line is no longer as the panel shows it, nothing is written. As with reminders, there is **Undo** and "Done today (N)"; undoing brings back the one line it was, and removes a repeating task's added line. **Set a reminder…** in its right-click menu opens the reminder fields filled with its text, a link to its note and its due date (today for an overdue one); pick a time to add it. It is an ordinary reminder, so it still goes off if the task is done first: press **Done** in the alert then. Task lines indented under a task are its subtasks: "1/3" after its text says how many are done, and a click on it lists them under the task, done ones struck through. An open subtask has its own **Done**, and clicking one opens its line; **Delete** in its right-click menu deletes it with the lines under it (Undo in the notice puts them back). Marking a task done while subtasks under it are open asks first. **Add a subtask…** in a task's right-click menu, or **Add a subtask** at the end of its listed subtasks, takes one line and writes it under the task, indented like the others. A due date added or changed shows up as soon as the note is saved; only that note is read again. Links in the text are shown as their words, and open on click in the panel (`[Call the bank](https://…)` as Call the bank, `[[Plan|the plan]]` as the plan). Fields other than the due date (recurrence, priority and so on) are not read. Works without the Tasks plugin installed.
- **Agenda**: the reminders and due tasks of the next four weeks, day by day, in a tab, to see what is coming. Only days with something are listed (today always is), each with its date large on the left, how many days off it is under that, and its items on the right, under a heading per week ("This week 11/23 – 11/29"); a thin line counts the free days skipped between two dates; today is in the accent color, Saturday blue and Sunday red. What is overdue comes first under its own heading, laid out the same way with its dates in orange. Rows work as in the panel: click, **Done** and the right-click menu. Hovering a date shows a + that adds a reminder on that day. Anything later is counted on a button that shows four more weeks. Open it from the button on the panel's due-dates header, the panel tab's right-click menu, or a command (the agenda tab's right-click menu opens the panel).
- **Panel**: in the right sidebar, lists notices, due dates, the reminders left today (with any whose time has passed but are not checked off, marked overdue) and the inbox. Reminders on later days are counted on one line ("2 on later days") that opens them, soonest first, to edit or check off like today's. An inbox item's **Remind** opens the reminder fields with its text; once the reminder is added, the item leaves the inbox. An inbox item shows when it was added as a short, muted label ("11/22 19:19" in the current year). Clicking an inbox item edits its text, details, links and attachments (the date and time it was added stay), Ctrl+click jumps to its line, and right-click offers **Edit**, **Open in the note**, **Remind**, **Done** and **Delete**. Its **Done** checks it off, for one dealt with some other way; the line stays in the note as a record. Click a reminder to change its date, time or text in the same fields used to add one; Ctrl+click it to jump to its line in the reminders note (to delete it there, for one); right-click it for **Edit**, **Open in the note**, **Done**, which checks it off, and **Delete**. **Delete** takes a line no longer wanted out of the note (**Done** keeps it as a record of what was done); **Undo** in the notice that follows puts it back where it was. Checking a reminder or an inbox item off, in the panel or the reminder alert, shows a notice with **Undo** for a few seconds. For a mistake noticed later, "Done today (N)" under the due dates, the reminders and the inbox opens what was checked off today, struck through, each with **Undo**; the list empties at midnight. "Read" clears a notice's mark but keeps it listed, for one you have seen but not dealt with yet; "Done" takes it off, and "Clear read" takes off every read one. While a notice is unread, it is bold and the panel's tab has a purple dot, so it shows even with the panel out of sight. Open it from the bell ribbon icon, by clicking the status bar, or with a command. To read it on a wide screen, **Open panel in a tab** in the panel tab's right-click menu opens the same panel in a tab of the main area. There today's date and the overdue, today and inbox counts sit on top, the due dates, reminders and inbox stand side by side as cards (wrapping on a narrower screen), the folds start open and the text is a size larger. It updates together with the panel in the sidebar.
- **Status bar**: shows something like "Notices 1 | Next 15:00 Renew the car… | Inbox 3".

Announcements appear inside Obsidian and as Windows notifications (the latter can be turned off).

A reminder is harder to miss: when it is due, Obsidian comes to the front with a short sound, and the reminder stays in the middle of the screen until it is dealt with. The alert, and the plugin's own announcements, always show in Obsidian's main window; while a popout window is being worked in (perhaps shared on screen), Obsidian is not brought forward over it, and its taskbar button flashes instead. **Done** checks its line off. **In 10 min**, **In 1 h** and **Tomorrow** (the same time) move its time later, and **Other…** opens the date and time fields to pick any time or change the text; it goes off again then. With two or more left, the **All of them** row above the list moves them all at once (**In 10 min**, **In 1 h**, **Tomorrow**, or **Other…** for one date and time for all); any that could not be updated stay, with the reason. While the reminders note is being typed in, the alert waits until it has been left alone for a few seconds, so a line is not announced half-written. Reminders that come due while the alert is open join it, and one missed while Obsidian was closed shows with the time it was due. Its buttons stay greyed out for a second after a reminder appears, so a click or key meant for something else does not deal with it. A click outside the alert does not close it; Close, × or Esc does, and leaves the reminders in it unchecked: the panel lists them as overdue, with **Done** to check them off once they are. Bringing Obsidian forward and the sound can each be turned off in the settings.

## Queue

How other programs hand messages to the plugin (contract version 1, called the drop-folder format v1). This section is the whole public interface: the plugin knows nothing about senders, and senders need to know nothing about the plugin beyond it.

### Location

By default `%LOCALAPPDATA%\Secretary\queue` (`~/.secretary/queue` outside Windows); it can be changed in the settings. It is outside the vault, so senders need not know where the vault is, and messages never show up in search, Tasks queries or the vault's git history.

### Writing a message

One message = one file: UTF-8 JSON with a name ending in `.json`.

1. Write it completely to a hidden temporary file (for example `.20261120-152300-123-copilot-1a2b3c4d.json.tmp`).
2. Rename it to its `.json` name in the same folder.

The plugin ignores names starting with `.` and names not ending in `.json`, so a half-written file is never read. Any unique name works; starting it with a timestamp makes messages handled oldest first.

### Content

```json
{ "v": 1, "type": "notify", "text": "The trip options are summarized", "source": "copilot" }
{ "v": 1, "type": "remind", "text": "Renew the car insurance", "at": "2026-11-20T15:00" }
{ "v": 1, "type": "inbox",  "text": "Return the library books by Friday", "source": "m" }
```

| Field | Required | Meaning |
|---|---|---|
| `v` | yes | Contract version. Only `1` for now |
| `type` | yes | `notify`: announce now and keep it in the panel until marked done. `remind`: add to the reminders note, announced at `at`. `inbox`: add to the inbox note |
| `text` | yes | 1 to 1000 characters. Line breaks are kept for `notify`; `remind` and `inbox` become one line |
| `at` | `remind` only | Local time on that PC, `YYYY-MM-DDTHH:MM` (seconds allowed). No time zone such as `Z` or `+09:00` |
| `source` | | Sender's name, one line up to 40 characters. Shown in the panel and the notification |
| `quiet` | | `notify` only. `true` keeps it in the panel without a popup |

Unknown fields are ignored, so later versions can add some. An unknown `v` is rejected.

### After a message is picked up

- It is routed, recorded and saved, then its file is deleted. If Obsidian dies before the delete, the record of recently handled file names (the last 200) stops it from being delivered twice.
- A message that does not fit the contract is moved to the `rejected` folder inside the queue, and the reason is shown as a notification and in the panel. "Dismiss" in the panel hides the entry; the file stays. Files over 16 KB are rejected. At most 50 messages are handled per pass; the rest wait for the next one.
- Messages dropped while Obsidian is closed are handled when it opens. A `remind` whose time has passed is announced then.
- Text is shown as plain text: never interpreted as HTML or Markdown, and links are never opened.

### Sending from PowerShell

```powershell
$dir  = Join-Path $env:LOCALAPPDATA 'Secretary\queue'
$name = '{0}-shell-{1}.json' -f (Get-Date -Format 'yyyyMMdd-HHmmss-fff'), [guid]::NewGuid().ToString('N').Substring(0, 8)
$json = @{ v = 1; type = 'notify'; text = 'The backup finished'; source = 'backup' } | ConvertTo-Json -Compress
New-Item -ItemType Directory -Force $dir | Out-Null
[IO.File]::WriteAllText((Join-Path $dir ".$name.tmp"), $json, [Text.UTF8Encoding]::new($false))
Move-Item (Join-Path $dir ".$name.tmp") (Join-Path $dir $name)
```

## Reminders note

```
# Reminders

- [ ] 2026-11-20 15:00 Renew the car insurance
- [ ] 2026-11-21 09:30 Check the filing deadline
    - [ ] Gather the forms
- [ ] 2026-12-16 21:00 Pick the gifts 📅 2026-12-31
- [ ] Renew the passport 📅 2027-01-31
- [x] 2026-11-19 17:00 Already announced
```

- By default `Reminders.md` at the vault root (`リマインダー.md` when Obsidian is in Japanese). Another path can be set; the note is created on the first reminder.
- One line per reminder. Only lines shaped `- [ ] YYYY-MM-DD HH:MM text` are read; lines without a date, or with an impossible date or time, are ignored. Lines can be added by hand too.
- When it is due, the reminder shows in the alert (see above) and stays unchecked until it is dealt with: **Done**, in the alert or later in the panel, turns its `[ ]` into `[x]`, and moving it later rewrites its date and time. If the line differs from when it was read (edited or moved meanwhile), it is left alone and the alert says so.
- Reminders whose time passed while Obsidian was closed are announced when it opens, marked with their original date and time.
- A reminder can have a due date (`📅`): the panel and the alert show "due 12/31" after it, in orange once it has passed. It counts with the due dates in the status bar and the summaries, but the panel lists it once: with the reminders, or with the due dates (marked with when it reminds) once its due date is tomorrow or sooner, unless it reminds today. A click there opens it as a reminder. A line with a due date and no time is a task, not a reminder, and shows with the due dates; the note is then also a place for tasks that belong to no other note.
- A reminder can repeat: **Repeat** in the dialog offers every day, weekdays (Monday to Friday), every week, every month and every year, each named with the days it keeps ("Every week (Wed)"). Every week shows the days of the week as buttons, Monday to Sunday: turn on one or more (Monday and Thursday, say); it starts on the date's own day, and a date the days do not include moves on to the first one they do. Every month offers the day of the month (1 to 30, or the last day), and every year the month and the day (29 February included); the date moves on to the next time it comes. The line ends in `🔄 every week`, or `🔄 every week on mon,thu` for days other than the date's (before any `📅`). Checked off in the panel or the alert, the next one goes above it at the same time, with its details, links and attachments, its subtasks open again, and its due date moved as far; Undo takes it away. If the reminder was missed for days, the next one is the next to come, not one for each missed day. Snoozing it, or moving it from the alert, moves only that time: the next one is put in place first, so the series stays on its days. A monthly one on the 31st falls on the last day of a shorter month and goes back to the 31st after (the line then says `on 31`). The panel marks a repeating reminder with an icon whose tooltip says how often, and the alert says it after the time. This is not the Tasks plugin's `🔁`, which, ticked in the note, would copy the line with its date and time and go off at once; tick a repeating reminder in the panel or the alert.
- Task lines indented under a reminder are its subtasks, shown in the panel as a due task's are: "1/3" after its text lists them, and **Add a subtask…** in its right-click menu writes one. The dialog that opens when a reminder in the panel is clicked lists them too, with checkboxes, a delete button and a field that adds one on Enter; these changes are written at once, while **Save** covers the text, date and time. The alert lists the ones not done yet under the reminder's text. Marking a reminder done in the panel while subtasks are open asks first, and deleting it deletes them with it (Undo puts them all back).
- **Details** in the dialog (when adding a reminder too) hold what does not fit on its line. They are written as plain lines indented right under the reminder, before its subtasks, which is how Markdown continues a list item, so any editor shows them with it. Enter starts a new line and Ctrl+Enter saves. The alert shows the details under the reminder's text, and the panel marks a reminder that has them with a text icon, whose tooltip shows them. A detail line that Markdown would read as a list item, heading or quote gets a backslash in front (`\- x`), so it stays text and never turns into a subtask.
- **Links** in the dialog keep paths, URLs and notes to open with one click. Paste a Windows path (`C:\…`, `\\server\…`, with or without the quotes of Explorer's "Copy as path") or a URL into its field and it is added to the list at once; typed text is added on Enter, and anything that is not a path, URL or link is refused. The pencil gives a link a name to show instead of its file name or site (Enter keeps it, Esc leaves it as it was, and an empty name goes back to the file name); × takes one off. For a reminder being edited, each change is written at once, as subtasks and attachments are; for a new one, with the dialog. They sit next to the attachments in the dialog, and in the note one line each after the details, `- 🔗 [plan.xlsx](<file:///C:/work/plan.xlsx>)`. The alert lists them, and the panel shows a link icon with their count: a click opens the link, or with several, a menu of them.
- Files can be attached to a reminder in that dialog: **Attach a file…**, or drop or paste files anywhere on it (from the computer or from Obsidian's file list). Each goes on its own line under the reminder, `- 📎 [[file]]`, and the panel shows their count with a picture icon when they are all pictures, a paperclip otherwise, the alert lists them, and a click opens one.
  - A picture opens over the dialog or the alert, which stay as they were. The wheel zooms around the pointer, a drag moves the picture, a double click switches between the whole picture and its own size, and the buttons or + - 0 do the same. With several pictures on the reminder, the arrows (or the arrow keys) go through them. Esc, the × or a click beside the picture closes it; **Open in a tab** opens it as a file. Any other file opens in a new tab.
  - A file from outside the vault (or a pasted picture) is copied into the attachments folder (`添付` or `Attachments` next to the reminders note, or the one in settings; an inbox item's files go there too); a file already in the vault is only linked.
  - Taking an attachment off, or deleting its reminder, removes only the line, with Undo. A file the plugin copied goes to the trash (as Obsidian's "Deleted files" setting says) once no note or canvas has linked to it for a day, so a line put back later by hand still finds its file; one linked from another note too stays. Files the plugin did not copy are never deleted.
- To cancel one, delete the line or check it off.

## Inbox note

```
# Inbox

- [ ] 2026-11-20 10:32 Return the library books by Friday
```

- By default `Inbox.md` at the vault root (`受信箱.md` when Obsidian is in Japanese). Another path can be set.
- Every unchecked line (`- [ ]`) counts as unsorted. Sorted items are meant to be removed; a checked line stays but no longer counts.
- The dialog that adds an item, and the one that opens when an item in the panel is clicked, take **Details**, **Links** and **Attachments**. They work, are written in the note and are marked in the panel as a reminder's are (see above). In the edit dialog, links and attachments are written as they change, the text and details with **Save**. A file picked while adding is copied into the vault when the item is added.
- **Remind** moves the details, links and attachments to the reminder, along with any other lines written under the item by hand (subtasks, for one). **Delete** takes the lines under the item with it, and Undo puts them all back.
- There is no field for subtasks: splitting the work into steps is meant for after it has become a reminder or a task. An unchecked line written under an item by hand counts as an item of its own.

Both notes are read again whenever they change, so edits by hand show up right away.

## Links

The text of a reminder, an inbox item, a notice or a due task can hold links, written as standard Markdown. The panel and the reminder alert show them by their words and open them on click; only the link opens, and a click elsewhere in the row edits it (or, for a due task, opens its line) as before. A link whose words are its whole path or URL (as pasted) shows only the file or folder name, or the site (`example.com/…`), so it does not fill the row; the note keeps the full address, which the tooltip and Copy still give.

```markdown
- [ ] 2026-11-25 15:00 Send the quote [Quote](<file://server/share/sales/quote.xlsx>)
- [ ] 2026-11-25 09:12 Check <https://example.com/status>
- [ ] 2026-11-25 09:13 Read [[Meeting notes|the notes]]
```

- A Windows path (`C:\…` or `\\server\…`) or an `https://` address pasted into the inbox or reminder field goes in as such a link, labelled with the selection if there is one. The quotes Explorer's "Copy as path" adds are dropped.
- Web pages open in the browser, notes in Obsidian.
- A `file://` link opens a folder in Explorer, brought to the front, and a file with its application. The button after it copies the path; right-click offers **Open** and **Copy path** too.
- A click outside a link does what it did before (a reminder or an inbox item opens for editing).
- The status bar and notifications show a link by its words only.

Notices and inbox items can come from other programs, so a click on a link is kept from running a program or reaching an unknown server:

- Only documents that cannot hold macros, pictures and media (PDF, `.docx`, `.xlsx`, `.pptx`, text, photos and the like) and folders open without asking. Anything else (`.exe`, `.bat`, `.lnk`, a `.xlsm` or an older `.xls` or `.doc`, which can hold macros, an `.iso`, an unknown extension) asks first, with Cancel as the default.
- A `\\server\…` link to a server not opened before shows the server's name and asks before connecting, since opening it signs in to that server with the Windows account. A server once allowed is remembered.
- Only `https://`, `http://` and `mailto:` addresses open; other schemes (`ms-msdt:`, `search-ms:` and the like, which can run programs) stay text.

## Not announcing twice

Inbox announcements happen once per reminder time per day. If Obsidian is opened later in the day, only the latest time that has passed is announced (with 09:00 and 16:30, opening at 13:00 announces the 09:00 one). Reminders are checked off, so each is announced once. What has been announced is kept in the plugin's `data.json` with the date and dropped when the day changes.

## Notes made on a schedule

Like a weekly review: a note made from a template every week on a set day and time. Pick the template, the day and the time under "Notes made on a schedule" in the settings; add as many as needed.

- It is made once, at the first check (every minute) after the time, with a notification; clicking the one inside Obsidian opens the note.
- One missed while Obsidian was closed is made when it is opened, until the end of the next day, and not after. That way a template that names the note by the day it is made (on Monday, for the week before, say) still gets it right.
- With Templater installed, the template runs as a Templater template (it may name and move the note itself). Without it, the template is copied as it is.
- **Note made** is a path without `.md`; what is in `{{ }}` is a date format, filled with the date it is made for (`Weekly/{{GGGG-[W]WW}}` becomes `Weekly/2026-W51`). When that note is already there, none is made. Under the field, the next time and path are shown. Without Templater the note is made there (or, when it is empty, at the top of the vault as "template name date").

## Commands

| Command | What it does |
|---|---|
| Add to inbox | Opens the input. Enter adds the line (Enter while composing with an IME confirms the IME instead). |
| Add a reminder | Opens the input. Until the text, date and time can be used (a time already passed cannot), the button is off and the line under the fields says what is missing. |
| Open panel | Opens the panel in the right sidebar. |
| Open panel in a tab | Opens the same panel in a tab of the main area. |
| Open agenda | Opens the next four weeks in a tab. |
| Mark all notices as read | Marks every unread notice as read. |
| Open inbox / Open reminders | Opens the note. |
| Check now | Reads the queue and both notes again and shows the list. |

No default hotkeys. Assigning ones to "Add to inbox" and "Add a reminder" in Settings → Hotkeys makes them quick.

## Settings

Path of the inbox note, path of the reminders note, the folder for attachments, the queue folder, summary times (empty turns them off), whether to watch due dates and which folder (empty for the whole vault), Windows notifications on or off, and whether a reminder brings Obsidian to the front and plays a sound. As you type, the note fields suggest the note's default name in each vault folder (not existing notes, which the plugin would append to), the folder field suggests folders, and a note path typed without `.md` gets it.

## What the plugin keeps

Besides the settings, `data.json` holds the notices (the latest 100; beyond that, the oldest read ones go first), recently handled queue files, by name, size and time (the last 200), recently rejected files (the last 20), what has been announced today, when each scheduled note was last made, what was checked off today (for Undo, with a due task's note path and its line as it was; dropped when the day changes), the servers allowed for links (the last 200), and the paths of the files it copied for attachments, so it trashes only those, with when each was first found unlinked.

## Limitations

- Works only while Obsidian is open (messages in the queue wait while it is closed).
- An announcement happens at the first check (every minute) after its time.
- Reminder times are local time on that PC.

## Notes

- The only writes are to the inbox and reminders notes (appending lines, and checking off, editing, deleting or undoing from the panel or the reminder alert), the lines of due tasks checked off, moved or undone from the panel and the subtask lines under them added, checked off or deleted there, deleting or moving files in the queue folder, and files attached to reminders: copied into the attachments folder, and those copies moved to the trash once nothing links to them. No other note, line or file is written.
- Any program running as the same user can drop files into the queue. Text that arrives is only displayed, and a link in it opens only when clicked; a file that is not a known kind of document, or a server not opened before, asks first (see Links).
- Windows notifications use `Notification`. If another plugin replaces `Notification`, this plugin's notifications pass through it too.
- Provided as is, without warranty. Use at your own risk; the author is not liable for any damage arising from its use ([LICENSE](../../LICENSE)).
