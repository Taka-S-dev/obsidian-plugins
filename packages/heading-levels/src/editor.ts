// The editor: each line gets a class for how deep it sits under the headings above it.
import { RangeSetBuilder, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { depthClass, depthsOf, findHeadings, MAX_DEPTH } from "./levels.ts";

interface Depths {
  /** By 0-based line number. */
  depths: number[];
  decorations: DecorationSet;
}

const CLASSES = Array.from({ length: MAX_DEPTH }, (_, i) => depthClass(i + 1)!);

function compute(state: EditorState, fromTop: boolean): Depths {
  const doc = state.doc;
  const depths = depthsOf(findHeadings(doc.toString()), doc.lines, fromTop);
  const builder = new RangeSetBuilder<Decoration>();
  for (let n = 0; n < depths.length; n++) {
    const cls = depthClass(depths[n]);
    if (cls) {
      const from = doc.line(n + 1).from;
      builder.add(from, from, Decoration.line({ class: cls }));
    }
  }
  return { depths, decorations: builder.finish() };
}

/**
 * The line classes, worked out again whenever the text changes, and, as a view plugin, the same
 * classes on the blocks the editor draws in place of text (tables, callouts, embeds), which are
 * not lines and take no line decorations.
 */
export function indentExtension(fromTop: boolean): Extension {
  const field = StateField.define<Depths>({
    create: (state) => compute(state, fromTop),
    update: (value, tr) => (tr.docChanged ? compute(tr.state, fromTop) : value),
    provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
  });

  const blocks = ViewPlugin.fromClass(
    class {
      constructor(view: EditorView) {
        this.schedule(view);
      }

      update(u: ViewUpdate): void {
        if (u.docChanged || u.viewportChanged || u.geometryChanged) this.schedule(u.view);
      }

      private schedule(view: EditorView): void {
        view.requestMeasure({
          key: this,
          read: () => null,
          write: () => {
            const { depths } = view.state.field(field);
            for (const el of Array.from(view.contentDOM.children)) {
              if (!(el instanceof HTMLElement) || el.classList.contains("cm-line")) continue;
              let line: number;
              try {
                line = view.state.doc.lineAt(view.posAtDOM(el)).number - 1;
              } catch {
                continue;
              }
              const cls = depthClass(depths[line] ?? 0);
              for (const c of CLASSES) if (c !== cls) el.classList.remove(c);
              if (cls) el.classList.add(cls);
            }
          },
        });
      }
    },
  );

  return [field, blocks];
}
