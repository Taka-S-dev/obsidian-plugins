import { ItemView, Menu, setIcon, setTooltip, WorkspaceLeaf } from "obsidian";
import { unread } from "./bulletins.ts";
import { doneLabel, type DoneKind } from "./done-today.ts";
import { shortDate, splitStamp } from "./inbox.ts";
import { tabHeaderEl } from "./obsidian-internals.ts";
import { dueReminders, laterDays, listedAsDue, upcomingToday, type Reminder } from "./reminders.ts";
import { classifyDue, daysBetween, type DueTask } from "./tasks.ts";
import { dueRow, extrasMarks, reminderRow } from "./rows.ts";
import { weekday } from "./agenda.ts";
import { hm, ymd } from "./time.ts";
import type Secretary from "./main";

export const PANEL_VIEW = "secretary-panel";

interface SectionOptions {
  /** Lucide icon shown before the title, so each section is told apart at a glance. */
  icon: string;
  title: string;
  count: number;
  /** A button with an icon shows only the icon; its text is the tooltip, naming what it acts on. */
  buttons: { text: string; icon?: string; onClick: () => void }[];
}

/** The side panel: notices, what is left today, and what waits in the inbox. Redrawn after every check. */
export class SecretaryPanel extends ItemView {
  /**
   * The one-line folds ("3 after tomorrow", "Done today (2)") toggled from how they start: closed in
   * a sidebar, open in a wide tab. Forgotten when the panel is reopened.
   */
  private openFolds = new Set<string>();

  constructor(leaf: WorkspaceLeaf, private plugin: Secretary) {
    super(leaf);
  }

  getViewType(): string {
    return PANEL_VIEW;
  }

  getDisplayText(): string {
    return this.plugin.s.panel.title;
  }

  /**
   * The tab's right-click menu and the "More options" menu also open the agenda, and, from the
   * sidebar, the same panel in a wide tab.
   */
  onPaneMenu(menu: Menu, source: string): void {
    const c = this.plugin.s.commands;
    if (!this.isWide()) menu.addItem((i) => i.setTitle(c.openPanelTab).setIcon("panel-top").setSection("open").onClick(() => void this.plugin.openPanelTab()));
    menu.addItem((i) => i.setTitle(c.openAgenda).setIcon("calendar-days").setSection("open").onClick(() => void this.plugin.openAgenda()));
    super.onPaneMenu(menu, source);
  }

  /** In the main area the rows would stretch across the screen; a column keeps them readable. */
  fitWidth(): void {
    this.contentEl.toggleClass("is-wide", this.isWide());
  }

  /** Moves the "as of" time on, for a check that found nothing new to draw. */
  showTime(): void {
    const snap = this.plugin.snapshot;
    if (snap) this.contentEl.querySelector(".secretary-footer")?.setText(this.plugin.s.panel.checkedAt(hm(snap.now)));
  }

  /** Open in the main area rather than a sidebar. */
  isWide(): boolean {
    return this.leaf.getRoot() === this.app.workspace.rootSplit;
  }

