// Which notes the link finder searches, written exactly as a .gitignore file: each line names notes
// to leave out by their path in the vault, and a line starting with ! brings back what an earlier
// line left out. Pure module, unit-testable.
import ignore from "ignore";

/** Whether a note, by its path in the vault (folder/note.md), is searched under the lines given. */
export function noteFilter(text: string): (path: string) => boolean {
  const rules = ignore().add(text);
  return (path) => {
    try {
      return !rules.ignores(path);
    } catch {
      // Only a path that is not relative throws; a vault path never is, so search it.
      return true;
    }
  };
}
