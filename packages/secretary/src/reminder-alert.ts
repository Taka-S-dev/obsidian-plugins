import { App, ButtonComponent, Modal, setIcon } from "obsidian";
import type { Strings } from "./i18n.ts";
import { isImage, type Attachment } from "./attachments.ts";
import type { Reminder } from "./reminders.ts";

export const SNOOZE_MINUTES = [10, 60] as const;

/**
 * The alert comes up over whatever was being clicked or typed. Its buttons wait this long after a
 * reminder appears, so a click or key meant for something else does not mark it done.
 */
export const ARM_MS = 1_000;

export interface ReminderAlertActions {
  /** How often a repeating reminder comes back ("Every week (Monday)"). */
  repeatLabel(r: Reminder): string;
  /** Writes a reminder's text with its links. */
  renderText(el: HTMLElement, text: string): void;
  /** Writes an attached file as a link that opens it; `all` are the reminder's attachments. */
  renderAttachment(el: HTMLElement, att: Attachment, all: Attachment[]): void;
  /** Checks the reminder off. Resolves to false when its line could not be updated. */
  done(r: Reminder): Promise<boolean>;
  /** Moves the reminder later by that many minutes. Resolves to false when its line could not be updated. */
  snooze(r: Reminder, minutes: number): Promise<boolean>;
  /** Moves the reminder to the same time tomorrow. */
  tomorrow(r: Reminder): Promise<boolean>;
  /** Asks for a date and time (and the text) in the reminder modal; null when that is cancelled. */
  pick(r: Reminder): Promise<boolean | null>;
  /** Asks for one date and time for that many reminders; null when that is cancelled. */
  pickAll(count: number): Promise<{ date: string; time: string } | null>;
  /** Moves the reminder to that date and time. */
  moveTo(r: Reminder, date: string, time: string): Promise<boolean>;
  /** The alert closed, possibly with reminders still in it; they stay unchecked. */
  closed(): void;
}

/**
 * The reminders that are due, in the middle of the screen until each is dealt with: done, or
 * snoozed. Reminders that come due while it is open join it. Closing it (Close, Esc, ×) leaves the
 * ones left unchecked; the panel lists them as overdue until they are checked off there.
 */
export class ReminderAlert extends Modal {
  private readonly left = new Map<Reminder, HTMLElement>();
  /** Each row's time, relabelled when the day changes while the alert is open. */
  private readonly times = new Map<Reminder, HTMLElement>();
  /** Runs an action on one row as its own button would. */
  private readonly runs = new Map<Reminder, (action: () => Promise<boolean | null>) => Promise<void>>();
  private listEl!: HTMLElement;
  /** Snoozes every reminder left at once; shown while there are two or more. */
  private bulkEl!: HTMLElement;
  private readonly bulkButtons: ButtonComponent[] = [];
  /** The bulk buttons wait like a row's do, counted from the latest reminder to come in. */
  private bulkReadyAt = 0;
  private bulkBusy = false;
  /** Reminders handed in before the alert was drawn. */
  private pending: Reminder[];

  constructor(
    app: App,
    private s: Strings,
    private today: string,
    first: Reminder[],
    private actions: ReminderAlertActions,
  ) {
    super(app);
    this.pending = first;
    // The close button stays put while a long list scrolls.
    this.modalEl.addClass("secretary-scroll-body");
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("secretary-alert");
    this.titleEl.setText(this.s.alert.title);
    this.keepOpenOnOutsideClick();
    this.bulkSection(contentEl);
    this.listEl = contentEl.createDiv();
    for (const r of this.pending) this.addRow(r);
    this.pending = [];
    this.updateBulk();
    const footer = contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(footer).setButtonText(this.s.alert.ok).setCta().onClick(() => this.close());
    // Keys being typed when the alert comes up go to the alert itself, not to a button: Enter or
    // Space would otherwise press it. Esc still closes the alert.
    this.modalEl.tabIndex = -1;
    window.setTimeout(() => this.modalEl.focus(), 0);
  }

  /**
   * Adds reminders that came due while the alert is open. One already in it is left as it is: past
   * midnight the reminders still unchecked come due again, and the alert may have been open since.
   */
  add(reminders: Reminder[], today: string): void {
    const shown = [...this.pending, ...this.left.keys()];
    const fresh = reminders.filter((r) => !shown.some((s) => s.date === r.date && s.time === r.time && s.text === r.text));
    if (today !== this.today) {
      this.today = today;
      for (const [r, el] of this.times) el.setText(this.timeLabel(r));
    }
    if (!this.listEl) {
      this.pending.push(...fresh);
      return;
    }
    for (const r of fresh) this.addRow(r);
    this.updateBulk();
  }

