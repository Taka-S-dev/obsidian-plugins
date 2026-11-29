import { test } from "node:test";
import assert from "node:assert/strict";
import { integratePowerShell } from "../src/powershell.ts";

test("ordinary PowerShell startup preserves profiles and adds paired input-wait markers", () => {
  const result = integratePowerShell({ file: "C:\\Program Files\\PowerShell\\7\\pwsh.exe", args: "-NoLogo" });
  assert.match(result.args, /^-NoLogo -NoExit -EncodedCommand /);
  const script = Buffer.from(result.args.split(" ").at(-1)!, "base64").toString("utf16le");
  assert.match(script, /Import-Module PSReadLine/);
  assert.match(script, /try \{ & \$global:__TerminalPaneReadLine \}/);
  assert.match(script, /finally.*TerminalPaneReadLine=0/);
  assert.match(script, /TerminalPaneReadLine=1/);
  assert.doesNotMatch(result.args, /-NoProfile/);
});

test("scripts, custom startup commands and other programs are not wrapped", () => {
  for (const command of [
    { file: "pwsh.exe", args: "-File task.ps1" },
    { file: "pwsh.exe", args: "-Command custom" },
    { file: "pwsh.exe", args: "-EncodedCommand AAAA" },
    { file: "cmd.exe", args: "" },
    { file: "copilot.exe", args: "" },
  ]) assert.equal(integratePowerShell(command), command);
});
