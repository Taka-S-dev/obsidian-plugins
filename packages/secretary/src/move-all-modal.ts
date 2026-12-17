import { App, Modal, Setting } from "obsidian";
import type { Strings } from "./i18n.ts";
import { checkReminder, daysFrom, later } from "./reminders.ts";
import { attachTimePicker } from "./time-picker.ts";

/**
 * A date and a time for every reminder left in the alert. Only those two: the text, details and
 * links stay each reminder's own. Resolves with the time picked, or null when it is cancelled.
 */
export class MoveAllModal extends Modal {
  private result: { date: string; time: string } | null = null;
  private closePicker: () => void = () => {};

  constructor(
    app: App,
    private s: Strings,
    private count: number,
    private done: (at: { date: string; time: string } | null) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const a = this.s.alert;
    const c = this.s.capture;
    this.titleEl.setText(a.moveAllTitle(this.count));
    const start = later(new Date(), 60);
    let dateEl!: HTMLInputElement;
    let timeEl!: HTMLInputElement;
    new Setting(this.contentEl).setName(c.reminderAt).then((row) => {
      row.controlEl.addClass("secretary-reminder-at");
      dateEl = row.controlEl.createEl("input", { type: "date", value: start.date });
      timeEl = row.controlEl.createEl("input", { type: "time", value: start.time });
      this.closePicker = attachTimePicker(this.app, timeEl, c.pickTime, this.scope);
    });
    const preview = this.contentEl.createDiv({ cls: "secretary-line-preview" });
    const button = this.contentEl.createDiv({ cls: "modal-button-container" }).createEl("button", { cls: "mod-cta", text: c.save });
    // The text is not asked for here; any will do for the check of the date and time.
    const check = () => checkReminder("-", dateEl.value, timeEl.value, new Date());
    const update = () => {
      const r = check();
      preview.setText(r.ok ? a.moveAllPreview(c.reminderWhen(daysFrom(r.date, new Date()), r.date, r.time), this.count) : c.reminderProblem[r.reason]);
      preview.toggleClass("is-invalid", !r.ok);
      button.disabled = !r.ok;
    };
    const submit = () => {
      const r = check();
      if (!r.ok) return;
      this.result = { date: r.date, time: r.time };
      this.close();
    };
    for (const el of [dateEl, timeEl]) {
      el.addEventListener("input", update);
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        submit();
      });
    }
    button.addEventListener("click", submit);
    update();
    window.setTimeout(() => timeEl.focus(), 0);
  }

  onClose(): void {
    this.closePicker();
    this.contentEl.empty();
    this.done(this.result);
  }
}