  getIcon(): string {
    return "bell";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  async onClose(): Promise<void> {
    tabHeaderEl(this.leaf)?.removeClass("secretary-unread");
  }

  render(): void {
    const t = this.plugin.s.panel;
    const snap = this.plugin.snapshot;
    const root = this.contentEl;
    root.empty();
    root.addClass("secretary-panel");
    this.fitWidth();
    const now = snap?.now ?? new Date();
    const wide = this.isWide();
    if (wide) this.summary(root, now);

    // Notices from other programs. Text is set as text, never parsed as HTML or Markdown.
    // Reading one only clears its mark; it stays listed until it is marked done.
    const notices = snap?.bulletins ?? [];
    const unreadCount = unread(notices).length;
    const readCount = notices.length - unreadCount;
    const rejected = snap?.rejected ?? [];
    // The panel's own tab carries a dot while a notice is unread, for when the panel is out of sight.
    tabHeaderEl(this.leaf)?.toggleClass("secretary-unread", unreadCount > 0);
    if (notices.length > 0 || rejected.length > 0) {
      const buttons: SectionOptions["buttons"] = [];
      if (unreadCount > 1) buttons.push({ text: t.markAllRead, onClick: () => void this.plugin.markRead() });
      if (readCount > 1) buttons.push({ text: t.clearRead, onClick: () => void this.plugin.dismiss() });
      const body = this.section(root, { icon: "bell", title: t.bulletins, count: notices.length, buttons });
      if (notices.length === 0) body.createDiv({ cls: "secretary-empty", text: t.noBulletins });
      for (const b of notices) {
        const row = body.createDiv({ cls: ["secretary-row", "secretary-bulletin", ...(b.read ? [] : ["is-unread"])] });
        const text = row.createDiv({ cls: "secretary-bulletin-text" });
        text.createDiv({ cls: "secretary-meta", text: b.source ? `${b.at.slice(11)} ${b.source}` : b.at.slice(11) });
        this.plugin.links.render(text.createDiv({ cls: "secretary-multiline" }), b.text);
        const actions = row.createDiv({ cls: "secretary-row-actions" });
        if (!b.read) actions.createEl("button", { text: t.markRead }).addEventListener("click", () => void this.plugin.markRead(b.id));
        actions.createEl("button", { text: t.done }).addEventListener("click", () => void this.plugin.dismiss(b.id));
      }
      if (rejected.length > 0) {
        const row = body.createDiv({ cls: "secretary-row secretary-bulletin" });
        const r = row.createDiv({ cls: "secretary-bulletin-text secretary-warning", text: t.rejected(rejected.length) });
        r.setAttr("title", rejected.map((x) => `${x.name}: ${this.plugin.s.queue.reasons[x.reason]}`).join("\n"));
        row.createEl("button", { text: t.dismiss }).addEventListener("click", () => void this.plugin.clearRejected());
      }
    }

    // In a wide tab the sections stand side by side as cards; in a sidebar, one under another.
    const area = wide ? root.createDiv({ cls: "secretary-grid" }) : root;

    // Due dates from Tasks plugin lines. Clicking a row opens its note at that line; Done checks it off.
    if (snap?.dueTasks === null) {
      const dBody = this.section(area, { icon: "calendar-clock", title: t.due, count: 0, buttons: [] });
      dBody.createDiv({ cls: "secretary-empty", text: t.dueOff });
    } else {
      const due = classifyDue(panelDue(snap?.dueTasks ?? [], now), now);
      // Overdue ones say by how many days, so a long-forgotten one stands out from yesterday's.
      const rows: [DueTask, string, boolean][] = [
        ...due.overdue.map((d): [DueTask, string, boolean] => [d, t.overdueDays(daysBetween(d.due, ymd(now))), true]),
        ...due.today.map((d): [DueTask, string, boolean] => [d, t.todayTag, false]),
        ...due.tomorrow.map((d): [DueTask, string, boolean] => [d, t.tomorrowTag, false]),
      ];
      const agendaButton = { text: this.plugin.s.commands.openAgenda, icon: "calendar-days", onClick: () => void this.plugin.openAgenda() };
      const dBody = this.section(area, { icon: "calendar-clock", title: t.due, count: due.overdue.length + due.today.length, buttons: [agendaButton] });
      if (rows.length === 0 && due.later.length === 0) dBody.createDiv({ cls: "secretary-empty", text: t.noDue });
      for (const [task, tag, warn] of rows) dueRow(this.plugin, dBody, task, tag, warn, ymd(now));
      // Later due dates are counted on one line, as later reminders are, and listed when it is opened.
      if (due.later.length > 0) {
        this.fold(dBody, "due-later", t.laterDue(due.later.length), (body) => {
          for (const task of due.later) dueRow(this.plugin, body, task, shortDate(task.due, ymd(now)), false, ymd(now));
        });
      }
      this.doneList(dBody, "due", ymd(now));
    }

    const reminders = snap?.reminders ?? [];
    // Passed but not checked off (waiting in the alert, or its alert was closed elsewhere) first.
    const passed = dueReminders(reminders, now);
    const upcoming = [...passed, ...upcomingToday(reminders, now)];
    const c = this.plugin.s.commands;
    const rBody = this.section(area, {
      icon: "alarm-clock",
      title: t.reminders,
      count: upcoming.length,
      buttons: [
        { text: c.addReminder, icon: "plus", onClick: () => this.plugin.openReminderModal() },
        { text: c.openReminders, icon: "file-text", onClick: () => this.plugin.openReminders() },
      ],
    });
    if (upcoming.length === 0) rBody.createDiv({ cls: "secretary-empty", text: t.noReminders });
    // Clicking a reminder edits its date, time and text; Ctrl+click, or its menu, opens its line in
    // the note (to delete it there). Done checks it off.
    for (const r of upcoming) reminderRow(this.plugin, rBody, r, when(r, ymd(now)), passed.includes(r));
    // Reminders on later days are counted on one line and listed, soonest first, when it is opened.
    const later = laterDays(reminders, now).filter((r) => !listedAsDue(r, now)).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    if (later.length > 0) {
      this.fold(rBody, "reminders-later", t.later(later.length), (body) => {
        for (const r of later) reminderRow(this.plugin, body, r, when(r, ymd(now)), false);
      });
    }
    this.doneList(rBody, "reminder", ymd(now));

    const inbox = snap?.inbox ?? [];
    const iBody = this.section(area, {
      icon: "inbox",
      title: t.inbox,
      count: inbox.length,
      buttons: [
        { text: c.capture, icon: "plus", onClick: () => this.plugin.openCaptureModal() },
        { text: c.openInbox, icon: "file-text", onClick: () => this.plugin.openInbox() },
      ],
    });
    if (inbox.length === 0) iBody.createDiv({ cls: "secretary-empty", text: t.emptyInbox });
    // As with reminders: clicking an item edits it, Ctrl+click or its menu opens its line.
    // Each can also become a reminder (it then leaves the inbox) or be checked off as dealt with.
    for (const item of inbox) {
      const row = iBody.createDiv({ cls: "secretary-row secretary-clickable secretary-reminder" });
      // When it was added is a muted, short label, so the text has the row.
      const text = row.createDiv({ cls: "secretary-reminder-text" });
      const parts = splitStamp(item.text, ymd(now));
      if (parts) text.createSpan({ cls: "secretary-stamp", text: parts.stamp });
      this.plugin.links.render(text.createSpan(), parts?.text ?? item.text);
      extrasMarks(this.plugin, text, item, () => this.plugin.editInboxItem(item));
      row.addEventListener("click", (event) => {
        if (event.ctrlKey || event.metaKey) void this.plugin.openInboxItem(item);
        else this.plugin.editInboxItem(item);
      });
      setTooltip(row, t.inboxTip);
      row.addEventListener("contextmenu", (event) => {
        const menu = new Menu();
        menu.addItem((i) => i.setTitle(t.edit).setIcon("pencil").onClick(() => this.plugin.editInboxItem(item)));
        menu.addItem((i) => i.setTitle(t.openLine).setIcon("file-text").onClick(() => void this.plugin.openInboxItem(item)));
        menu.addItem((i) => i.setTitle(t.toReminder).setIcon("alarm-clock").onClick(() => this.plugin.remindFromInbox(item)));
        menu.addItem((i) => i.setTitle(t.done).setIcon("check").onClick(() => void this.plugin.completeInboxItem(item)));
        menu.addSeparator();
        menu.addItem((i) => i.setTitle(t.delete).setIcon("trash-2").setWarning(true).onClick(() => void this.plugin.deleteInboxItem(item)));
        menu.showAtMouseEvent(event);
      });
      const button = (text: string, run: () => void) =>
        row.createEl("button", { text }).addEventListener("click", (event) => {
          event.stopPropagation();
          run();
        });
      button(t.toReminder, () => this.plugin.remindFromInbox(item));
      button(t.done, () => void this.plugin.completeInboxItem(item));
    }
    this.doneList(iBody, "inbox", ymd(now));

    if (snap) root.createDiv({ cls: "secretary-note secretary-footer", text: t.checkedAt(hm(snap.now)) });
  }

  /**
   * One line under the section, "Done today (2)", that opens the ones checked off today, struck
   * through, each with Undo: a Done pressed by mistake can be found again until the day is over.
   */
  private doneList(body: HTMLElement, kind: DoneKind, today: string): void {
    const t = this.plugin.s.panel;
    const entries = this.plugin.doneToday.filter((e) => e.kind === kind);
    if (entries.length === 0) return;
    this.fold(body, `done-${kind}`, t.doneToday(entries.length), (list) => {
      // The latest first.
      for (const entry of [...entries].reverse()) {
        const row = list.createDiv({ cls: "secretary-row secretary-reminder secretary-done" });
        row.createDiv({ cls: "secretary-reminder-text", text: doneLabel(entry, today) });
        row.createEl("button", { text: t.undo }).addEventListener("click", () => void this.plugin.undoDone(entry));
      }
    });
  }

  /**
   * One muted line with a chevron that opens a list under it, so what is not for now takes a single
   * line until it is wanted.
   */
  private fold(body: HTMLElement, key: string, label: string, fill: (body: HTMLElement) => void): void {
    // A wide tab has the room, so there folds start open and the set holds the ones closed.
    const open = this.isWide() !== this.openFolds.has(key);
    const toggle = body.createDiv({ cls: "secretary-note secretary-clickable secretary-fold" });
    setIcon(toggle.createSpan({ cls: "secretary-fold-icon" }), open ? "chevron-down" : "chevron-right");
    toggle.createSpan({ text: label });
    toggle.setAttr("aria-expanded", String(open));
    toggle.addEventListener("click", () => {
      if (this.openFolds.has(key)) this.openFolds.delete(key);
      else this.openFolds.add(key);
      this.render();
    });
    // Indented under a guide line, so what belongs to the fold reads apart from the rows around it.
    if (open) fill(body.createDiv({ cls: "secretary-fold-body" }));
  }

  /**
   * The top of a wide tab: today's date and how many things are overdue, due today and in the
   * inbox, so the state of things shows before any list is read.
   */
  private summary(root: HTMLElement, now: Date): void {
    const t = this.plugin.s.panel;
    const snap = this.plugin.snapshot;
    const today = ymd(now);
    const reminders = snap?.reminders ?? [];
    const due = classifyDue(panelDue(snap?.dueTasks ?? [], now), now);
    const counts: [string, number, string][] = [
      [t.agendaOverdue, due.overdue.length + dueReminders(reminders, now).length, "is-warning"],
      [t.todayTag, due.today.length + upcomingToday(reminders, now).length, "is-accent"],
      [t.inbox, snap?.inbox?.length ?? 0, ""],
    ];
    const head = root.createDiv({ cls: "secretary-summary" });
    head.createDiv({ cls: "secretary-summary-date", text: t.dayHeading(shortDate(today, today), t.weekdays[weekday(today)]) });
    const chips = head.createDiv({ cls: "secretary-summary-counts" });
    for (const [label, n, cls] of counts) {
      const chip = chips.createDiv({ cls: ["secretary-chip", ...(n > 0 && cls ? [cls] : [])] });
      chip.createSpan({ cls: "secretary-chip-count", text: String(n) });
      chip.createSpan({ text: label });
    }
  }

  private section(root: HTMLElement, o: SectionOptions): HTMLElement {
    const section = root.createDiv({ cls: "secretary-section" });
    const head = section.createDiv({ cls: "secretary-head" });
    const title = head.createDiv({ cls: "secretary-title" });
    setIcon(title.createSpan({ cls: "secretary-title-icon" }), o.icon);
    title.createSpan({ text: o.count > 0 ? `${o.title} (${o.count})` : o.title });
    const actions = head.createDiv({ cls: "secretary-actions" });
    for (const b of o.buttons) {
      if (b.icon) {
        const el = actions.createDiv({ cls: "clickable-icon", attr: { "aria-label": b.text } });
        setIcon(el, b.icon);
        setTooltip(el, b.text);
        el.addEventListener("click", b.onClick);
      } else {
        actions.createEl("button", { text: b.text }).addEventListener("click", b.onClick);
      }
    }
    return section.createDiv({ cls: "secretary-body" });
  }
}

/** A reminder's time, with its date when it is not today's. */
function when(r: Reminder, today: string): string {
  return r.date === today ? r.time : `${shortDate(r.date, today)} ${r.time}`;
}

/** The due tasks the panel lists: a reminder with a due date only when it is not with the reminders. */
function panelDue(tasks: DueTask[], now: Date): DueTask[] {
  return tasks.filter((t) => !t.remindAt || listedAsDue({ due: t.due, date: t.remindAt.date }, now));
}