  onClose(): void {
    this.contentEl.empty();
    this.actions.closed();
  }

  private addRow(r: Reminder): void {
    const a = this.s.alert;
    const row = this.listEl.createDiv({ cls: "secretary-alert-item" });
    const when = row.createDiv({ cls: "secretary-alert-time" });
    this.times.set(r, when.createSpan({ text: this.timeLabel(r) }));
    if (r.rule.repeat !== "") when.createSpan({ cls: "secretary-alert-repeat", text: this.actions.repeatLabel(r) });
    if (r.due) when.createSpan({ cls: r.due < this.today ? "secretary-due-by secretary-warning" : "secretary-due-by", text: this.s.alert.dueBy(r.due) });
    this.actions.renderText(row.createDiv({ cls: "secretary-alert-text" }), r.text);
    // The details, line by line, with their links.
    if (r.notes) {
      const notes = row.createDiv({ cls: "secretary-alert-notes" });
      for (const line of r.notes.split("\n")) this.actions.renderText(notes.createDiv(), line);
    }
    // What is left to do under it, so the alert says it without opening the note.
    const open = r.subtasks.filter((s) => !s.done);
    if (open.length > 0) {
      const list = row.createEl("ul", { cls: "secretary-alert-subtasks" });
      for (const sub of open) this.actions.renderText(list.createEl("li"), sub.body);
    }
    // The reminder's links, each opening with a click.
    if (r.links.length > 0) {
      const links = row.createDiv({ cls: "secretary-alert-files" });
      for (const link of r.links) {
        const item = links.createDiv({ cls: "secretary-alert-file" });
        setIcon(item.createSpan({ cls: "secretary-alert-file-icon" }), "link");
        this.actions.renderText(item.createSpan(), link);
      }
    }
    // Attached files, each a link that opens it (a picture over the alert, in the image viewer).
    if (r.attachments.length > 0) {
      const files = row.createDiv({ cls: "secretary-alert-files" });
      for (const att of r.attachments) {
        const item = files.createDiv({ cls: "secretary-alert-file" });
        setIcon(item.createSpan({ cls: "secretary-alert-file-icon" }), isImage(att.target) ? "image" : "paperclip");
        this.actions.renderAttachment(item.createSpan(), att, r.attachments);
      }
    }
    const buttons = row.createDiv({ cls: "secretary-alert-buttons" });
    const error = row.createDiv({ cls: "secretary-alert-error" });
    const all: ButtonComponent[] = [];
    // A press that began before the buttons were ready does not count when it is released after.
    const readyAt = Date.now() + ARM_MS;
    let pressedAt = 0;
    buttons.addEventListener("pointerdown", () => (pressedAt = Date.now()), true);
    const ready = (event: MouseEvent) => Date.now() >= readyAt && (event.detail === 0 || pressedAt >= readyAt);
    const act = async (event: MouseEvent, run: () => Promise<boolean | null>) => {
      if (ready(event)) await perform(run);
    };
    const perform = async (run: () => Promise<boolean | null>) => {
      all.forEach((b) => b.setDisabled(true));
      error.setText("");
      let ok: boolean | null = false;
      try {
        ok = await run();
      } catch (e) {
        console.error("[secretary] could not update a reminder", e);
      }
      if (ok === null) {
        all.forEach((b) => b.setDisabled(false));
        return;
      }
      if (!ok) {
        // Kept in the alert so it can be tried again, or the note edited by hand.
        error.setText(a.failed);
        all.forEach((b) => b.setDisabled(false));
        return;
      }
      row.remove();
      this.left.delete(r);
      this.times.delete(r);
      this.runs.delete(r);
      if (this.left.size === 0) this.close();
      else this.updateBulk();
    };
    this.runs.set(r, perform);
    all.push(new ButtonComponent(buttons).setButtonText(a.done).setCta().onClick((e) => void act(e, () => this.actions.done(r))));
    for (const minutes of SNOOZE_MINUTES) {
      all.push(new ButtonComponent(buttons).setButtonText(a.snooze(minutes)).onClick((e) => void act(e, () => this.actions.snooze(r, minutes))));
    }
    all.push(new ButtonComponent(buttons).setButtonText(a.tomorrow).setTooltip(a.tomorrowTooltip(r.time)).onClick((e) => void act(e, () => this.actions.tomorrow(r))));
    all.push(new ButtonComponent(buttons).setButtonText(a.pick).onClick((e) => void act(e, () => this.actions.pick(r))));
    // Greyed out until ready, so the wait is visible rather than a click that does nothing.
    all.forEach((b) => b.setDisabled(true));
    window.setTimeout(() => {
      if (row.isConnected) all.forEach((b) => b.setDisabled(false));
    }, ARM_MS);
    this.left.set(r, row);
    this.bulkReadyAt = readyAt;
    this.bulkButtons.forEach((b) => b.setDisabled(true));
    window.setTimeout(() => this.updateBulk(), ARM_MS);
  }

