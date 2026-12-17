import { watch, type FSWatcher } from "node:fs";
import { FileSystemAdapter, FileView, getLanguage, MarkdownView, moment, normalizePath, Notice, Plugin, setTooltip, TAbstractFile, TFile, type WorkspaceLeaf } from "obsidian";
import {
  addBulletin,
  dismiss,
  loadBulletins,
  loadRejected,
  loadStrings,
  markRead,
  PROCESSED_LIMIT,
  REJECTED_LIMIT,
  remember,
  type Bulletin,
  type Rejected,
} from "./bulletins.ts";
import { currentSlot, evaluate, forgetGone, loadAnnounced, pickNew, reminderKey, type Announced, type Report, type Snapshot } from "./checks.ts";
import { checkedLine, doneLabel, DONE_LIMIT, dueStillDone, insertLine, lineLabel, loadDone, replaceLine, restoreLine, stillChecked, uncheck, type DoneEntry, type DoneKind } from "./done-today.ts";
import { stringsFor, type Strings } from "./i18n.ts";
import { appendEntry, checkItem, editItem, folderOf, findItem, formatEntry, inboxItems, otherLines, removeItem, shortDate, withoutStamp, type InboxItem } from "./inbox.ts";
import { InboxModal } from "./inbox-modal.ts";
import { LineModal } from "./line-modal.ts";
import { PendingAttachments } from "./pending-attachments.ts";
import { plainText } from "./links.ts";
import { LinkOpener } from "./open-link.ts";
import type { AttachmentEditor, LinkEditor } from "./entry-modal.ts";
import { ReminderModal, type Extras, type SubtaskEditor } from "./reminder-modal.ts";
import { MoveAllModal } from "./move-all-modal.ts";
import { ReminderAlert } from "./reminder-alert.ts";
import { beep, bringToFront, flash } from "./attention.ts";
import { PANEL_VIEW, SecretaryPanel } from "./panel.ts";
import type { QueueMessage } from "./queue.ts";
import { completeRepeating, dueReminders, formatReminder, rescheduleOnce, formatTask, isReminderLine, reminderDueTasks, later, markDone, parseReminders, removeReminder, reschedule, tomorrowAt, type Reminder } from "./reminders.ts";
import { DEFAULT_SETTINGS, mergeSettings, SecretarySettingTab, type SecretarySettings } from "./settings.ts";
import { defaultQueueDir, ensureQueueDir, listMessages, messageKey, readMessage, rejectMessage, removeMessage } from "./spool.ts";
import { addSubtask, addUnder, checkTask, removeBlock, uncheckTask, parseDueTasks, reminderTextFor, setDue, type DueTask, type SubTask, type SubtaskHost } from "./tasks.ts";
import { confirm } from "./confirm-modal.ts";
import { DateModal } from "./date-modal.ts";
import { AGENDA_VIEW, AgendaView } from "./agenda-view.ts";
import { diskPathOf, inMainWindow, tasksToggle, templaterCreate, workingInPopout } from "./obsidian-internals.ts";
import { dueOccurrence, loadMade, nextOccurrence, notePath, scheduleKey, stamp, type ScheduledNote } from "./scheduled-notes.ts";
import { ImageViewer, type ViewerImage } from "./image-viewer.ts";
import { setNotes } from "./notes.ts";
import { repeatLabel } from "./rows.ts";
import { setLinks, withExtras } from "./link-lines.ts";
import { attachmentLine, attachmentName, canvasFiles, filesToTrash, freePath, isImage, loadSince, type Attachment } from "./attachments.ts";
import { asNotePath } from "./paths.ts";
import { hm, ymd } from "./time.ts";

const TICK_MS = 60_000;
const NOTICE_MS = 15_000;
const SUMMARY_MS = 10_000;
/** Queue files handled per pass; the rest wait for the next one. */
const QUEUE_BATCH = 50;
/** fs.watch fires several times per file; wait this long after the last event. */
const WATCH_DEBOUNCE_MS = 300;
/**
 * Obsidian saves a note every couple of seconds while it is typed in. A reminder line being typed
 * with a time already past would go off half-written, so none goes off until the reminders note
 * has been left alone this long.
 */
const EDIT_QUIET_MS = 8_000;
/** Servers remembered as allowed for share links; the oldest is forgotten past this. */
const KNOWN_HOSTS_LIMIT = 200;
/** How many copied attachments are remembered as the plugin's own, to trash once unlinked. */
const OWNED_LIMIT = 5_000;
/**
 * How long a copied attachment stays unlinked before it goes to the trash: a day, so a line put back
 * later (Ctrl+Z in the note, File recovery, a note still syncing from another device) finds its
 * file. The time is kept in data.json, so closing Obsidian does not start it over.
 */
const ATTACHMENT_GRACE_MS = 24 * 60 * 60_000;
/** How long the notice with Undo stays after something is checked off. */
const UNDO_MS = 10_000;

export default class Secretary extends Plugin {
  settings: SecretarySettings = { ...DEFAULT_SETTINGS };
  s: Strings = stringsFor("en");
  /** Opens the links in reminders, inbox items and notices; the panel and the alert draw them with it. */
  links!: LinkOpener;
  /** What the last check read. The panel draws from it. */
  snapshot: Snapshot | null = null;
  /** What the panels last drew, so an unchanged check does not draw them again. */
  private shownKey = "";
  /** Due tasks whose subtasks are shown under them, by note and line text, in the panel and the agenda. */
  private openSubtasks = new Set<string>();
  /** Files the plugin copied into the vault for attachments (see attachments.ts). */
  private ownedFiles: string[] = [];
  /** When each of them was first seen with no link to it. */
  private unlinkedSince = new Map<string, number>();
  /** When each scheduled note was last made (see scheduled-notes.ts). */
  private scheduledMade: Record<string, string> = {};
  /** Whether the metadata cache has finished resolving links since the plugin loaded. */
  private linksResolved = false;
  private announced: Announced = { date: "", keys: [] };
  /** Reminders and inbox items checked off today from the panel or the alert, for Undo. */
  doneToday: DoneEntry[] = [];
  private bulletins: Bulletin[] = [];
  /** Servers whose share links have been allowed to open; others are confirmed first. */
  private knownHosts: string[] = [];
  /**
   * Queue files already handled (name, size and time), so a file that could not be deleted is not
   * handled twice.
   */
  private processed: string[] = [];
  private rejected: Rejected[] = [];
  private report: Report | null = null;
  /** Due tasks per note, kept until the note's modification time changes. */
  private dueCache = new Map<string, { mtime: number; tasks: DueTask[] }>();
  private statusEl: HTMLElement | null = null;
  private watcher: FSWatcher | null = null;
  private watchTimer: number | null = null;
  /** When the reminders note last changed, and the check waiting for it to settle. */
  private remindersEditedAt = 0;
  private settleTimer: number | null = null;
  /** The queue folder being watched and drained; the setting takes effect once it is applied. */
  private queueInUse: string | null = null;
  /** Notes a queued message could not be written to, so the failure is announced once, not every minute. */
  private failedWrites = new Set<string>();
  /** The reminder alert while it is open; reminders that come due meanwhile join it. */
  private alert: ReminderAlert | null = null;
  private running = false;
  private rerun = false;
  private active = true;

