// Which link targets need confirmation before opening. Pure module, unit-testable.
//
// Some Markdown previews refuse file:// links outright, because one click on a link in an
// untrusted note could run a program. Path Links opens them, so it asks first for file types
// Windows runs rather than displays. Folders and documents open directly.

// Programs, scripts, installers, shortcuts and settings files that Windows executes or applies
// when opened.
const RISKY_EXTENSIONS = new Set([
  // programs and installers
  "exe", "com", "scr", "pif", "cpl", "msi", "msp", "mst", "msc", "appref-ms", "application", "gadget", "jar",
  // scripts
  "bat", "cmd", "ps1", "psm1", "psd1", "ps1xml", "ps2", "ps2xml", "psc1", "psc2",
  "vb", "vbs", "vbe", "js", "jse", "ws", "wsf", "wsh", "wsc", "sct", "hta",
  "msh", "msh1", "msh2", "mshxml", "msh1xml", "msh2xml",
  // shortcuts and shell files that point elsewhere or run commands
  "lnk", "url", "scf", "settingcontent-ms", "library-ms", "search-ms", "xnk",
  // settings, certificates and help files that can change the system or run script
  "reg", "inf", "ins", "isp", "cer", "crt", "der", "chm", "hlp",
]);

/** File name part of a Windows path. */
function baseName(path: string): string {
  const parts = path.split(/[\\/]+/);
  return parts[parts.length - 1] ?? "";
}

/**
 * What a path seems to lead to, from its name alone, to pick an icon: the disk is not read, as a
 * share may take seconds to answer. A name ending in a short extension counts as a file.
 */
export function pathKind(path: string): "program" | "file" | "folder" {
  if (/[\\/]$/.test(path)) return "folder";
  if (isRiskyFile(path)) return "program";
  return /[^.]\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,5}$/i.test(baseName(path)) ? "file" : "folder";
}

export function isRiskyFile(path: string): boolean {
  // Windows ignores trailing dots and spaces: "setup.exe. " runs as setup.exe.
  const name = baseName(path).replace(/[. ]+$/, "");
  // A colon after the drive letter means an alternate data stream (e.g. "a.txt:b.exe").
  if (name.includes(":")) return true;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  return RISKY_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

// Folders the user trusts: programs inside them open without asking. Only folders on a local
// drive qualify, since anyone who can write to a share could drop a script there.

/** An absolute path on a drive letter (C:\...), not a share (\\server) or a device path (\\?\). */
export function isLocalPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) && !path.slice(2).includes(":");
}

/**
 * Whether a link's path reads the way Windows will open it: no trailing dots or spaces and no
 * alternate data stream. Anything else keeps asking even inside a trusted folder.
 */
export function isPlainPath(path: string): boolean {
  return isLocalPath(path) && !/[. ]$/.test(baseName(path));
}

/** Whether file lies inside folder. Both must already be resolved (no "..", no links). */
export function isInsideFolder(file: string, folder: string): boolean {
  const norm = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return norm(file).startsWith(`${norm(folder)}\\`);
}

/** The settings text, one folder per line, split into usable folders and rejected lines. */
export function parseTrustedFolders(text: string): { folders: string[]; rejected: string[] } {
  const folders: string[] = [];
  const rejected: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^"(.*)"$/, "$1");
    if (line === "") continue;
    if (isLocalPath(line) && !/[\\/]\.\.?([\\/]|$)/.test(line)) folders.push(line);
    else rejected.push(line);
  }
  return { folders, rejected };
}