  /** "All of them": the same snooze and tomorrow buttons, for every reminder still in the alert. */
  private bulkSection(parent: HTMLElement): void {
    const a = this.s.alert;
    this.bulkEl = parent.createDiv({ cls: "secretary-alert-all" });
    this.bulkEl.createSpan({ cls: "secretary-alert-all-label", text: a.all });
    const buttons = this.bulkEl.createDiv({ cls: "secretary-alert-buttons" });
    let pressedAt = 0;
    buttons.addEventListener("pointerdown", () => (pressedAt = Date.now()), true);
    const bulk = (event: MouseEvent, action: (r: Reminder) => Promise<boolean>) => {
      const ready = Date.now() >= this.bulkReadyAt && (event.detail === 0 || pressedAt >= this.bulkReadyAt);
      if (ready && !this.bulkBusy) void this.runAll(action);
    };
    for (const minutes of SNOOZE_MINUTES) {
      this.bulkButtons.push(new ButtonComponent(buttons).setButtonText(a.snooze(minutes)).onClick((e) => bulk(e, (r) => this.actions.snooze(r, minutes))));
    }
    this.bulkButtons.push(new ButtonComponent(buttons).setButtonText(a.tomorrow).setTooltip(a.allTomorrowTooltip).onClick((e) => bulk(e, (r) => this.actions.tomorrow(r))));
    // One date and time for them all. Only the reminders there when it was pressed move: one that
    // comes due while the time is being picked was not counted in it.
    this.bulkButtons.push(
      new ButtonComponent(buttons).setButtonText(a.pick).onClick((e) => {
        const ready = Date.now() >= this.bulkReadyAt && (e.detail === 0 || pressedAt >= this.bulkReadyAt);
        if (!ready || this.bulkBusy) return;
        const list = [...this.left.keys()];
        this.bulkBusy = true;
        this.updateBulk();
        void this.actions.pickAll(list.length).then((at) => {
          this.bulkBusy = false;
          if (at) void this.runAll((r) => this.actions.moveTo(r, at.date, at.time), list);
          else this.updateBulk();
        });
      }),
    );
  }

  /** One at a time, so each line is rewritten in turn. One that fails stays, with its message. */
  private async runAll(action: (r: Reminder) => Promise<boolean>, list = [...this.left.keys()]): Promise<void> {
    this.bulkBusy = true;
    this.bulkButtons.forEach((b) => b.setDisabled(true));
    try {
      for (const r of list) await this.runs.get(r)?.(() => action(r));
    } finally {
      this.bulkBusy = false;
      this.updateBulk();
    }
  }

  private updateBulk(): void {
    if (!this.bulkEl) return;
    this.bulkEl.toggle(this.left.size >= 2);
    const disabled = this.bulkBusy || Date.now() < this.bulkReadyAt;
    this.bulkButtons.forEach((b) => b.setDisabled(disabled));
  }

  /** The time alone for today's reminders; the date too, marked as passed, for earlier ones. */
  private timeLabel(r: Reminder): string {
    return r.date === this.today ? r.time : this.s.alert.late(r.date, r.time);
  }

  /**
   * Obsidian closes a modal when its backdrop is clicked, so a stray click would dismiss the alert
   * unseen. A click outside shakes it instead; it closes with Close, × or Esc.
   */
  private keepOpenOnOutsideClick(): void {
    const backdrop = this.containerEl.querySelector(".modal-bg");
    if (!backdrop) return;
    const stop = (event: Event) => {
      if (event.target !== backdrop) return;
      event.stopPropagation();
      if (event.type !== "click") return;
      this.modalEl.removeClass("secretary-nudge");
      // Reading offsetWidth restarts the animation when the backdrop is clicked again.
      void this.modalEl.offsetWidth;
      this.modalEl.addClass("secretary-nudge");
    };
    // Capture on the container runs before the backdrop's own listener.
    for (const type of ["pointerdown", "mousedown", "click"]) this.containerEl.addEventListener(type, stop, true);
  }
}
