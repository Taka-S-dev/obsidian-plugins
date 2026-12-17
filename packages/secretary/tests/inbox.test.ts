import { test } from "node:test";
import assert from "node:assert/strict";
import { appendEntry, checkItem, editItem, folderOf, formatEntry, findItem, inboxItems, otherLines, removeItem, shortDate, splitStamp, withoutStamp } from "../src/inbox.ts";

const openItems = (note: string) => inboxItems(note).map((i) => i.text);

test("only unchecked items count", () => {
  const note = ["# 受信箱", "", "- [ ] 2026-11-19 10:32 図書館の本", "- [x] done", "* [ ] star bullet", "  - [ ] indented", "- [-] cancelled", "- plain"].join("\r\n");
  assert.deepEqual(openItems(note), ["2026-11-19 10:32 図書館の本", "star bullet", "indented"]);
  assert.deepEqual(openItems(""), []);
});

test("an entry is one dated line", () => {
  const entry = formatEntry(new Date(2026, 10, 19, 9, 5), "  図書館の本を\n返す  ");
  assert.equal(entry, "- [ ] 2026-11-19 09:05 図書館の本を 返す");
});

test("appending adds a header to an empty note and keeps one trailing newline", () => {
  assert.equal(appendEntry("", "- [ ] a", "# 受信箱"), "# 受信箱\n\n- [ ] a\n");
  assert.equal(appendEntry("# 受信箱\n\n- [ ] a\n\n\n", "- [ ] b", "# 受信箱"), "# 受信箱\n\n- [ ] a\n- [ ] b\n");
  assert.equal(appendEntry("# 受信箱", "- [ ] a", "# 受信箱"), "# 受信箱\n- [ ] a\n");
});

test("folderOf splits vault paths", () => {
  assert.equal(folderOf("秘書/受信箱.md"), "秘書");
  assert.equal(folderOf("a/b/c.md"), "a/b");
  assert.equal(folderOf("受信箱.md"), "");
});

test("an item moved elsewhere leaves the note, unless its line changed", () => {
  const note = ["# 受信箱", "", "- [ ] 2026-11-19 10:32 図書館の本", "- [ ] 歯医者に電話"].join("\r\n");
  const [first, second] = inboxItems(note);
  assert.equal(second.text, "歯医者に電話");
  assert.equal(removeItem(note, first)?.content, ["# 受信箱", "", "- [ ] 歯医者に電話"].join("\r\n"));
  assert.equal(removeItem(note.replace("図書館の本", "図書館の本を返す"), first), null);
});

test("the date and time an item was added are left off when it moves", () => {
  assert.equal(withoutStamp("2026-11-19 10:32 図書館の本"), "図書館の本");
  assert.equal(withoutStamp("歯医者に電話"), "歯医者に電話");
});

test("an item dealt with is checked off and stays as a record", () => {
  const note = ["# 受信箱", "- [ ] a", "- [ ] b"].join("\r\n");
  const [, b] = inboxItems(note);
  const next = checkItem(note, b);
  assert.equal(next, ["# 受信箱", "- [ ] a", "- [x] b"].join("\r\n"));
  assert.deepEqual(openItems(next ?? ""), ["a"]);
  assert.equal(checkItem(note.replace("- [ ] b", "- [ ] b!"), b), null);
});

test("editing an item changes its text and keeps when it was added", () => {
  const note = ["# 受信箱", "- [ ] 2026-11-19 10:32 図書館の本", "  * [ ] 歯医者"].join("\r\n");
  const [first, second] = inboxItems(note);
  assert.equal(editItem(note, first, "図書館の本を\n返す"), ["# 受信箱", "- [ ] 2026-11-19 10:32 図書館の本を 返す", "  * [ ] 歯医者"].join("\r\n"));
  assert.equal(editItem(note, second, "歯医者に電話"), ["# 受信箱", "- [ ] 2026-11-19 10:32 図書館の本", "  * [ ] 歯医者に電話"].join("\r\n"));
  assert.equal(editItem(note.replace("図書館の本", "x"), first, "y"), null);
});

test("the panel shows when an item was added in short, apart from its text", () => {
  assert.deepEqual(splitStamp("2026-11-09 9:05 図書館の本", "2026-11-25"), { stamp: "11/9 9:05", text: "図書館の本" });
  assert.deepEqual(splitStamp("2025-12-31 23:59 old", "2026-11-25"), { stamp: "2025/12/31 23:59", text: "old" });
  assert.equal(splitStamp("no stamp here", "2026-11-25"), null);
  assert.equal(shortDate("2026-01-02", "2026-11-25"), "1/2");
  assert.equal(shortDate("2027-01-02", "2026-11-25"), "2027/1/2");
});

const full = [
  "# 受信箱",
  "",
  "- [ ] 2026-11-19 10:32 図書館の本",
  "    金曜まで",
  "    \\- カードは引き出し",
  "    - 🔗 <https://example.com/library>",
  "    - [ ] 電話で確かめる",
  "        - 開館は 9 時",
  "    - 📎 [[receipt.png]]",
  "- [ ] 歯医者に電話",
];

test("an item has the details, links and files under it", () => {
  for (const eol of ["\n", "\r\n"]) {
    const [item, , next] = inboxItems(full.join(eol));
    assert.equal(item.notes, "金曜まで\n- カードは引き出し");
    assert.deepEqual(item.links, ["<https://example.com/library>"]);
    assert.deepEqual(item.attachments.map((a) => a.target), ["receipt.png"]);
    assert.deepEqual([next.text, next.notes, next.links, next.attachments], ["歯医者に電話", "", [], []]);
  }
});

test("the lines under an item leave with it", () => {
  const [item] = inboxItems(full.join("\r\n"));
  const out = removeItem(full.join("\r\n"), item);
  assert.equal(out?.content, ["# 受信箱", "", "- [ ] 歯医者に電話"].join("\r\n"));
  assert.deepEqual(out?.removed, full.slice(2, 9));
});

test("lines under an item that are not its details, links or files are kept for the move", () => {
  const note = full.join("\r\n");
  const [item, , next] = inboxItems(note);
  assert.deepEqual(otherLines(note, item), ["- [ ] 電話で確かめる", "    - 開館は 9 時"]);
  assert.deepEqual(otherLines(note, next), []);
});

test("an item is found at its line, or where it has moved to", () => {
  const note = ["- [ ] same", "- [ ] same", "- [ ] other"].join("\n");
  const [, second, third] = inboxItems(note);
  assert.equal(findItem(note, second)?.line, 1);
  assert.equal(findItem(`# 受信箱\n${note}`, third)?.line, 3);
  assert.equal(findItem("- [x] other", third), null);
});
