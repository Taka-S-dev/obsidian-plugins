import { App, Modal, Scope, Setting, setIcon, setTooltip, type TFile } from "obsidian";
import type { Attachment } from "./attachments.ts";
import { draggedVaultFiles } from "./obsidian-internals.ts";
import { linkOnPaste } from "./paste-link.ts";
import { linkFromInput, nameOf, renamed } from "./link-lines.ts";
import { dateOn, firstDate, NO_REPEAT, REPEATS, rule, ruleLabel, type Repeat, type RepeatRule } from "./repeat.ts";
import { attachTimePicker } from "./time-picker.ts";
import { checkReminder, daysFrom, parseReminderInput } from "./reminders.ts";
import type { Strings } from "./i18n.ts";
import type { SubTask } from "./tasks.ts";
import { ymd } from "./time.ts";
import { shortDate } from "./inbox.ts";

/**
 * What to be reminded of, with the date and time picked from the system's calendar and clock.
 * Text that starts with a time ("15:00 Send the slides") fills them in, so the keyboard alone
 * still works. Enter or the button adds it; the preview under the
 * fields says when it will go off.
 */
export interface ReminderModalStart {
  title: string;
  /** The button's label: "Save" when an existing reminder is changed. Defaults to "Add". */
  submit?: string;
  text: string;
  date: string;
  time: string;
  /** The due date, YYYY-MM-DD; empty or left out for none. */
  due?: string;
  /** The details written under the reminder, one line each; empty or left out for none. */
  notes?: string;
  /** The links kept with the reminder, as written; empty or left out for none. */
  links?: string[];
  /** How often it comes back; left out for once. */
  rule?: RepeatRule;
  /** Whether the dialog offers a repeat; false where it moves one time only. Defaults to true. */
  repeatChoice?: boolean;
  /** For an existing reminder: writes its links as they change. */
  linkEditor?: LinkEditor;
  /** Writes a link so that a click opens it. */
  renderLink?: (el: HTMLElement, link: string) => void;
  /**
   * Whether no time with a due date adds a task that is not announced, for a new entry. An existing
   * reminder keeps its time.
   */
  taskAllowed?: boolean;
  /** For an existing reminder: its subtasks, listed under the fields and changed in place. */
  subtasks?: SubtaskEditor;
  /** For an existing reminder: its attached files, listed under the subtasks and changed in place. */
  attachments?: AttachmentEditor;
}

/** The files attached to the reminder being edited; like subtasks, each change is written at once. */
export interface AttachmentEditor {
  /** Writes an attachment as a link that opens the file; `all` are the reminder's attachments. */
  render(el: HTMLElement, att: Attachment, all: Attachment[]): void;
  load(): Promise<Attachment[]>;
  /** A picture's address for a thumbnail; null for other files. */
  thumbnail(att: Attachment): string | null;
  /** Shows the file: a picture in the image viewer, along with the other pictures in `all`. */
  open(att: Attachment, all: Attachment[]): void;
  /** Files from the computer (dropped, picked or pasted). */
  add(files: File[]): Promise<boolean>;
  /** Files dragged from the vault's own file list. */
  addVault(files: TFile[]): Promise<boolean>;
  remove(att: Attachment): Promise<boolean>;
}

/**
 * The subtasks of the reminder being edited. Each change is written to the note at once, as a list
 * of steps is in a to-do app; the list is then read again from the note.
 */
export interface SubtaskEditor {
  /** Writes a subtask's text with its links. */
  render(el: HTMLElement, text: string): void;
  load(): Promise<SubTask[]>;
  setDone(sub: SubTask, done: boolean): Promise<boolean>;
  remove(sub: SubTask): Promise<boolean>;
  add(text: string): Promise<boolean>;
}

/** What the dialog saves besides the line itself: the details and the links, written under it. */
export interface Extras {
  notes: string;
  /** The repeat chosen; undefined where the dialog does not offer one (moving one time only). */
  rule?: RepeatRule;
  /** Undefined when the links were written as they changed (see LinkEditor). */
  links?: string[];
}

/** An existing reminder's links; like attachments, each change is written at once. */
export interface LinkEditor {
  load(): Promise<string[]>;
  save(links: string[]): Promise<boolean>;
}

export class ReminderModal extends Modal {
  private submitted = false;
  private closePicker: () => void = () => {};
  private stopPaste: () => void = () => {};
  /** Ends the naming of a link, if one is being named. */
  private stopRename: () => void = () => {};

