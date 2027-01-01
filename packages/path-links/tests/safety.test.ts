import { test } from "node:test";
import assert from "node:assert/strict";
import { isInsideFolder, isLocalPath, isPlainPath, isRiskyFile, parseTrustedFolders, pathKind } from "../src/safety.ts";

test("programs, scripts, shortcuts and installers need confirmation", () => {
  for (const name of ["setup.exe", "run.BAT", "a.cmd", "x.ps1", "y.vbs", "z.js", "app.msi", "リンク.lnk", "site.url", "tweak.reg", "page.hta", "tool.jar", "cert.cer"]) {
    assert.equal(isRiskyFile(`C:\\tmp\\${name}`), true, name);
  }
  assert.equal(isRiskyFile("\\\\server\\share\\install\\setup.exe"), true);
});

test("documents, data and folders open without asking", () => {
  for (const name of ["メモ.md", "report.pdf", "data.xlsx", "photo.JPG", "archive.zip", "notes.txt", "release", ".gitignore", "a.exe.txt"]) {
    assert.equal(isRiskyFile(`C:\\tmp\\${name}`), false, name);
  }
  assert.equal(isRiskyFile("C:\\"), false);
  assert.equal(isRiskyFile("\\\\server\\share"), false);
});

test("tricks Windows would still run are caught", () => {
  assert.equal(isRiskyFile("C:\\tmp\\setup.exe."), true);
  assert.equal(isRiskyFile("C:\\tmp\\setup.exe . ."), true);
  assert.equal(isRiskyFile("C:\\tmp\\readme.txt:payload.exe"), true);
  assert.equal(isRiskyFile("C:\\tmp\\readme.txt:stream"), true);
});

test("only folders on a local drive can be trusted", () => {
  assert.equal(isLocalPath("C:\\tools"), true);
  assert.equal(isLocalPath("d:/tools"), true);
  assert.equal(isLocalPath("\\\\server\\share\\tools"), false);
  assert.equal(isLocalPath("\\\\?\\C:\\tools"), false);
  assert.equal(isLocalPath("tools"), false);
  assert.equal(isLocalPath("C:tools"), false);
  assert.equal(isLocalPath("C:\\tmp\\a.txt:b.exe"), false);
});

test("names Windows reads differently keep asking", () => {
  assert.equal(isPlainPath("C:\\tools\\run.bat"), true);
  assert.equal(isPlainPath("C:\\tools\\run.bat."), false);
  assert.equal(isPlainPath("C:\\tools\\run.bat "), false);
  assert.equal(isPlainPath("C:\\tools\\a.txt:run.bat"), false);
});

test("a file counts as inside a folder only below it", () => {
  assert.equal(isInsideFolder("C:\\tools\\run.bat", "C:\\tools"), true);
  assert.equal(isInsideFolder("C:\\Tools\\sub\\run.bat", "c:\\tools\\"), true);
  assert.equal(isInsideFolder("C:\\tools-old\\run.bat", "C:\\tools"), false);
  assert.equal(isInsideFolder("C:\\tools", "C:\\tools"), false);
  assert.equal(isInsideFolder("D:\\tools\\run.bat", "C:\\tools"), false);
});

test("the trusted folder list keeps local folders and sets the rest aside", () => {
  const { folders, rejected } = parseTrustedFolders('C:\\tools\r\n  "D:\\bin"  \n\n\\\\server\\tools\nrelative\nC:\\tools\\..\\Users');
  assert.deepEqual(folders, ["C:\\tools", "D:\\bin"]);
  assert.deepEqual(rejected, ["\\\\server\\tools", "relative", "C:\\tools\\..\\Users"]);
  assert.deepEqual(parseTrustedFolders(""), { folders: [], rejected: [] });
});

test("the icon's kind comes from the name alone", () => {
  assert.equal(pathKind("C:\\tools\\mixer.exe"), "program");
  assert.equal(pathKind("C:\\tools\\mixer.exe - Shortcut.lnk"), "program");
  assert.equal(pathKind("\\\\server\\share\\soup.xlsx"), "file");
  assert.equal(pathKind("C:\\songs\\stew.mp3"), "file");
  for (const folder of ["C:\\", "C:\\recipes", "C:\\recipes\\soup.old\\", "C:\\recipes\\.git", "C:\\recipes\\v1.2", "\\\\server\\share"]) assert.equal(pathKind(folder), "folder", folder);
});
