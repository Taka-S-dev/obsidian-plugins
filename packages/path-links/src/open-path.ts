import { spawn } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { win32 } from "node:path";
import { shell } from "electron";
import { isInsideFolder, isLocalPath, isPlainPath, isRiskyFile } from "./safety.ts";

/**
 * Whether path is inside a trusted folder where it actually lives: ".." and junctions or
 * symbolic links are followed first, and a file or folder that turns out to be on a share
 * is not trusted. Any failure counts as untrusted, so the confirmation shows.
 */
async function isTrusted(path: string, folders: readonly string[]): Promise<boolean> {
  if (folders.length === 0 || !isPlainPath(path)) return false;
  try {
    const file = await realpath(path);
    if (!isLocalPath(file)) return false;
    for (const folder of folders) {
      if (!isLocalPath(folder)) continue;
      const real = await realpath(folder).catch(() => "");
      if (isLocalPath(real) && isInsideFolder(file, real)) return true;
    }
  } catch {
    // Missing file or no access: ask as before.
  }
  return false;
}

/**
 * Opens a folder in Explorer or a file with its registered application.
 * Files Windows would execute are opened only after confirmRisky resolves true, unless they
 * really lie inside one of the trusted folders.
 * Resolves to an error message, "" on success, or null when the user cancelled.
 */
export async function openPath(path: string, confirmRisky: (path: string) => Promise<boolean>, trusted: readonly string[] = []): Promise<string | null> {
  let isDirectory = false;
  try {
    isDirectory = (await stat(path)).isDirectory();
  } catch {
    // Unreachable share or missing file: let Windows report it (and prompt for credentials).
  }
  if (!isDirectory) {
    if (isRiskyFile(path) && !(await isTrusted(path, trusted)) && !(await confirmRisky(path))) return null;
    return shell.openPath(path);
  }
  if (process.platform !== "win32") return shell.openPath(path);

  // Launch Explorer directly so the click's foreground activation carries over to it;
  // shell.openPath opens folders behind the Obsidian window.
  const explorer = win32.join(process.env.SystemRoot || "C:\\Windows", "explorer.exe");
  try {
    await new Promise<void>((resolve, reject) => {
      // Pass the path as one argument; never build a shell command.
      const child = spawn(explorer, [path], { shell: false, windowsHide: false, stdio: "ignore" });
      child.once("error", reject);
      child.once("spawn", () => { child.unref(); resolve(); });
    });
    return "";
  } catch {
    return shell.openPath(path);
  }
}
