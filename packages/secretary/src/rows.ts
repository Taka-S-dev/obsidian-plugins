// Rows for a reminder and a due task, shared by the side panel and the agenda, so both act alike.
import { Menu, getIcon, setIcon, setTooltip } from "obsidian";
import type { Reminder } from "./reminders.ts";
import { shortDate } from "./inbox.ts";
import { plainText } from "./links.ts";
import { isImage, type Attachment } from "./attachments.ts";
import { ruleLabel } from "./repeat.ts";
import { ymd } from "./time.ts";
import { addDays, progress, type DueTask, type SubtaskHost } from "./tasks.ts";
import type Secretary from "./main";

/**
 * A due task: its tag (days overdue, today, tomorrow, or the date) and text, with its links. A
 * click opens its line; Done, or its menu, checks it off, and the menu also moves its due date or
 * sets a reminder for it. With subtasks, "1/3" after the text shows them under the row.
 */
export function dueRow(plugin: Secretary, body: HTMLElement, task: DueTask, tag: string, warn: boolean, today: string): void {
  const t = plugin.s.panel;
  const row = body.createDiv({ cls: "secretary-row secretary-clickable secretary-reminder" });
  const text = row.createDiv({ cls: "secretary-reminder-text" });
  text.createSpan({ cls: warn ? "secretary-time secretary-warning" : "secretary-time", text: tag });
  plugin.links.render(text.createSpan(), task.body);
  if (task.remindAt) {
    const at = task.remindAt;
    glue(text);
    text.createSpan({ cls: "secretary-due-by", text: t.remindAtTag(at.date === today ? at.time : `${shortDate(at.date, today)} ${at.time}`) });
  }
  const shown = subtaskChip(plugin, text, task);
  row.setAttr("title", `${task.due}  ${task.path}`);
  row.addEventListener("click", () => void plugin.openTask(task));
  row.addEventListener("contextmenu", (event) => {
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(t.openLine).setIcon("file-text").onClick(() => void plugin.openTask(task)));
    menu.addItem((i) => i.setTitle(t.done).setIcon("check").onClick(() => void plugin.completeTask(task)));
    menu.addSeparator();
    // From today, so an overdue task moves forward, not to the day after its old date.
    const tomorrow = addDays(today, 1);
    if (task.due !== tomorrow) menu.addItem((i) => i.setTitle(t.toTomorrow).setIcon("calendar-plus").onClick(() => void plugin.moveTask(task, tomorrow)));
    menu.addItem((i) => i.setTitle(t.toNextWeek).setIcon("calendar-range").onClick(() => void plugin.moveTask(task, addDays(today, 7))));
    menu.addItem((i) => i.setTitle(t.pickDate).setIcon("calendar").onClick(() => plugin.pickTaskDate(task)));
    menu.addSeparator();
    // A reminder already has its time: it is changed in the reminder's dialog, opened by a click.
    if (!task.remindAt) menu.addItem((i) => i.setTitle(t.remindTask).setIcon("alarm-clock").onClick(() => plugin.remindTask(task)));
    menu.addItem((i) => i.setTitle(t.addSubtask).setIcon("list-plus").onClick(() => plugin.promptSubtask(task)));
    menu.showAtMouseEvent(event);
  });
  row.createEl("button", { text: t.done }).addEventListener("click", (event) => {
    event.stopPropagation();
    void plugin.completeTask(task);
  });
  if (shown) subtaskRows(plugin, body, task);
}

/**
 * Keeps what comes next (a "1/3" or "due 12/31" label) on the line of the text's last characters.
 * Japanese text may break between any two characters, so without it a label could start a line
 * of its own and look like another item. U+2060 WORD JOINER allows no break on either side.
 */
/** How often a reminder comes back, as the dialog names it ("Every week (Monday)"). */
export function repeatLabel(plugin: Secretary, r: Reminder): string {
  return ruleLabel(plugin.s.capture, r.rule, r.date);
}

/** The details for a tooltip: links by their words, and not too long. */
function notesTip(notes: string): string {
  const text = plainText(notes);
  return text.length > NOTES_TIP_MAX ? `${text.slice(0, NOTES_TIP_MAX)}…` : text;
}

