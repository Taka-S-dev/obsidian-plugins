import type { CommandLine } from "./command-line.ts";

export const READLINE_PREFIX = "P;TerminalPaneReadLine=";

// Only wrap an ordinary interactive shell. Scripts and user-supplied startup commands retain
// their original invocation. Profiles still load normally; no profile file is modified.
export function integratePowerShell(command: CommandLine): CommandLine {
  if (!/(?:^|[\\/])(?:pwsh|powershell)(?:\.exe)?$/i.test(command.file)
    || !/^(?:\s*-(?:NoLogo|NoProfile)\s*)*$/i.test(command.args)) return command;
  const script = `
Import-Module PSReadLine -ErrorAction SilentlyContinue
if (Get-Module PSReadLine) {
  $global:__TerminalPaneReadLine = $function:PSConsoleHostReadLine
  function global:PSConsoleHostReadLine {
    [Console]::Write(([char]27) + ']633;${READLINE_PREFIX}1' + [char]7)
    try { & $global:__TerminalPaneReadLine }
    finally { [Console]::Write(([char]27) + ']633;${READLINE_PREFIX}0' + [char]7) }
  }
}
`;
  return { ...command, args: `${command.args} -NoExit -EncodedCommand ${Buffer.from(script, "utf16le").toString("base64")}`.trim() };
}