  /** `start` fills the fields, to move an existing reminder; `onCancel` runs if nothing was added. */
  constructor(
    app: App,
    private s: Strings["capture"],
    /** time (and date) are "" for a task with a due date and no reminder (see taskAllowed). */
    private onSubmit: (date: string, time: string, text: string, due: string, extras: Extras) => Promise<boolean>,
    private start?: ReminderModalStart,
    private onCancel?: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const c = this.s;
    this.titleEl.setText(this.start?.title ?? c.reminderTitle);

    let textEl!: HTMLInputElement;
    let dateEl!: HTMLInputElement;
    let timeEl!: HTMLInputElement;
    new Setting(this.contentEl).setName(c.reminderText).addText((t) => {
      textEl = t.inputEl;
      t.setPlaceholder(c.reminderPlaceholder).setValue(this.start?.text ?? "");
      textEl.addClass("secretary-reminder-text");
      linkOnPaste(textEl);
    });
    // Details too long for the line, under the date and time (placed there below), so typing the
    // text and a time and pressing Enter stays as quick. Enter starts a new line; Ctrl+Enter saves.
    const notesBox = this.contentEl.createDiv({ cls: "secretary-modal-notes" });
    notesBox.createDiv({ cls: "secretary-modal-subtasks-head" }).createSpan({ text: c.notesHeading });
    const notesEl = notesBox.createEl("textarea", { cls: "secretary-modal-notes-input", attr: { rows: "2", placeholder: c.notesPlaceholder } });
    notesEl.value = this.start?.notes ?? "";
    const grow = () => {
      notesEl.style.height = "auto";
      notesEl.style.height = `${Math.min(notesEl.scrollHeight + 2, 240)}px`;
    };
    notesEl.addEventListener("input", grow);
    window.setTimeout(grow, 0);
    // What, by when, and when to be told: the due date before the reminder's date and time, which
    // share one row so the two dates are told apart by their names.
    let dueEl!: HTMLInputElement;
    const taskAllowed = this.start?.taskAllowed ?? false;
    const dueRow = new Setting(this.contentEl).setName(c.reminderDue);
    // Only where it changes something: a new entry with no time becomes a task.
    if (taskAllowed) dueRow.setDesc(c.reminderDueTaskDesc);
    dueRow.then((row) => {
        dueEl = row.controlEl.createEl("input", { type: "date", value: this.start?.due ?? "" });
        const clear = row.controlEl.createDiv({ cls: "clickable-icon" });
        setIcon(clear, "x");
        setTooltip(clear, c.clearDue);
        clear.addEventListener("click", () => {
          dueEl.value = "";
          update();
        });
      });
    new Setting(this.contentEl).setName(c.reminderAt).then((row) => {
      row.controlEl.addClass("secretary-reminder-at");
      dateEl = row.controlEl.createEl("input", { type: "date", value: this.start?.date ?? ymd(new Date()) });
      timeEl = row.controlEl.createEl("input", { type: "time", value: this.start?.time ?? "" });
      this.closePicker = attachTimePicker(this.app, timeEl, c.pickTime, this.scope);
    });
    // How often it comes back. Each choice names the days it keeps, and under it what it falls on
    // can be picked: the days of the week (one or more) for every week, the day of the month for
    // every month, the month and day for every year. They start as the date's own.
    const offerRepeat = this.start?.repeatChoice !== false;
    const startRule = this.start?.rule ?? NO_REPEAT;
    const repeatEl = createEl("select", { cls: "dropdown" });
    repeatEl.value = startRule.repeat;
    const onEl = createDiv({ cls: "secretary-repeat-days" });
    if (offerRepeat) {
      const row = new Setting(this.contentEl).setName(c.repeat).setDesc(c.repeatDesc);
      row.controlEl.appendChild(repeatEl);
      row.settingEl.after(onEl);
    }
    const parts = () => {
      const [y, m, d] = (dateEl.value || ymd(new Date())).split("-").map(Number);
      return { y, m, d, weekday: new Date(y, m - 1, d).getDay() };
    };
    let weekdays = [...startRule.weekdays];
    let monthDay = startRule.day ?? parts().d;
    let yearMonth = parts().m;
    const currentRule = (): RepeatRule => {
      const repeat = repeatEl.value as Repeat;
      const p = parts();
      // What the date shows is not written again: only a day of the week or month it cannot show.
      const days = repeat === "week" && !(weekdays.length === 1 && weekdays[0] === p.weekday) ? [...weekdays].sort((a, b) => a - b) : [];
      const day = (repeat === "month" || repeat === "year") && monthDay !== p.d ? monthDay : null;
      return rule(repeat, days, day);
    };
    // A first date the rule does not fall on moves on to the first one it does, counted from the
    // date picked, so picking an earlier day can bring it back again.
    let picked = "";
    const snapDate = () => {
      picked ||= dateEl.value || ymd(new Date());
      const repeat = repeatEl.value as Repeat;
      const first =
        repeat === "month" ? dateOn(picked, monthDay)
        : repeat === "year" ? dateOn(picked, monthDay, yearMonth)
        : firstDate(picked, currentRule());
      if (first !== dateEl.value) dateEl.value = first;
    };
    const changed = () => {
      snapDate();
      drawRepeat();
      update();
    };
    const daySelect = (last: number, withLast: boolean) => {
      const sel = onEl.createEl("select", { cls: "dropdown" });
      for (let d = 1; d <= last; d++) sel.createEl("option", { value: String(d), text: withLast && d === 31 ? c.lastDay : c.dayOption(d) });
      sel.value = String(Math.min(monthDay, last));
      sel.addEventListener("change", () => {
        monthDay = +sel.value;
        changed();
      });
    };
    const drawRepeat = () => {
      const chosen = (repeatEl.value || startRule.repeat) as Repeat;
      const date = dateEl.value || ymd(new Date());
      repeatEl.empty();
      for (const r of ["", ...REPEATS] as Repeat[]) {
        const shown = r === "week" ? rule("week", weekdays.length > 0 ? weekdays : [parts().weekday]) : r === "month" || r === "year" ? rule(r, [], monthDay) : rule(r);
        repeatEl.createEl("option", { value: r, text: ruleLabel(c, shown, date) });
      }
      repeatEl.value = chosen;
      onEl.empty();
      onEl.toggle(chosen === "week" || chosen === "month" || chosen === "year");
      onEl.setAttr("aria-label", chosen === "week" ? c.repeatDaysNote : c.repeatOnNote);
      if (chosen === "week") {
        // Monday first, Sunday last.
        for (const d of [1, 2, 3, 4, 5, 6, 0]) {
          const on = weekdays.includes(d);
          const b = onEl.createEl("button", { cls: on ? "secretary-repeat-day is-active" : "secretary-repeat-day", text: c.weekdayShort[d] });
          b.setAttr("aria-pressed", String(on));
          b.addEventListener("click", (e) => {
            e.preventDefault();
            // At least one day stays picked.
            if (on && weekdays.length === 1) return;
            weekdays = on ? weekdays.filter((x) => x !== d) : [...weekdays, d];
            changed();
          });
        }
      } else if (chosen === "month") {
        // 31 is the last day of every month (see dateOn).
        daySelect(31, true);
      } else if (chosen === "year") {
        const sel = onEl.createEl("select", { cls: "dropdown" });
        c.monthNames.forEach((name, i) => sel.createEl("option", { value: String(i + 1), text: name }));
        sel.value = String(yearMonth);
        sel.addEventListener("change", () => {
          yearMonth = +sel.value;
          // A leap year's length, so 29 February can be picked.
          monthDay = Math.min(monthDay, new Date(2028, yearMonth, 0).getDate());
          changed();
        });
        daySelect(new Date(2028, yearMonth, 0).getDate(), false);
      }
    };
    // Another kind starts again from the date picked, not from what the last one moved it to.
    repeatEl.addEventListener("change", () => {
      if (picked) dateEl.value = picked;
      const p = parts();
      monthDay = p.d;
      yearMonth = p.m;
      weekdays = repeatEl.value === "week" ? [p.weekday] : [];
      changed();
    });
    if (startRule.repeat === "week" && weekdays.length === 0) weekdays = [parts().weekday];
    drawRepeat();
    const preview = this.contentEl.createDiv({ cls: "secretary-line-preview" });
    preview.after(notesBox);
    if (this.start?.subtasks) this.subtaskSection(this.start.subtasks);
    // Next to the attachments: both are things to open.
    const links = this.linkSection();
    if (this.start?.attachments) this.attachmentSection(this.start.attachments);
    const button = this.contentEl.createDiv({ cls: "modal-button-container" }).createEl("button", { cls: "mod-cta", text: this.start?.submit ?? c.submit });

    const check = () => checkReminder(textEl.value, dateEl.value, timeEl.value, new Date(), dueEl.value, taskAllowed);
    function update(): void {
      const r = check();
      if (r.ok && r.time === "") preview.setText(c.taskPreview(shortDate(r.due, ymd(new Date())), r.text));
      else if (r.ok) preview.setText(c.reminderPreview(c.reminderWhen(daysFrom(r.date, new Date()), r.date, r.time), r.text) + (r.due ? c.dueSuffix(shortDate(r.due, ymd(new Date()))) : ""));
      else preview.setText(textEl.value.trim() || timeEl.value || dueEl.value ? c.reminderProblem[r.reason] : "");
      preview.toggleClass("is-invalid", !r.ok);
      button.disabled = !r.ok;
    }
    const submit = () => {
      const r = check();
      if (!r.ok) return;
      // A path left in the links field without Enter is kept too. An existing reminder's links
      // are written as they change, so Save leaves them alone.
      links.takePending();
      const extras: Extras = {
        notes: notesEl.value,
        links: this.start?.linkEditor ? undefined : links.list(),
        rule: offerRepeat ? currentRule() : undefined,
      };
      // The first time falls on a day the rule keeps, even if the date was changed after the days.
      const date = extras.rule && r.time ? firstDate(r.date, extras.rule) : r.date;
      void this.onSubmit(date, r.time, r.text, r.due, extras).then((ok) => {
        if (!ok) return;
        this.submitted = true;
        this.close();
      });
    };

    // A time typed at the start of the text moves into the pickers. Not while an IME is composing:
    // rewriting the field then would break the word being converted.
    const fillFromText = () => {
      const parsed = parseReminderInput(textEl.value, new Date());
      if (parsed && parsed.text !== textEl.value.trim()) {
        dateEl.value = parsed.date;
        timeEl.value = parsed.time;
        textEl.value = parsed.text;
      }
    };
    textEl.addEventListener("input", (e) => {
      if (!(e as InputEvent).isComposing) fillFromText();
      update();
    });
    textEl.addEventListener("compositionend", () => {
      fillFromText();
      update();
    });
    dateEl.addEventListener("input", () => {
      // A date picked by hand is what the days of the month and year follow from now on.
      picked = dateEl.value;
      const p = parts();
      monthDay = p.d;
      yearMonth = p.m;
      drawRepeat();
      update();
    });
    timeEl.addEventListener("input", update);
    dueEl.addEventListener("input", update);
    for (const el of [textEl, dateEl, timeEl, dueEl]) {
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        submit();
      });
    }
    notesEl.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      submit();
    });
    button.addEventListener("click", submit);
    update();
    window.setTimeout(() => textEl.focus(), 0);
  }

  /**
   * The links kept with the reminder, each with buttons that name it and take it off, and a field
   * where a pasted path or address is added at once (a typed one on Enter). For an existing
   * reminder each change is written at once, as attachments are; for a new one, with the dialog.
   */
  private linkSection(): { list(): string[]; takePending(): void } {
    const c = this.s;
    const editor = this.start?.linkEditor;
    let list = [...(this.start?.links ?? [])];
    const section = this.contentEl.createDiv({ cls: "secretary-modal-subtasks secretary-modal-links" });
    const head = section.createDiv({ cls: "secretary-modal-subtasks-head" });
    head.createSpan({ text: c.linksHeading });
    head.createSpan({ cls: "secretary-modal-subtasks-note", text: editor ? c.linksNoteNow : c.linksNote });
    const rows = section.createDiv();
    const input = section.createEl("input", { type: "text", cls: "secretary-modal-subtask-add", placeholder: c.linkAdd });
    let busy = false;
    // One change at a time; for an existing reminder the list is read again from the note after it.
    const change = async (next: string[]) => {
      if (busy) return;
      busy = true;
      try {
        if (editor) {
          await editor.save(next);
          list = await editor.load();
        } else {
          list = next;
        }
      } finally {
        busy = false;
        draw();
      }
    };
    const draw = () => {
      rows.empty();
      list.forEach((link, i) => {
        const row = rows.createDiv({ cls: "secretary-modal-subtask secretary-modal-link" });
        setIcon(row.createSpan({ cls: "secretary-modal-link-icon" }), "link");
        const text = row.createSpan({ cls: "secretary-modal-subtask-text" });
        if (this.start?.renderLink) this.start.renderLink(text, link);
        else text.setText(link);
        const name = row.createDiv({ cls: "clickable-icon secretary-modal-subtask-delete secretary-modal-link-rename" });
        setIcon(name, "pencil");
        setTooltip(name, c.linkRename);
        name.addEventListener("click", () => rename(i, text));
        const del = row.createDiv({ cls: "clickable-icon secretary-modal-subtask-delete" });
        setIcon(del, "x");
        setTooltip(del, c.linkRemove);
        del.addEventListener("click", () => void change(list.filter((_, j) => j !== i)));
      });
    };
    // The link's name, edited in place of it: Enter or leaving the field keeps it, Esc does not.
    // Esc goes through a scope of its own, as the dialog's would close the whole dialog.
    const rename = (i: number, text: HTMLElement) => {
      this.stopRename();
      text.empty();
      const field = text.createEl("input", { type: "text", cls: "secretary-modal-link-name", placeholder: c.linkNamePlaceholder });
      field.value = nameOf(list[i]);
      let done = false;
      const keys = new Scope(this.scope);
      const finish = (keep: boolean) => {
        if (done) return;
        done = true;
        this.app.keymap.popScope(keys);
        this.stopRename = () => {};
        const next = renamed(list[i], field.value);
        if (keep && next !== list[i]) void change(list.map((l, j) => (j === i ? next : l)));
        else draw();
      };
      keys.register([], "Escape", () => {
        finish(false);
        return false;
      });
      this.app.keymap.pushScope(keys);
      this.stopRename = () => finish(true);
      field.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        finish(true);
      });
      field.addEventListener("blur", () => finish(true));
      field.focus();
      field.select();
    };
    const add = (value: string): boolean => {
      const link = linkFromInput(value);
      input.toggleClass("is-invalid", link === null && value.trim() !== "");
      if (link === null) return false;
      input.value = "";
      if (!list.includes(link)) void change([...list, link]);
      return true;
    };
    input.addEventListener("paste", (e) => {
      if (add(e.clipboardData?.getData("text/plain") ?? "")) e.preventDefault();
      else input.removeClass("is-invalid");
    });
    input.addEventListener("input", () => input.removeClass("is-invalid"));
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      add(input.value);
    });
    draw();
    return { list: () => list, takePending: () => void (input.value.trim() && add(input.value)) };
  }

  /** The subtasks, each with a checkbox and a delete button, and a field that adds one on Enter. */
  private subtaskSection(editor: SubtaskEditor): void {
    const c = this.s;
    const section = this.contentEl.createDiv({ cls: "secretary-modal-subtasks" });
    const head = section.createDiv({ cls: "secretary-modal-subtasks-head" });
    head.createSpan({ text: c.subtasksHeading });
    head.createSpan({ cls: "secretary-modal-subtasks-note", text: c.subtasksNote });
    const list = section.createDiv();
    const input = section.createEl("input", { type: "text", cls: "secretary-modal-subtask-add", placeholder: c.subtaskAdd });
    linkOnPaste(input);
    let busy = false;
    // One change at a time: each one moves the lines below it, so the next waits for the list read again.
    const run = async (act: () => Promise<boolean>) => {
      if (busy) return;
      busy = true;
      try {
        await act();
      } finally {
        await draw();
        busy = false;
      }
    };
    const draw = async () => {
      const subtasks = await editor.load();
      list.empty();
      for (const sub of subtasks) {
        const row = list.createDiv({ cls: ["secretary-modal-subtask", ...(sub.done ? ["secretary-done"] : [])] });
        row.style.setProperty("--secretary-depth", String(sub.depth - 1));
        const box = row.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox" });
        box.checked = sub.done;
        box.addEventListener("change", () => void run(() => editor.setDone(sub, box.checked)));
        editor.render(row.createSpan({ cls: "secretary-modal-subtask-text" }), sub.body);
        const del = row.createDiv({ cls: "clickable-icon secretary-modal-subtask-delete" });
        setIcon(del, "x");
        setTooltip(del, c.subtaskDelete);
        del.addEventListener("click", () => void run(() => editor.remove(sub)));
      }
    };
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const text = input.value.trim();
      if (text === "") return;
      void run(async () => {
        const ok = await editor.add(text);
        if (ok) input.value = "";
        return ok;
      });
    });
    void draw();
  }

  /**
   * The attached files, a picture with a thumbnail, each with a button that takes it off. Files are
   * added with the button, or dropped or pasted anywhere on the dialog.
   */
  private attachmentSection(editor: AttachmentEditor): void {
    const c = this.s;
    const section = this.contentEl.createDiv({ cls: "secretary-modal-subtasks secretary-modal-attachments" });
    const head = section.createDiv({ cls: "secretary-modal-subtasks-head" });
    head.createSpan({ text: c.attachmentsHeading });
    head.createSpan({ cls: "secretary-modal-subtasks-note", text: c.attachmentsNote });
    const list = section.createDiv();
    const picker = section.createEl("input", { type: "file", attr: { multiple: "", hidden: "" } });
    const add = section.createEl("button", { cls: "secretary-modal-attach" });
    setIcon(add.createSpan(), "paperclip");
    add.createSpan({ text: c.attach });
    let busy = false;
    const run = async (act: () => Promise<boolean>) => {
      if (busy) return;
      busy = true;
      try {
        await act();
      } finally {
        await draw();
        busy = false;
      }
    };
    const draw = async () => {
      const attachments = await editor.load();
      list.empty();
      for (const att of attachments) {
        const row = list.createDiv({ cls: "secretary-modal-subtask secretary-modal-attachment" });
        const src = editor.thumbnail(att);
        if (src) {
          const img = row.createEl("img", { cls: "secretary-modal-thumb", attr: { src, alt: "" } });
          img.addEventListener("click", () => editor.open(att, attachments));
        } else {
          setIcon(row.createSpan({ cls: "secretary-modal-file-icon" }), "file");
        }
        editor.render(row.createSpan({ cls: "secretary-modal-subtask-text" }), att, attachments);
        const del = row.createDiv({ cls: "clickable-icon secretary-modal-subtask-delete" });
        setIcon(del, "x");
        setTooltip(del, c.detach);
        del.addEventListener("click", () => void run(() => editor.remove(att)));
      }
    };
    add.addEventListener("click", () => picker.click());
    picker.addEventListener("change", () => {
      const files = Array.from(picker.files ?? []);
      picker.value = "";
      if (files.length > 0) void run(() => editor.add(files));
    });
    // Dropped anywhere on the dialog, from the computer or from the vault's file list.
    this.modalEl.addEventListener("dragover", (e) => {
      e.preventDefault();
      this.modalEl.addClass("secretary-drop-target");
    });
    this.modalEl.addEventListener("dragleave", (e) => {
      if (e.target === this.modalEl) this.modalEl.removeClass("secretary-drop-target");
    });
    this.modalEl.addEventListener("drop", (e) => {
      e.preventDefault();
      this.modalEl.removeClass("secretary-drop-target");
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) void run(() => editor.add(files));
      else {
        const vault = draggedVaultFiles(this.app);
        if (vault.length > 0) void run(() => editor.addVault(vault));
      }
    });
    // A pasted picture or file; pasted text is left to the field it goes into. Listened for on the
    // whole document: after a click on the dialog's background no field has the focus, and the
    // paste then goes to the page body, not to the dialog. Only while this dialog is the top one.
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length === 0) return;
      const target = e.target instanceof Node ? e.target : null;
      const inDialog = target !== null && this.modalEl.contains(target);
      const onPage = target === null || target === document.body || target === document.documentElement;
      if (!inDialog && !(onPage && this.isTopModal())) return;
      e.preventDefault();
      e.stopPropagation();
      void run(() => editor.add(files));
    };
    document.addEventListener("paste", onPaste, true);
    this.stopPaste = () => document.removeEventListener("paste", onPaste, true);
    void draw();
  }

  /** Whether no other dialog is open over this one. */
  private isTopModal(): boolean {
    const all = document.querySelectorAll(".modal-container");
    return all.length > 0 && all[all.length - 1] === this.containerEl;
  }

  onClose(): void {
    this.stopRename();
    this.stopPaste();
    this.closePicker();
    this.contentEl.empty();
    if (!this.submitted) this.onCancel?.();
  }
}