const NOTES_TIP_MAX = 300;

/**
 * An icon drawn on a no-break space, as a mask in the text colour. Not an icon element: that is a
 * box the line may break before, leaving the mark alone at the start of a line (see subtaskChip).
 */
function mark(el: HTMLElement, icon: string): void {
  const url = iconUrl(icon);
  const span = el.createSpan({ cls: "secretary-mark", text: "\u00A0" });
  if (url) span.setCssProps({ "--secretary-mark-icon": url });
}

const iconUrls = new Map<string, string | null>();

/** An Obsidian icon as a CSS url(), for a mask; null when there is no such icon. */
function iconUrl(icon: string): string | null {
  if (!iconUrls.has(icon)) {
    const svg = getIcon(icon);
    iconUrls.set(icon, svg ? `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}")` : null);
  }
  return iconUrls.get(icon) ?? null;
}

function glue(el: HTMLElement): void {
  el.appendText("\u2060");
}

/**
 * "1/3" after the text of a due task or reminder with subtasks; a click shows or hides them.
 * Returns whether they are shown.
 */
function subtaskChip(plugin: Secretary, text: HTMLElement, host: SubtaskHost): boolean {
  if (host.subtasks.length === 0) return false;
  glue(text);
  const t = plugin.s.panel;
  const shown = plugin.subtasksShown(host);
  const { done, total } = progress(host.subtasks);
  // Characters, not an icon: an icon is a box the line may break before, whatever glue() says.
  const chip = text.createSpan({ cls: ["secretary-subtask-count", ...(done === total ? ["is-complete"] : [])] });
  chip.setText(`${shown ? "▾" : "▸"} ${t.subtasks(done, total)}`);
  chip.setAttr("aria-expanded", String(shown));
  setTooltip(chip, t.subtasksTip(done, total));
  chip.addEventListener("click", (event) => {
    event.stopPropagation();
    plugin.toggleSubtasks(host);
  });
  return shown;
}

/**
 * The subtasks under a due task or reminder, indented as in the note. Open ones can be checked
 * off; done ones are struck through. A click opens the line in the note, and the menu also deletes
 * it. The last line adds another.
 */
function subtaskRows(plugin: Secretary, body: HTMLElement, host: SubtaskHost): void {
  const t = plugin.s.panel;
  const list = body.createDiv({ cls: "secretary-fold-body secretary-subtasks" });
  for (const sub of host.subtasks) {
    const row = list.createDiv({ cls: ["secretary-row", "secretary-clickable", "secretary-reminder", ...(sub.done ? ["secretary-done"] : [])] });
    row.style.setProperty("--secretary-depth", String(sub.depth - 1));
    plugin.links.render(row.createDiv({ cls: "secretary-reminder-text" }), sub.body);
    row.addEventListener("click", () => void plugin.openLine(host.path, sub.line));
    row.addEventListener("contextmenu", (event) => {
      event.stopPropagation();
      const menu = new Menu();
      menu.addItem((i) => i.setTitle(t.openLine).setIcon("file-text").onClick(() => void plugin.openLine(host.path, sub.line)));
      if (!sub.done) menu.addItem((i) => i.setTitle(t.done).setIcon("check").onClick(() => void plugin.completeSubtask(host, sub)));
      menu.addSeparator();
      menu.addItem((i) => i.setTitle(t.delete).setIcon("trash-2").setWarning(true).onClick(() => void plugin.deleteSubtask(host, sub)));
      menu.showAtMouseEvent(event);
    });
    if (!sub.done) {
      row.createEl("button", { text: t.done }).addEventListener("click", (event) => {
        event.stopPropagation();
        void plugin.completeSubtask(host, sub);
      });
    }
  }
  const add = list.createDiv({ cls: "secretary-note secretary-clickable secretary-fold" });
  setIcon(add.createSpan({ cls: "secretary-fold-icon" }), "plus");
  add.createSpan({ text: t.addSubtaskTitle });
  add.addEventListener("click", () => plugin.promptSubtask(host));
}

/**
 * The marks for what is kept under a reminder or inbox item: its details, links and files. `edit`
 * opens its dialog, where they are listed.
 */