  async onload(): Promise<void> {
    this.s = stringsFor(getLanguage());
    this.links = new LinkOpener(this.app, this.s, {
      has: (host) => this.knownHosts.includes(host),
      add: async (host) => {
        this.knownHosts = [...this.knownHosts.filter((h) => h !== host), host].slice(-KNOWN_HOSTS_LIMIT);
        await this.persist();
      },
    });
    const saved = (await this.loadData()) as Record<string, unknown> | null;
    this.settings = mergeSettings(saved);
    this.announced = loadAnnounced(saved?.announced, ymd(new Date()));
    this.doneToday = loadDone(saved?.doneToday, ymd(new Date()));
    this.bulletins = loadBulletins(saved?.bulletins);
    this.knownHosts = loadStrings(saved?.knownHosts, KNOWN_HOSTS_LIMIT);
    this.processed = loadStrings(saved?.processed, PROCESSED_LIMIT);
    this.rejected = loadRejected(saved?.rejected);
    this.ownedFiles = loadStrings(saved?.attachments, OWNED_LIMIT);
    this.unlinkedSince = loadSince(saved?.unlinkedSince, this.ownedFiles);
    this.scheduledMade = loadMade(saved?.scheduledMade);
    this.addSettingTab(new SecretarySettingTab(this.app, this));
    this.registerView(PANEL_VIEW, (leaf) => new SecretaryPanel(leaf, this));
    this.registerView(AGENDA_VIEW, (leaf) => new AgendaView(leaf, this));
    // A panel dragged between a sidebar and the main area takes the width of where it now is.
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        for (const leaf of this.app.workspace.getLeavesOfType(PANEL_VIEW)) if (leaf.view instanceof SecretaryPanel) leaf.view.fitWidth();
      }),
    );

    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("mod-clickable");
    this.statusEl.setAttr("aria-label", this.s.status.tooltip);
    this.registerDomEvent(this.statusEl, "click", () => void this.openPanel());
    this.addRibbonIcon("bell", this.s.commands.ribbon, () => void this.openPanel());

    const c = this.s.commands;
    this.addCommand({ id: "capture", name: c.capture, callback: () => this.openCaptureModal() });
    this.addCommand({ id: "add-reminder", name: c.addReminder, callback: () => this.openReminderModal() });
    this.addCommand({ id: "open-panel", name: c.openPanel, callback: () => void this.openPanel() });
    this.addCommand({ id: "open-agenda", name: c.openAgenda, callback: () => void this.openAgenda() });
    this.addCommand({ id: "open-panel-tab", name: c.openPanelTab, callback: () => void this.openPanelTab() });
    this.addCommand({ id: "open-inbox", name: c.openInbox, callback: () => this.openInbox() });
    this.addCommand({ id: "open-reminders", name: c.openReminders, callback: () => this.openReminders() });
    this.addCommand({ id: "mark-all-read", name: c.markAllRead, callback: () => void this.markRead() });
    this.addCommand({
      id: "check-now",
      name: c.checkNow,
      callback: async () => {
        await this.tick();
        this.showSummary();
      },
    });

    // Both notes are cheap to read, so edits (by hand or by an assistant) show up right away.
    const watched = (path: string) => path === this.inboxPath() || path === this.remindersPath();
    // A due date added or changed in any other watched note shows up a moment after it is saved;
    // only that note is read again (see collectDueTasks), and the wait gathers a burst of saves.
    const holdsDueDates = (path: string) =>
      this.settings.tasksEnabled && path.endsWith(".md") && (!this.settings.tasksFolder || path.startsWith(`${this.settings.tasksFolder}/`));
    const onChange = (file: TAbstractFile) => {
      if (file.path === this.remindersPath()) this.remindersEditedAt = Date.now();
      if (watched(file.path)) void this.tick();
      else if (holdsDueDates(file.path)) this.queueSoon();
    };
    this.registerEvent(this.app.vault.on("modify", onChange));
    this.registerEvent(this.app.vault.on("create", onChange));
    this.registerEvent(this.app.vault.on("delete", onChange));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      if (watched(file.path) || watched(oldPath)) void this.tick();
      else if (holdsDueDates(file.path) || holdsDueDates(oldPath)) this.queueSoon();
    }));

    // Until links are resolved, a linked attachment could look unlinked; nothing is trashed before.
    this.registerEvent(this.app.metadataCache.on("resolved", () => (this.linksResolved = true)));
    // A copied file moved or deleted by hand is left to whoever did it.
    const disown = (path: string) => {
      if (!this.ownedFiles.includes(path)) return;
      this.ownedFiles = this.ownedFiles.filter((p) => p !== path);
      this.unlinkedSince.delete(path);
      void this.persist();
    };
    this.registerEvent(this.app.vault.on("rename", (_, oldPath) => disown(oldPath)));
    this.registerEvent(this.app.vault.on("delete", (file) => disown(file.path)));

    this.app.workspace.onLayoutReady(() => {
      void this.startWatcher().then(() => this.tick());
    });
    // Also the fallback for the queue folder: fs.watch can miss events on Windows.
    this.registerInterval(window.setInterval(() => void this.tick(), TICK_MS));
  }

  onunload(): void {
    this.active = false;
    this.stopWatcher();
    this.alert?.close();
    this.alert = null;
  }

  /** Saves the settings. Called on every key in a text field, so the check that follows waits a moment. */
  async saveSettings(): Promise<void> {
    await this.persist();
    this.queueSoon();
  }

  /**
   * Starts using the queue folder in the settings. Called when its field is left: on every key it
   * would create a folder for each partial path typed.
   */
  async applyQueueDir(): Promise<void> {
    if (this.queueDir() === this.queueInUse) return;
    await this.startWatcher();
    await this.tick();
  }

  private async persist(): Promise<void> {
    await this.saveData({
      ...this.settings,
      announced: this.announced,
      doneToday: this.doneToday,
      bulletins: this.bulletins,
      knownHosts: this.knownHosts,
      processed: this.processed,
      rejected: this.rejected,
      attachments: this.ownedFiles,
      unlinkedSince: Object.fromEntries(this.unlinkedSince),
      scheduledMade: this.scheduledMade,
    });
  }

  // ---- places ----

  private inboxPath(): string {
    return normalizePath(asNotePath(this.settings.inboxPath) || this.s.defaultInboxPath);
  }

  private remindersPath(): string {
    return normalizePath(asNotePath(this.settings.remindersPath) || this.s.defaultRemindersPath);
  }

  queueDir(): string {
    return this.settings.queueDir || defaultQueueDir();
  }

  private async readNote(path: string): Promise<string | null> {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? this.app.vault.cachedRead(file) : null;
  }

  /**
   * Appends one line, creating the note (and its folder) with a header first if needed. A queued
   * message is tried again every minute, so `everyFailure` false announces a failure only once.
   */
  private async appendLine(path: string, header: string, line: string, everyFailure = true): Promise<boolean> {
    try {
      let file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) {
        const folder = folderOf(path);
        if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
        file = await this.app.vault.create(path, "");
      }
      await this.app.vault.process(file as TFile, (content) => appendEntry(content, line, header));
      this.failedWrites.delete(path);
      return true;
    } catch (e) {
      console.error("[secretary] could not write", path, e);
      if (everyFailure || !this.failedWrites.has(path)) new Notice(this.s.capture.failed);
      this.failedWrites.add(path);
      return false;
    }
  }

  // ---- the queue folder ----

  private async startWatcher(): Promise<void> {
    this.stopWatcher();
    const dir = this.queueDir();
    // Taken even if the folder cannot be made now: each pass of the queue tries again.
    this.queueInUse = dir;
    try {
      await ensureQueueDir(dir);
      if (!this.active) return;
      this.watcher = watch(dir, () => this.queueSoon());
      this.watcher.on("error", (e) => console.error("[secretary] queue watcher", e));
    } catch (e) {
      console.error("[secretary] could not watch the queue folder", dir, e);
    }
  }

  private stopWatcher(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.watchTimer !== null) window.clearTimeout(this.watchTimer);
    this.watchTimer = null;
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer);
    this.settleTimer = null;
  }

  private queueSoon(): void {
    if (this.watchTimer !== null) window.clearTimeout(this.watchTimer);
    this.watchTimer = window.setTimeout(() => {
      this.watchTimer = null;
      void this.tick();
    }, WATCH_DEBOUNCE_MS);
  }

  /**
   * Handles queued messages oldest first. A message is delivered, recorded as processed and saved
   * before its file is deleted, so a crash in between delivers it at most once more, and the record
   * stops even that. A file that cannot be read now (still being written, locked) waits for the next pass.
   */
  private async drainQueue(): Promise<void> {
    const dir = this.queueInUse;
    if (!dir) return;
    let names: string[];
    try {
      await ensureQueueDir(dir);
      names = await listMessages(dir, QUEUE_BATCH);
    } catch (e) {
      console.error("[secretary] could not read the queue folder", dir, e);
      return;
    }
    for (const name of names) {
      if (!this.active) return;
      let key: string;
      try {
        key = await messageKey(dir, name);
      } catch (e) {
        console.error("[secretary] could not read", name, e);
        continue;
      }
      if (this.processed.includes(key)) {
        await removeMessage(dir, name).catch((e) => console.error("[secretary] could not delete", name, e));
        continue;
      }
      let parsed;
      try {
        parsed = await readMessage(dir, name);
      } catch (e) {
        console.error("[secretary] could not read", name, e);
        continue;
      }
      if (!parsed.ok) {
        try {
          const moved = await rejectMessage(dir, name);
          this.rejected = remember(this.rejected, { name: moved, reason: parsed.reason, at: this.stamp() }, REJECTED_LIMIT);
          await this.persist();
          inMainWindow(() => new Notice(this.s.queue.rejectedNotice(name, this.s.queue.reasons[parsed.reason]), NOTICE_MS));
        } catch (e) {
          console.error("[secretary] could not move a rejected file", name, e);
        }
        continue;
      }
      if (!(await this.deliver(parsed.message, key))) continue;
      this.processed = remember(this.processed, key, PROCESSED_LIMIT);
      await this.persist();
      await removeMessage(dir, name).catch((e) => console.error("[secretary] could not delete", name, e));
    }
  }

  /** `key` tells messages apart when a sender reuses a file name, so each notice stays its own. */
  private async deliver(m: QueueMessage, key: string): Promise<boolean> {
    switch (m.type) {
      case "notify":
        this.bulletins = addBulletin(this.bulletins, { id: key, at: this.stamp(), text: m.text, read: false, ...(m.source ? { source: m.source } : {}) });
        if (!m.quiet) this.announce(this.s.bulletin.title(m.source), m.text);
        return true;
      case "remind":
        return m.at ? this.appendLine(this.remindersPath(), this.s.remindersHeader, formatReminder(m.at.date, m.at.time, m.text), false) : false;
      case "inbox":
        return this.appendLine(this.inboxPath(), this.s.inboxHeader, formatEntry(new Date(), m.text), false);
    }
  }

  private stamp(): string {
    const now = new Date();
    return `${ymd(now)} ${hm(now)}`;
  }

  // ---- the check that runs every minute ----

  private async tick(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.rerun = false;
        await this.drainQueue();
        await this.check();
      } while (this.rerun && this.active);
      await this.sweepAttachments();
      await this.makeScheduledNotes();
    } finally {
      this.running = false;
    }
  }

  private async check(): Promise<void> {
    const now = new Date();
    const today = ymd(now);
    const inboxText = await this.readNote(this.inboxPath());
    const remindersText = await this.readNote(this.remindersPath());
    const collected = await this.collectDueTasks();
    if (!this.active) return;

    const reminders = remindersText === null ? null : parseReminders(remindersText);
    // Reminders with a due date count as due tasks too; the panel lists each in one place.
    const dueTasks = collected === null ? null : [...collected, ...reminderDueTasks(reminders ?? [], this.remindersPath())];
    const snap: Snapshot = {
      now,
      inbox: inboxText === null ? null : inboxItems(inboxText),
      reminders,
      bulletins: this.bulletins,
      rejected: this.rejected,
      dueTasks,
    };
    this.snapshot = snap;
    // Yesterday's entries go at midnight, and ones unchecked or deleted in the note by hand at once.
    let done = stillChecked(stillChecked(loadDone(this.doneToday, today), "inbox", inboxText), "reminder", remindersText);
    for (const path of new Set(done.flatMap((e) => (e.kind === "due" && e.path ? [e.path] : [])))) {
      done = dueStillDone(done, path, await this.readNote(path));
    }
    const doneChanged = done.length !== this.doneToday.length;
    this.doneToday = done;
    this.report = evaluate(snap, currentSlot(this.settings.summaryTimes, now), this.s);
    this.statusEl?.setText(this.report.status);
    this.renderPanels();

    if (this.announced.date !== today) this.announced = { date: today, keys: [] };
    if (snap.reminders) this.announced = forgetGone(this.announced, snap.reminders);
    // The panel shows an edit at once; the alert waits until the reminders note has settled.
    const editedAgo = Date.now() - this.remindersEditedAt;
    let fired = false;
    if (editedAgo >= EDIT_QUIET_MS) {
      fired = await this.fireReminders(dueReminders(snap.reminders ?? [], now), today);
    } else {
      if (this.settleTimer !== null) window.clearTimeout(this.settleTimer);
      this.settleTimer = window.setTimeout(() => {
        this.settleTimer = null;
        void this.tick();
      }, EDIT_QUIET_MS - editedAgo + 100);
    }
    const { next, fresh } = pickNew(this.announced, today, this.report.alerts);
    this.announced = next;
    for (const a of fresh) this.announce(a.title, a.body);
    if (fired || fresh.length > 0 || doneChanged) await this.persist();
  }

  /**
   * Open tasks with a due date in the watched folder. Only notes whose modification time changed since
   * the last check are read again, so a large vault costs one full read at start-up and little after.
   * A note that cannot be read keeps no entry and is tried again next time.
   */
  private async collectDueTasks(): Promise<DueTask[] | null> {
    if (!this.settings.tasksEnabled) {
      this.dueCache.clear();
      return null;
    }
    const folder = this.settings.tasksFolder;
    const seen = new Set<string>();
    const out: DueTask[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (folder && !file.path.startsWith(`${folder}/`)) continue;
      seen.add(file.path);
      let entry = this.dueCache.get(file.path);
      if (!entry || entry.mtime !== file.stat.mtime) {
        try {
          entry = { mtime: file.stat.mtime, tasks: parseDueTasks(await this.app.vault.cachedRead(file), file.path) };
          this.dueCache.set(file.path, entry);
        } catch (e) {
          console.error("[secretary] could not read for due dates", file.path, e);
          this.dueCache.delete(file.path);
          continue;
        }
      }
      // A reminder with a due date is listed with the reminders, not a second time here.
      out.push(...(file.path === this.remindersPath() ? entry.tasks.filter((t) => !isReminderLine(t.raw)) : entry.tasks));
    }
    for (const path of [...this.dueCache.keys()]) if (!seen.has(path)) this.dueCache.delete(path);
    return out;
  }

  /** Opens the reminders note at the reminder's line. */
  async openReminder(r: Reminder): Promise<void> {
    await this.openLine(this.remindersPath(), r.line);
  }

  /** Opens the inbox note at the item's line (or at the top if it is gone). */
  async openInboxItem(item: InboxItem): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(this.inboxPath());
    if (!(file instanceof TFile)) return;
    const at = findItem(await this.app.vault.cachedRead(file), item);
    await this.app.workspace.getLeaf(false).openFile(file, at ? { eState: { line: at.line } } : undefined);
  }

  /** The files and links under a line of a note, changed in its dialog; each change is written at once. */
  private attachmentEditor(path: string, current: () => Promise<EntryLine & { attachments: Attachment[] }>): AttachmentEditor {
    return {
      render: (el, att, all) => this.renderAttachment(el, att, all, path),
      load: async () => (await current()).attachments,
      thumbnail: (att) => this.thumbnailOf(att, path),
      open: (att, all) => this.openAttachment(att, all, path),
      add: async (files) => this.attachFiles(path, await current(), files),
      addVault: async (files) => this.attachVaultFiles(path, await current(), files),
      remove: (att) => this.detachFile(path, att),
    };
  }

  private linkEditor(path: string, current: () => Promise<EntryLine & { links: string[] }>): LinkEditor {
    return {
      load: async () => (await current()).links,
      save: async (links) => {
        const at = await current();
        const ok = await this.rewriteLine(path, (content) =>
          content.split("\n")[at.line]?.replace(/\r$/, "") === at.raw ? setLinks(content, at.line, links) : null,
        );
        if (!ok) new Notice(this.changedText(path), NOTICE_MS);
        await this.tick();
        return ok;
      },
    };
  }

  /** What to say when an entry's line was no longer as it was read. */
  private changedText(path: string): string {
    return path === this.inboxPath() ? this.s.capture.inboxChanged : this.s.alert.failed;
  }

  /** Changes a reminder's date, time or text from the panel, in the reminder modal. */
  editReminder(r: Reminder): void {
    const c = this.s.capture;
    const host = this.reminderHost(r);
    // Subtasks are written as soon as they are changed; Save covers the text, date and time only.
    // The reminder as the note has it now: each change below moves the lines under it.
    const current = async () => {
      const list = parseReminders((await this.readNote(host.path)) ?? "");
      return list.find((x) => x.line === r.line && x.raw === r.raw) ?? list.find((x) => x.raw === r.raw) ?? null;
    };
    const subtasks: SubtaskEditor = {
      render: (el, text) => this.links.render(el, text),
      load: async () => (await current())?.subtasks ?? [],
      setDone: (sub, done) => (done ? this.completeLine({ path: host.path, line: sub.line, raw: sub.raw }) : this.reopenLine({ path: host.path, line: sub.line, raw: sub.raw })),
      remove: (sub) => this.deleteSubtask(host, sub),
      add: (text) => this.addSubtaskTo(host, text),
    };
    const entry = async () => (await current()) ?? r;
    const attachments = this.attachmentEditor(host.path, entry);
    const linkEditor = this.linkEditor(host.path, entry);
    const start = { title: c.editTitle, submit: c.save, text: r.text, date: r.date, time: r.time, due: r.due, rule: r.rule, notes: r.notes, links: r.links, linkEditor, renderLink: this.renderLink, subtasks, attachments };
    new ReminderModal(
      this.app,
      c,
      async (date, time, text, due, extras) => {
        let ok = false;
        try {
          ok = await this.updateReminder(r, (content) => rescheduleWithExtras(content, r, date, time, text, due, extras));
        } catch (e) {
          console.error("[secretary] could not change a reminder", e);
        }
        if (!ok) {
          new Notice(this.s.alert.failed, NOTICE_MS);
          return false;
        }
        await this.tick();
        return true;
      },
      start,
    ).open();
  }

  /** Checks a reminder off before its time, from the panel; with subtasks still open it asks first. */
  async completeReminder(r: Reminder): Promise<void> {
    if (!(await this.confirmOpenSubtasks(r.subtasks))) return;
    let ok = false;
    try {
      ok = await this.markReminderDone(r);
    } catch (e) {
      console.error("[secretary] could not check off a reminder", e);
    }
    if (!ok) new Notice(this.s.alert.failed, NOTICE_MS);
    await this.tick();
  }

  /** Checks a reminder off and keeps it for Undo. */
  private async markReminderDone(r: Reminder): Promise<boolean> {
    if (r.rule.repeat !== "") {
      // The next one goes above it; Undo takes it away again and opens this one.
      let block: string[] = [];
      const ok = await this.updateReminder(r, (content) => {
        const out = completeRepeating(content, r, new Date());
        block = out?.lines ?? [];
        return out?.content ?? null;
      });
      if (ok) await this.recordDone({ kind: "reminder", line: block.join("\n"), date: ymd(new Date()), before: r.raw });
      return ok;
    }
    const ok = await this.updateReminder(r, (content) => markDone(content, r));
    if (ok) await this.recordDone(checked("reminder", r.raw));
    return ok;
  }

  /** Keeps what was just checked off for today, and offers to undo it at once. */
  private async recordDone(entry: DoneEntry): Promise<void> {
    this.doneToday = [...this.doneToday, entry].slice(-DONE_LIMIT);
    await this.persist();
    this.offerUndo(this.s.panel.doneNotice(doneLabel(entry, entry.date)), () => this.undoDone(entry));
  }

  /** A notice saying what was just done, with Undo, for a few seconds. */
  private offerUndo(text: string, undo: () => Promise<void>): void {
    const body = createFragment((f) => {
      f.createDiv({ text });
      f.createEl("button", { text: this.s.panel.undo, cls: "secretary-undo" }).addEventListener("click", () => void undo());
    });
    new Notice(body, UNDO_MS);
  }

  /** Deletes a reminder's line from the note, from the panel's menu; Undo in the notice puts it back. */
  async deleteReminder(r: Reminder): Promise<void> {
    let removed: string[] = [];
    try {
      await this.updateReminder(r, (content) => {
        const out = removeReminder(content, r);
        removed = out?.removed ?? [];
        return out?.content ?? null;
      });
    } catch (e) {
      console.error("[secretary] could not delete a reminder", e);
    }
    if (removed.length > 0) this.offerRestore(this.remindersPath(), r.line, removed);
    else new Notice(this.s.alert.failed, NOTICE_MS);
    await this.tick();
  }

  /** Deletes an inbox item, with the lines under it, from the panel's menu; Undo puts them back. */
  async deleteInboxItem(item: InboxItem): Promise<void> {
    const out = await this.takeInboxItem(item);
    if (out) this.offerRestore(this.inboxPath(), out.line, out.removed);
    else new Notice(this.s.capture.inboxChanged, NOTICE_MS);
    await this.tick();
  }

  /** Offers Undo for deleted lines: the first is named in the notice, the rest were under it. */
  private offerRestore(path: string, line: number, raw: string | string[]): void {
    const lines = typeof raw === "string" ? [raw] : raw;
    this.offerUndo(this.s.panel.deletedNotice(lineLabel(lines[0], ymd(new Date()))), async () => {
      const file = this.app.vault.getAbstractFileByPath(path);
      let ok = false;
      if (file instanceof TFile) {
        try {
          await this.app.vault.process(file, (content) => lines.reduce((c, l, i) => insertLine(c, line + i, l), content));
          ok = true;
        } catch (e) {
          console.error("[secretary] could not put a deleted line back", e);
        }
      }
      if (!ok) new Notice(this.s.panel.restoreFailed, NOTICE_MS);
      await this.tick();
    });
  }

  /**
   * Unchecks a reminder or inbox item checked off today, from the notice or the panel. A due task
   * gets back the line it was, and a repeating one loses the next one's line added with it.
   */
  async undoDone(entry: DoneEntry): Promise<void> {
    const path = entry.kind === "reminder" ? this.remindersPath() : entry.kind === "inbox" ? this.inboxPath() : entry.path ?? "";
    const file = this.app.vault.getAbstractFileByPath(path);
    let ok = false;
    if (file instanceof TFile) {
      try {
        await this.app.vault.process(file, (content) => {
          const next = entry.before !== undefined ? restoreLine(content, entry.line, entry.before) : uncheck(content, entry.line);
          if (next === null) return content;
          ok = true;
          return next;
        });
      } catch (e) {
        console.error("[secretary] could not undo a check", e);
      }
    }
    if (!ok) new Notice(this.s.panel.undoFailed, NOTICE_MS);
    // Undone, or its line is gone: either way there is nothing left to undo.
    this.doneToday = this.doneToday.filter((e) => e !== entry);
    await this.persist();
    await this.tick();
  }

  /**
   * Turns an inbox item into a reminder: the reminder modal opens with its text, details, links and
   * files, and once the reminder is added, the item leaves the inbox.
   */
  remindFromInbox(item: InboxItem): void {
    const c = this.s.capture;
    const entry = () => this.currentInboxItem(item);
    const start = {
      title: c.fromInboxTitle,
      text: withoutStamp(item.text),
      date: ymd(new Date()),
      time: "",
      taskAllowed: true,
      notes: item.notes,
      links: item.links,
      renderLink: this.renderLink,
      attachments: this.attachmentEditor(this.inboxPath(), entry),
    };
    new ReminderModal(
      this.app,
      c,
      async (date, time, body, due, extras) => {
        // The item as the note has it now: files may have been added or taken off in the dialog.
        const content = (await this.readNote(this.inboxPath())) ?? "";
        const now = findItem(content, item);
        const more = [...(now ? otherLines(content, now) : []), ...(now ?? item).attachments.map((a) => attachmentLine(this.relinked(a, this.inboxPath(), this.remindersPath())))];
        const line = withExtras(time ? formatReminder(date, time, body, due, extras.rule) : formatTask(body, due), extras.notes, extras.links ?? [], more);
        const ok = await this.appendLine(this.remindersPath(), this.s.remindersHeader, line);
        if (!ok) return false;
        const removed = await this.takeInboxItem(item);
        new Notice(removed ? (time ? c.movedToReminder(date, time, body) : c.taskAdded(due, body)) : c.inboxKept);
        await this.tick();
        return true;
      },
      start,
    ).open();
  }

  /** An attachment's link as `to` writes it: a link relative to its note would break when moved. */
  private relinked(att: Attachment, from: string, to: string): string {
    const file = this.attachmentFile(att, from);
    return file ? this.app.fileManager.generateMarkdownLink(file, to) : att.link;
  }

  /** The item as the note has it now, or as it was read if its line is gone. */
  private async currentInboxItem(item: InboxItem): Promise<InboxItem> {
    return findItem((await this.readNote(this.inboxPath())) ?? "", item) ?? item;
  }

  /**
   * Changes an inbox item from the panel; the date and time it was added stay. Links and files are
   * written as they change, the text and the details on Save.
   */
  editInboxItem(item: InboxItem): void {
    const c = this.s.capture;
    const entry = () => this.currentInboxItem(item);
    const start = {
      title: c.editInboxTitle,
      submit: c.save,
      text: withoutStamp(item.text),
      notes: item.notes,
      links: item.links,
      linkEditor: this.linkEditor(this.inboxPath(), entry),
      renderLink: this.renderLink,
      attachments: this.attachmentEditor(this.inboxPath(), entry),
    };
    new InboxModal(this.app, c, start, async (text, extras) => {
      const ok = await this.editInboxLine(item, (content, at) => {
        const noted = setNotes(content, at.line, extras.notes);
        return noted === null ? null : editItem(noted, at, text);
      });
      if (!ok) new Notice(c.inboxChanged, NOTICE_MS);
      await this.tick();
      return ok;
    }).open();
  }

  /** Checks an inbox item off from the panel, once it has been dealt with. */
  async completeInboxItem(item: InboxItem): Promise<void> {
    const ok = await this.editInboxLine(item, checkItem);
    if (ok) await this.recordDone(checked("inbox", item.raw));
    else new Notice(this.s.capture.inboxChanged, NOTICE_MS);
    await this.tick();
  }

  /** Takes an item and the lines under it out of the inbox; null if it is no longer there as read. */
  private async takeInboxItem(item: InboxItem): Promise<{ line: number; removed: string[] } | null> {
    let out: { line: number; removed: string[] } | null = null;
    const ok = await this.editInboxLine(item, (content, at) => {
      const gone = removeItem(content, at);
      out = gone && { line: at.line, removed: gone.removed };
      return gone?.content ?? null;
    });
    return ok ? out : null;
  }

  private editInboxLine(item: InboxItem, edit: (content: string, item: InboxItem) => string | null): Promise<boolean> {
    return this.rewriteLine(this.inboxPath(), (content) => {
      const at = findItem(content, item);
      return at && edit(content, at);
    });
  }

  /**
   * Checks a due task off from the panel. With subtasks still open it asks first, as the task is
   * likely not finished.
   */
  async completeTask(task: DueTask): Promise<void> {
    const r = this.reminderOf(task);
    if (r) return this.completeReminder(r);
    if (await this.confirmOpenSubtasks(task.subtasks)) await this.completeLine(task);
  }

  /** The reminder a due task stands for (see reminderDueTasks); null for any other task. */
  private reminderOf(task: DueTask): Reminder | null {
    if (!task.remindAt) return null;
    return this.snapshot?.reminders?.find((r) => r.line === task.line && r.raw === task.raw) ?? null;
  }

  /** True when there are no open subtasks, or when it is confirmed that the task is done anyway. */
  private async confirmOpenSubtasks(subtasks: SubTask[]): Promise<boolean> {
    const open = subtasks.filter((s) => !s.done).length;
    if (open === 0) return true;
    const t = this.s.panel;
    return confirm(this.app, { title: t.openSubtasksTitle, body: t.openSubtasksBody(open), ok: t.markDone, cancel: t.cancel });
  }

  /** Checks off a subtask from under its due task or reminder in the panel. */
  async completeSubtask(host: SubtaskHost, sub: SubTask): Promise<void> {
    await this.completeLine({ path: host.path, line: sub.line, raw: sub.raw });
  }

  /**
   * Deletes a subtask, with the lines under it, from the panel's menu; Undo in the notice puts them
   * back. Nothing is deleted if its line changed meanwhile.
   */
  async deleteSubtask(host: SubtaskHost, sub: SubTask): Promise<boolean> {
    let removed: string[] = [];
    await this.rewriteLine(host.path, (content) => {
      const out = removeBlock(content, sub.line, sub.raw);
      removed = out?.removed ?? [];
      return out?.content ?? null;
    });
    if (removed.length > 0) this.offerRestore(host.path, sub.line, removed);
    else new Notice(this.s.panel.dueChanged, NOTICE_MS);
    await this.tick();
    return removed.length > 0;
  }

  /** The folder files attached to reminders and inbox items are copied to: the setting, or one by the reminders note. */
  attachmentsFolder(): string {
    return normalizePath(this.settings.attachmentsFolder || this.defaultAttachmentsFolder());
  }

  defaultAttachmentsFolder(): string {
    const dir = folderOf(this.remindersPath());
    return dir ? `${dir}/${this.s.defaultAttachmentsFolder}` : this.s.defaultAttachmentsFolder;
  }

  /**
   * Attaches files to a reminder or inbox item, each on a line under it. A file already in the vault is linked
   * where it is; any other (dropped, picked or pasted) is copied into the attachments folder first
   * and becomes the plugin's own, to trash once nothing links to it.
   */
  async attachFiles(path: string, entry: EntryLine, files: File[]): Promise<boolean> {
    let ok = true;
    for (const f of files) {
      const file = await this.storeFile(f);
      ok = file !== null && (await this.attachVaultFiles(path, entry, [file])) && ok;
    }
    return ok;
  }

  /** The vault file for a file from the computer, copied in if it is not there; null (with a notice) on failure. */
  private async storeFile(f: File): Promise<TFile | null> {
    try {
      return this.inVault(f) ?? (await this.copyIn(f));
    } catch (e) {
      console.error("[secretary] could not copy an attachment", e);
      new Notice(this.s.capture.attachFailed(f.name), NOTICE_MS);
      return null;
    }
  }

  /** Links files already in the vault under a reminder or inbox item. */
  async attachVaultFiles(path: string, entry: EntryLine, files: TFile[]): Promise<boolean> {
    let ok = true;
    for (const file of files) {
      const line = attachmentLine(this.app.fileManager.generateMarkdownLink(file, path));
      if (!(await this.rewriteLine(path, (content) => addUnder(content, entry.line, entry.raw, line)))) ok = false;
    }
    if (!ok) new Notice(this.changedText(path), NOTICE_MS);
    await this.tick();
    return ok;
  }

  /** Takes an attachment's line off; Undo puts it back. A copied file goes to the trash later. */
  async detachFile(path: string, att: Attachment): Promise<boolean> {
    let removed: string[] = [];
    await this.rewriteLine(path, (content) => {
      const out = removeBlock(content, att.line, att.raw);
      removed = out?.removed ?? [];
      return out?.content ?? null;
    });
    if (removed.length > 0) this.offerRestore(path, att.line, removed);
    else new Notice(this.changedText(path), NOTICE_MS);
    await this.tick();
    return removed.length > 0;
  }

  /**
   * An attachment as a link with its file name. A picture opens in the image viewer over the dialog,
   * along with the other pictures in `all`; any other file opens in a new tab. `path` is its note.
   */
  renderAttachment(el: HTMLElement, att: Attachment, all: Attachment[], path: string): void {
    const file = this.attachmentFile(att, path);
    const a = el.createEl("a", { cls: "secretary-link", text: file?.name ?? att.target, href: "#" });
    setTooltip(a, file?.path ?? att.target);
    a.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.openAttachment(att, all, path);
    });
  }

  /** Writes an entry's link, opening with a click, for the dialog's list of links. */
  private readonly renderLink = (el: HTMLElement, link: string): void => this.links.render(el, link);

  /** Shows a picture in the image viewer, or opens any other file in a new tab. */
  openAttachment(att: Attachment, all: Attachment[], path: string): void {
    const images: ViewerImage[] = [];
    let index = -1;
    for (const a of all.includes(att) ? all : [att]) {
      const file = this.attachmentFile(a, path);
      if (!file || !isImage(file.path)) continue;
      if (a === att) index = images.length;
      images.push({ name: file.name, src: this.app.vault.getResourcePath(file), open: () => this.openInTab(a, path) });
    }
    if (index < 0) this.openInTab(att, path);
    else new ImageViewer(this.app, this.s.viewer, images, index).open();
  }

  /**
   * Opens an attached file in a new tab, from the note that links it, so a link written relative to
   * the note still finds it.
   */
  private openInTab(att: Attachment, path: string): void {
    void this.app.workspace.openLinkText(att.target, path, true);
  }

  /** The vault file an attachment links to, if it is there. */
  private attachmentFile(att: Attachment, path: string): TFile | null {
    return this.app.metadataCache.getFirstLinkpathDest(att.target, path);
  }

  /** A picture's address for a thumbnail; null for other files. */
  private thumbnailOf(att: Attachment, path: string): string | null {
    const file = this.attachmentFile(att, path);
    return file && isImage(file.path) ? this.app.vault.getResourcePath(file) : null;
  }

  /** A dropped or picked file that is already in the vault. */
  private inVault(f: File): TFile | null {
    const adapter = this.app.vault.adapter;
    const disk = diskPathOf(f).replace(/\\/g, "/");
    if (!disk || !(adapter instanceof FileSystemAdapter)) return null;
    const base = adapter.getBasePath().replace(/\\/g, "/").replace(/\/+$/, "");
    // Windows paths do not tell case apart.
    if (!disk.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return null;
    return this.app.vault.getFileByPath(normalizePath(disk.slice(base.length + 1)));
  }

  /** Copies a file into the attachments folder, under a free name, and keeps it as the plugin's own. */
  private async copyIn(f: File): Promise<TFile> {
    const folder = this.attachmentsFolder();
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    const path = freePath(folder, attachmentName(f.name, new Date()), (p) => this.app.vault.getAbstractFileByPath(p) !== null);
    const file = await this.app.vault.createBinary(path, await f.arrayBuffer());
    this.ownedFiles = [...this.ownedFiles, file.path].slice(-OWNED_LIMIT);
    await this.persist();
    return file;
  }

  /**
   * Trashes the plugin's own attachment files that no note has linked to for a while (see
   * filesToTrash), as Obsidian's "Deleted files" setting says. Ones gone already are forgotten.
   */
  private async sweepAttachments(): Promise<void> {
    if (!this.linksResolved || this.ownedFiles.length === 0) return;
    const gone = this.ownedFiles.filter((p) => !(this.app.vault.getAbstractFileByPath(p) instanceof TFile));
    if (gone.length > 0) {
      this.ownedFiles = this.ownedFiles.filter((p) => !gone.includes(p));
      await this.persist();
    }
    const linked = new Set<string>();
    for (const targets of Object.values(this.app.metadataCache.resolvedLinks)) for (const t of Object.keys(targets)) linked.add(t);
    const before = JSON.stringify([...this.unlinkedSince]);
    let trash = filesToTrash(this.ownedFiles, linked, this.unlinkedSince, Date.now(), ATTACHMENT_GRACE_MS);
    // Canvases are read only when something is about to go: they are not in the link index.
    if (trash.length > 0) {
      const onCanvas = new Set<string>();
      for (const file of this.app.vault.getFiles()) {
        if (file.extension !== "canvas") continue;
        try {
          for (const path of canvasFiles(await this.app.vault.cachedRead(file))) onCanvas.add(path);
        } catch (e) {
          console.error("[secretary] could not read a canvas", file.path, e);
          // An unreadable canvas might show any of them: none goes this time.
          trash.forEach((p) => onCanvas.add(p));
        }
      }
      for (const path of trash) if (onCanvas.has(path)) this.unlinkedSince.delete(path);
      trash = trash.filter((p) => !onCanvas.has(p));
    }
    if (JSON.stringify([...this.unlinkedSince]) !== before) await this.persist();
    for (const path of trash) {
      this.unlinkedSince.delete(path);
      const file = this.app.vault.getAbstractFileByPath(path);
      try {
        // Its delete event forgets it.
        if (file instanceof TFile) await this.app.fileManager.trashFile(file);
      } catch (e) {
        console.error("[secretary] could not trash an attachment", e);
      }
    }
  }

  /** A reminder as the panel shows its subtasks. */
  reminderHost(r: Reminder): SubtaskHost {
    return { path: this.remindersPath(), line: r.line, raw: r.raw, text: r.text, subtasks: r.subtasks };
  }

  /**
   * Checks a task line off. The Tasks plugin does it when it is there, so the done date and a
   * repeating task's next one are written as it writes them; otherwise only the checkbox changes.
   * Nothing is written if the line is no longer as the panel read it.
   */
  private async completeLine(task: { path: string; line: number; raw: string }): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    let after: string | null = null;
    if (file instanceof TFile) {
      try {
        const toggle = tasksToggle(this.app);
        await this.app.vault.process(file, (content) => {
          const line = toggle ? toggle(task.raw, task.path).replace(/\r/g, "") : checkTask(task.raw);
          const next = line && line !== task.raw ? replaceLine(content, task.line, task.raw, line) : null;
          if (next === null) return content;
          after = line;
          return next;
        });
      } catch (e) {
        console.error("[secretary] could not check off a due task", e);
      }
    }
    const line = after as string | null;
    if (line !== null) await this.recordDone({ kind: "due", line, date: ymd(new Date()), path: task.path, before: task.raw });
    else new Notice(this.s.panel.dueChanged, NOTICE_MS);
    await this.tick();
    return line !== null;
  }

  /**
   * Opens a done subtask again, as the Tasks plugin does when it is there (its done date goes);
   * otherwise the checkbox is cleared and the ✅ date dropped. Nothing is written if the line changed.
   */
  private async reopenLine(task: { path: string; line: number; raw: string }): Promise<boolean> {
    const toggle = tasksToggle(this.app);
    const line = toggle ? toggle(task.raw, task.path).replace(/\r/g, "") : uncheckTask(task.raw);
    const ok = line !== null && !line.includes("\n") && line !== task.raw && (await this.rewriteLine(task.path, (content) => replaceLine(content, task.line, task.raw, line)));
    if (!ok) new Notice(this.s.panel.dueChanged, NOTICE_MS);
    await this.tick();
    return ok;
  }

  /**
   * Moves a due task's date (📅) from the panel; nothing else in the line changes. A notice offers
   * Undo, which puts the line back as it was. Nothing is written if the line changed meanwhile.
   */
  async moveTask(task: DueTask, date: string): Promise<boolean> {
    const moved = setDue(task.raw, date);
    const ok = moved !== task.raw && (await this.rewriteLine(task.path, (content) => replaceLine(content, task.line, task.raw, moved)));
    if (ok) {
      this.offerUndo(this.s.panel.dueMoved(shortDate(date, ymd(new Date())), task.text), async () => {
        if (!(await this.rewriteLine(task.path, (content) => restoreLine(content, moved, task.raw)))) new Notice(this.s.panel.undoFailed, NOTICE_MS);
        await this.tick();
      });
    } else if (moved !== task.raw) {
      new Notice(this.s.panel.dueChanged, NOTICE_MS);
    }
    await this.tick();
    return ok;
  }

  /** Picks a new due date for a task in a calendar, starting from the one it has. */
  pickTaskDate(task: DueTask): void {
    const options = { title: this.s.panel.dueDateTitle, submit: this.s.capture.save, value: task.due };
    new DateModal(this.app, options, (date) => this.moveTask(task, date)).open();
  }

  /** Changes one note through edit; false when the note is missing or edit returns null. */
  private async rewriteLine(path: string, edit: (content: string) => string | null): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return false;
    let ok = false;
    try {
      await this.app.vault.process(file, (content) => {
        const next = edit(content);
        if (next === null) return content;
        ok = true;
        return next;
      });
    } catch (e) {
      console.error("[secretary] could not change a task line", e);
    }
    return ok;
  }

  /** Whether the subtasks of a due task or reminder are shown under it. */
  subtasksShown(host: SubtaskHost): boolean {
    return this.openSubtasks.has(subtasksKey(host));
  }

  /** Shows or hides the subtasks of a due task or reminder, in the panel and the agenda alike. */
  toggleSubtasks(host: SubtaskHost): void {
    const key = subtasksKey(host);
    if (!this.openSubtasks.delete(key)) this.openSubtasks.add(key);
    this.shownKey = "";
    this.renderPanels();
  }

  /**
   * Adds a subtask under a due task or reminder from the panel, typed in one line; its subtasks
   * are then shown. Nothing is written if its line is no longer in the note as the panel read it.
   */
  promptSubtask(host: SubtaskHost): void {
    const t = this.s.panel;
    const options = { title: t.addSubtaskTitle, hint: plainText(host.text), placeholder: t.subtaskPlaceholder, submit: this.s.capture.submit };
    new LineModal(this.app, options, (text) => this.addSubtaskTo(host, text)).open();
  }

  /** Writes a new subtask under a due task or reminder, and shows its subtasks in the panel. */
  private async addSubtaskTo(host: SubtaskHost, text: string): Promise<boolean> {
    if (!(await this.rewriteLine(host.path, (content) => addSubtask(content, host.line, host.raw, text)))) {
      new Notice(this.s.panel.dueChanged, NOTICE_MS);
      return false;
    }
    this.openSubtasks.add(subtasksKey(host));
    await this.tick();
    return true;
  }

  /**
   * Opens a note at a line. A note already open in a tab is brought forward there, not opened
   * again: opening it again in the tab showing it emptied a board view (a note shown as a kanban
   * board) on the second click. A plain note view is scrolled to the line; other views stay as
   * they are.
   */
  async openLine(path: string, line: number): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    let open: WorkspaceLeaf | null = null;
    const { leftSplit, rightSplit } = this.app.workspace;
    this.app.workspace.iterateAllLeaves((leaf) => {
      // Tabs only: sidebar panes such as backlinks and the outline also hold the note they follow.
      const root = leaf.getRoot();
      if (open || root === leftSplit || root === rightSplit) return;
      if (leaf.view instanceof FileView && leaf.view.file?.path === file.path) open = leaf;
    });
    const leaf = open as WorkspaceLeaf | null;
    if (leaf) {
      await this.app.workspace.revealLeaf(leaf);
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      if (leaf.view instanceof MarkdownView) leaf.setEphemeralState({ line });
      return;
    }
    await this.app.workspace.getLeaf(false).openFile(file, { eState: { line } });
  }

  /**
   * Sets a reminder for a due task: the reminder modal opens with its text, a link to its note and
   * its due date (today for an overdue one). The reminder is an ordinary one in the reminders note.
   */
  remindTask(task: DueTask): void {
    const c = this.s.capture;
    const file = this.app.vault.getAbstractFileByPath(task.path);
    const link = file instanceof TFile ? `[[${this.app.metadataCache.fileToLinktext(file, this.remindersPath())}]]` : "";
    const today = ymd(new Date());
    const start = { title: c.fromTaskTitle, text: link ? reminderTextFor(task, link) : task.body, date: task.due < today ? today : task.due, time: "", renderLink: this.renderLink };
    new ReminderModal(
      this.app,
      c,
      async (date, time, text, due, extras) => {
        const ok = await this.appendLine(this.remindersPath(), this.s.remindersHeader, withExtras(formatReminder(date, time, text, due, extras.rule), extras.notes, extras.links ?? []));
        if (ok) new Notice(c.reminderAdded(date, time, text));
        await this.tick();
        return ok;
      },
      start,
    ).open();
  }

  /** Opens the note of a due task at its line. */
  async openTask(task: DueTask): Promise<void> {
    // A reminder opens for editing, as it does among the reminders.
    const r = this.reminderOf(task);
    if (r) return this.editReminder(r);
    await this.openLine(task.path, task.line);
  }

  /**
   * Shows each due reminder in the alert, in the middle of the screen, until it is marked done or
   * snoozed; it stays unchecked in the note until then. Each is remembered for today, so it is not
   * shown again every minute.
   */
  private async fireReminders(due: Reminder[], today: string): Promise<boolean> {
    const keys = new Set(this.announced.keys);
    const pending = due.filter((r) => !keys.has(reminderKey(r)));
    if (pending.length === 0) return false;
    for (const r of pending) {
      this.announced.keys.push(reminderKey(r));
      // The Windows notification still helps when Obsidian could not be brought forward.
      this.notifyWindows(r.date === today ? this.s.reminder.title(r.time) : this.s.reminder.late(r.date, r.time), r.text);
    }
    // The alert opens in the main window. While a popout window is being worked in (perhaps shared
    // on screen), Obsidian is not brought forward over it: the taskbar button flashes instead.
    if (this.settings.reminderFront) {
      if (workingInPopout()) flash();
      else bringToFront();
    }
    if (this.settings.reminderSound) beep();
    if (this.alert) {
      this.alert.add(pending, today);
    } else {
      this.alert = new ReminderAlert(this.app, this.s, today, pending, {
        renderText: (el, text) => this.links.render(el, text),
        repeatLabel: (r) => repeatLabel(this, r),
        renderAttachment: (el, att, all) => this.renderAttachment(el, att, all, this.remindersPath()),
        done: (r) => this.markReminderDone(r),
        snooze: (r, minutes) => {
          const at = later(new Date(), minutes);
          return this.updateReminder(r, (content) => rescheduleOnce(content, r, at.date, at.time, new Date()));
        },
        tomorrow: (r) => {
          const at = tomorrowAt(new Date(), r.time);
          return this.updateReminder(r, (content) => rescheduleOnce(content, r, at.date, at.time, new Date()));
        },
        // The reminder modal opens over the alert, filled with the reminder and an hour from now.
        pick: (r) =>
          new Promise<boolean | null>((resolve) => {
            const start = { title: this.s.alert.pickTitle, submit: this.s.capture.save, text: r.text, due: r.due, notes: r.notes, links: r.links, renderLink: this.renderLink, repeatChoice: false, ...later(new Date(), 60) };
            new ReminderModal(
              this.app,
              this.s.capture,
              async (date, time, text, due, extras) => {
                // Moves this time only: a repeating one goes on as it was (see rescheduleOnce).
                const ok = await this.updateReminder(r, (content) => rescheduleWithExtras(content, r, date, time, text, due, extras, true));
                resolve(ok);
                return true;
              },
              start,
              () => resolve(null),
            ).open();
          }),
        pickAll: (count) => new Promise((resolve) => new MoveAllModal(this.app, this.s, count, resolve).open()),
        moveTo: (r, date, time) => this.updateReminder(r, (content) => rescheduleOnce(content, r, date, time, new Date())),
        // Closing the alert leaves what is left unchecked: it stays in the panel, marked overdue,
        // to be checked off there once it is done.
        closed: () => {
          this.alert = null;
        },
      });
      const alert = this.alert;
      inMainWindow(() => alert.open());
    }
    return true;
  }

  /** Rewrites a reminder's line in the note. False when the line changed since it was read. */
  private async updateReminder(r: Reminder, edit: (content: string) => string | null): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(this.remindersPath());
    if (!(file instanceof TFile)) return false;
    let changed = false;
    await this.app.vault.process(file, (content) => {
      const next = edit(content);
      if (next === null) return content;
      changed = true;
      return next;
    });
    return changed;
  }

  // ---- showing things ----

  /** A notice and a Windows notification. Links in the body are shown by their words. */
  // ---- notes made on a schedule ----

  /** Makes each scheduled note that is due (see dueOccurrence), once. */
  private async makeScheduledNotes(): Promise<void> {
    const now = new Date();
    let changed = false;
    for (const entry of this.settings.scheduledNotes) {
      const at = dueOccurrence(entry, this.scheduledMade[scheduleKey(entry)], now);
      if (!at || !this.active) continue;
      // Recorded before it is made, so a failure is told once rather than every minute.
      this.scheduledMade[scheduleKey(entry)] = stamp(at);
      changed = true;
      await this.makeScheduledNote(entry, at);
    }
    if (changed) await this.persist();
  }

  /** When a scheduled note will be made next, and where (null when the template names it). */
  nextScheduled(entry: ScheduledNote): { at: Date; path: string | null } | null {
    const at = nextOccurrence(entry, this.scheduledMade[scheduleKey(entry)], new Date());
    if (!at) return null;
    return { at, path: entry.note ? normalizePath(notePath(entry.note, (f) => moment(at).format(f))) : null };
  }

  private async makeScheduledNote(entry: ScheduledNote, at: Date): Promise<void> {
    const c = this.s.scheduled;
    const template = this.app.vault.getAbstractFileByPath(normalizePath(asNotePath(entry.template)));
    if (!(template instanceof TFile)) {
      this.announce(c.noTemplate(entry.template), "");
      return;
    }
    // Where the note is expected: already there, nothing is made.
    const expected = entry.note ? normalizePath(notePath(entry.note, (f) => moment(at).format(f))) : null;
    if (expected && this.app.vault.getAbstractFileByPath(expected)) return;
    try {
      const made = await this.createFromTemplate(template, expected);
      if (!made) throw new Error("no note");
      this.announceNote(c.made(made.basename), made);
    } catch (e) {
      console.error("[secretary] could not make a scheduled note", e);
      this.announce(c.failed(entry.template), "");
    }
  }

  /**
   * With Templater, the template runs as its own command would (it may name and move the note
   * itself). Without it, the template is copied as it is, to the expected place or the top of the vault.
   */
  private async createFromTemplate(template: TFile, expected: string | null): Promise<TFile | undefined> {
    const folder = expected ? folderOf(expected) : "";
    if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    const name = expected ? expected.slice(folder ? folder.length + 1 : 0, -".md".length) : undefined;
    const create = templaterCreate(this.app);
    if (create) return create(template, expected ? folder || "/" : undefined, name);
    const path = expected ?? freePath("", `${template.basename} ${ymd(new Date())}.md`, (p) => this.app.vault.getAbstractFileByPath(p) !== null);
    return this.app.vault.create(path, await this.app.vault.read(template));
  }

  /** A notice that opens the note when clicked, and a Windows notification. */
  private announceNote(title: string, file: TFile): void {
    inMainWindow(() => {
      const fragment = createFragment((f) => {
        f.createDiv({ text: title });
        f.createDiv({ text: file.path, cls: "secretary-notice-path" });
      });
      const notice = new Notice(fragment, NOTICE_MS);
      notice.noticeEl.addEventListener("click", () => void this.app.workspace.getLeaf(false).openFile(file));
    });
    this.notifyWindows(title, file.path);
  }

  private announce(title: string, body: string): void {
    body = plainText(body);
    // Not something just done by hand, so it goes to the main window, not a popout being worked in.
    inMainWindow(() => new Notice(body ? `${title}\n${body}` : title, NOTICE_MS));
    this.notifyWindows(title, body);
  }

  private notifyWindows(title: string, body: string): void {
    if (!this.settings.desktopNotify || typeof Notification === "undefined") return;
    try {
      new Notification(title, { body: plainText(body) });
    } catch (e) {
      console.error("[secretary] Windows notification failed", e);
    }
  }

  private showSummary(): void {
    const lines = this.report?.details ?? [this.s.summary.nothing];
    new Notice(lines.join("\n"), SUMMARY_MS);
  }

  /**
   * Draws the panels and the agenda again, but only when what they show has changed: the check runs
   * every minute, and drawing the same lists again would lose the scroll position and a row under
   * the mouse. Otherwise only the panel's "as of" time moves on.
   */
  private renderPanels(): void {
    const snap = this.snapshot;
    const key = snap
      ? JSON.stringify([ymd(snap.now), dueReminders(snap.reminders ?? [], snap.now).map((r) => r.raw), snap.inbox, snap.reminders, snap.dueTasks, snap.bulletins, snap.rejected, this.doneToday])
      : "";
    if (key !== "" && key === this.shownKey) {
      for (const leaf of this.app.workspace.getLeavesOfType(PANEL_VIEW)) if (leaf.view instanceof SecretaryPanel) leaf.view.showTime();
      return;
    }
    this.shownKey = key;
    for (const leaf of this.app.workspace.getLeavesOfType(PANEL_VIEW)) {
      if (leaf.view instanceof SecretaryPanel) leaf.view.render();
    }
    for (const leaf of this.app.workspace.getLeavesOfType(AGENDA_VIEW)) {
      if (leaf.view instanceof AgendaView) leaf.view.render();
    }
  }

  /** Marks one notice as read, or all of them when id is omitted. */
  async markRead(id?: string): Promise<void> {
    this.bulletins = markRead(this.bulletins, id);
    await this.persist();
    await this.tick();
  }

  /** Takes a notice off the panel once it has been dealt with, or every read one when id is omitted. */
  async dismiss(id?: string): Promise<void> {
    this.bulletins = dismiss(this.bulletins, id);
    await this.persist();
    await this.tick();
  }

  /** Forgets the rejected files shown in the panel. The files stay in the rejected folder. */
  async clearRejected(): Promise<void> {
    this.rejected = [];
    await this.persist();
    await this.tick();
  }

  /** The panel in the right sidebar; one already open there (or, failing that, anywhere) is shown. */
  async openPanel(): Promise<void> {
    const leaves = this.app.workspace.getLeavesOfType(PANEL_VIEW);
    const existing = leaves.find((l) => l.getRoot() !== this.app.workspace.rootSplit) ?? leaves[0];
    const leaf = existing ?? this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    if (!existing) await leaf.setViewState({ type: PANEL_VIEW, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  /** The panel in a wide tab of the main area, to read everything at once; or the one already open. */
  async openPanelTab(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(PANEL_VIEW).find((l) => l.getRoot() === this.app.workspace.rootSplit);
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: PANEL_VIEW, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  /** The agenda in a tab of its own, or the one already open. */
  async openAgenda(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(AGENDA_VIEW)[0];
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: AGENDA_VIEW, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  openInbox(): void {
    void this.app.workspace.openLinkText(this.inboxPath(), "", false);
  }

  openReminders(): void {
    void this.app.workspace.openLinkText(this.remindersPath(), "", false);
  }

  openCaptureModal(): void {
    const c = this.s.capture;
    const files = new PendingAttachments({
      store: (f) => this.storeFile(f),
      resourcePath: (f) => this.app.vault.getResourcePath(f),
      view: (images, index) => new ImageViewer(this.app, this.s.viewer, images, index).open(),
    });
    const start = { title: c.title, hint: c.hint, submit: c.submit, renderLink: this.renderLink, attachments: files, closed: () => files.dispose() };
    new InboxModal(this.app, c, start, async (text, extras) => {
      const stored = await files.store();
      if (stored === null) return false;
      const path = this.inboxPath();
      const more = stored.map((f) => attachmentLine(this.app.fileManager.generateMarkdownLink(f, path)));
      const ok = await this.appendLine(path, this.s.inboxHeader, withExtras(formatEntry(new Date(), text), extras.notes, extras.links ?? [], more));
      if (ok) new Notice(c.added(text));
      return ok;
    }).open();
  }

  /** Adds a reminder; date fills the date field (from a day in the agenda), today otherwise. */
  openReminderModal(date?: string): void {
    const c = this.s.capture;
    const start = { title: c.reminderTitle, text: "", date: date ?? ymd(new Date()), time: "", taskAllowed: true, renderLink: this.renderLink };
    new ReminderModal(this.app, c, async (date, time, text, due, extras) => {
      const line = withExtras(time ? formatReminder(date, time, text, due, extras.rule) : formatTask(text, due), extras.notes, extras.links ?? []);
      const ok = await this.appendLine(this.remindersPath(), this.s.remindersHeader, line);
      if (ok) new Notice(time ? c.reminderAdded(date, time, text) : c.taskAdded(due, text));
      if (ok && !time) await this.tick();
      return ok;
    }, start).open();
  }
}

/** A line of a note that lines are kept under, as it was read. */
interface EntryLine {
  line: number;
  raw: string;
}

/** A due task or reminder, by its note and line text, so it stays open when lines above it move. */
function subtasksKey(host: SubtaskHost): string {
  return `${host.path}|${host.raw}`;
}

/** An entry for a reminder or inbox line just checked off. */
function checked(kind: DoneKind, raw: string): DoneEntry {
  return { kind, line: checkedLine(raw), date: ymd(new Date()) };
}

/**
 * A reminder moved or edited in the dialog, with its details and links replaced. `once` moves only
 * this time of a repeating one (from the alert); otherwise the rule is the one the dialog chose.
 */
function rescheduleWithExtras(content: string, r: Reminder, date: string, time: string, text: string, due: string, extras: Extras, once = false): string | null {
  // The lines under it first: the reminder's own line stays as read until it is moved.
  const noted = setNotes(content, r.line, extras.notes);
  // Links already written as they changed are left as they are.
  const linked = noted === null || extras.links === undefined ? noted : setLinks(noted, r.line, extras.links);
  if (linked === null) return null;
  return once ? rescheduleOnce(linked, r, date, time, new Date(), text, due) : reschedule(linked, r, date, time, text, due, extras.rule);
}