export function extrasMarks(plugin: Secretary, text: HTMLElement, e: { notes: string; links: string[]; attachments: Attachment[] }, edit: () => void): void {
  const t = plugin.s.panel;
  if (e.notes) {
    // A mark for the details, which the tooltip shows; a click opens the entry with them.
    glue(text);
    const chip = text.createSpan({ cls: "secretary-subtask-count secretary-notes-mark" });
    mark(chip, "align-left");
    setTooltip(chip, notesTip(e.notes));
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      edit();
    });
  }
  if (e.links.length > 0) {
    // The entry's links: a click opens the one there is, or lists them to pick from.
    glue(text);
    const chip = text.createSpan({ cls: "secretary-subtask-count secretary-links-mark" });
    mark(chip, "link");
    chip.appendText(`\u00A0${e.links.length}`);
    setTooltip(chip, e.links.map((l) => plainText(l)).join("\n"));
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      plugin.links.openAny(e.links, event);
    });
  }
  if (e.attachments.length > 0) {
    // How many files are attached; a click opens the entry, where they are listed.
    glue(text);
    const chip = text.createSpan({ cls: "secretary-subtask-count secretary-attachment-count" });
    // A picture's mark when every file is a picture, a paperclip otherwise.
    mark(chip, e.attachments.every((a) => isImage(a.target)) ? "image" : "paperclip");
    chip.appendText(`\u00A0${e.attachments.length}`);
    setTooltip(chip, t.attachmentsTip(e.attachments.length));
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      edit();
    });
  }
}

/**
 * A reminder, after its time (and "overdue" once passed). Clicking it edits its date, time and
 * text; Ctrl+click, or its menu, opens its line in the note. Done checks it off. Its subtasks are
 * shown as a due task's are.
 */
export function reminderRow(plugin: Secretary, body: HTMLElement, r: Reminder, when: string, passed: boolean): void {
  const t = plugin.s.panel;
  const row = body.createDiv({ cls: "secretary-row secretary-clickable secretary-reminder" });
  const text = row.createDiv({ cls: "secretary-reminder-text" });
  if (passed) text.createSpan({ cls: "secretary-time secretary-warning", text: t.overdueTag });
  text.createSpan({ cls: "secretary-time", text: when });
  plugin.links.render(text.createSpan(), r.text);
  if (r.due) {
    const today = ymd(new Date());
    glue(text);
    text.createSpan({ cls: r.due < today ? "secretary-due-by secretary-warning" : "secretary-due-by", text: t.dueBy(shortDate(r.due, today)) });
  }
  if (r.rule.repeat !== "") {
    // A mark for a reminder that comes back; the tooltip says how often.
    glue(text);
    const chip = text.createSpan({ cls: "secretary-subtask-count secretary-repeat-mark" });
    mark(chip, "repeat");
    setTooltip(chip, repeatLabel(plugin, r));
  }
  const host = plugin.reminderHost(r);
  const shown = subtaskChip(plugin, text, host);
  extrasMarks(plugin, text, r, () => plugin.editReminder(r));
  row.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey) void plugin.openReminder(r);
    else plugin.editReminder(r);
  });
  setTooltip(row, t.reminderTip);
  row.addEventListener("contextmenu", (event) => {
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(t.edit).setIcon("pencil").onClick(() => plugin.editReminder(r)));
    menu.addItem((i) => i.setTitle(t.openLine).setIcon("file-text").onClick(() => void plugin.openReminder(r)));
    menu.addItem((i) => i.setTitle(t.done).setIcon("check").onClick(() => void plugin.completeReminder(r)));
    menu.addItem((i) => i.setTitle(t.addSubtask).setIcon("list-plus").onClick(() => plugin.promptSubtask(host)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(t.delete).setIcon("trash-2").setWarning(true).onClick(() => void plugin.deleteReminder(r)));
    menu.showAtMouseEvent(event);
  });
  row.createEl("button", { text: t.done }).addEventListener("click", (event) => {
    event.stopPropagation();
    void plugin.completeReminder(r);
  });
  if (shown) subtaskRows(plugin, body, host);
}
