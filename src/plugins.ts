import { inputRules, wrappingInputRule, textblockTypeInputRule, InputRule, undoInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, chainCommands, exitCode } from 'prosemirror-commands';
import { undo, redo } from 'prosemirror-history';
import { splitListItem } from 'prosemirror-schema-list';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { findWrapping } from 'prosemirror-transform';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Command } from 'prosemirror-state';
import { schema } from './schema';
import { toggle, indent, outdent } from './commands';

/** Markdown-style shortcuts: "# " heading, "> " quote, "- " / "1. " lists, "[ ] " checklist, "```" code block, "---" rule. */
export function markdownShortcuts(): Plugin {
  const n = schema.nodes;
  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,4})\s$/, n.heading, (match) => ({ level: match[1].length })),
      wrappingInputRule(/^\s*>\s$/, n.blockquote),
      wrappingInputRule(/^\s*([-+*])\s$/, n.bullet_list),
      wrappingInputRule(
        /^(\d+)\.\s$/,
        n.ordered_list,
        (match) => ({ order: +match[1] }),
        (match, node) => node.childCount + node.attrs.order === +match[1]
      ),
      // "[ ] " / "[x] " starts a checklist
      new InputRule(/^\[([ xX]?)\]\s$/, (state, match, start, end) => {
        const tr = state.tr.delete(start, end);
        const range = tr.doc.resolve(start).blockRange();
        const wrapping = range && findWrapping(range, n.task_list);
        if (!range || !wrapping) return null;
        wrapping[wrapping.length - 1] = { type: n.task_item, attrs: { checked: /x/i.test(match[1]) } };
        return tr.wrap(range, wrapping);
      }),
      textblockTypeInputRule(/^```$/, n.code_block),
      new InputRule(/^(?:---|\*\*\*|___)$/, (state, _match, start, end) => {
        const $start = state.doc.resolve(start);
        if ($start.parent.type !== n.paragraph) return null;
        const from = $start.before();
        return state.tr.replaceWith(from, end + 1, [n.horizontal_rule.create(), n.paragraph.create()]);
      })
    ]
  });
}

export function editorKeymap(actions: { link: Command }): Plugin {
  const hardBreak: Command = chainCommands(exitCode, (state, dispatch) => {
    if (dispatch) dispatch(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());
    return true;
  });
  return keymap({
    'Mod-z': undo,
    'Mod-y': redo,
    'Shift-Mod-z': redo,
    Backspace: undoInputRule,
    'Mod-b': toggle('strong'),
    'Mod-i': toggle('em'),
    'Mod-u': toggle('underline'),
    'Mod-Shift-x': toggle('strike'),
    'Mod-,': toggle('subscript'),
    'Mod-.': toggle('superscript'),
    'Mod-e': toggle('code'),
    'Mod-k': actions.link,
    'Shift-Enter': hardBreak,
    'Mod-Enter': hardBreak,
    Enter: chainCommands(splitListItem(schema.nodes.list_item), splitListItem(schema.nodes.task_item, { checked: false })),
    Tab: chainCommands(codeTab, indent),
    'Shift-Tab': outdent
  });
}

/** Tab in a code block inserts two spaces instead of leaving the editor. */
const codeTab: Command = (state, dispatch) => {
  if (!state.selection.$from.parent.type.spec.code) return false;
  if (dispatch) dispatch(state.tr.insertText('  ').scrollIntoView());
  return true;
};

export const baseKeys = (): Plugin => keymap(baseKeymap);

/** Shows the placeholder text while the document is a single empty paragraph. */
export function placeholder(text: string): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const doc = state.doc;
        const first = doc.firstChild;
        if (!text || doc.childCount !== 1 || !first || !first.isTextblock || first.content.size > 0) return null;
        return DecorationSet.create(doc, [
          Decoration.node(0, first.nodeSize, { class: 'wds-placeholder', 'data-placeholder': text })
        ]);
      }
    }
  });
}

/**
 * Upload placeholders: a widget marks where a pasted / dropped file will land while it uploads.
 * Positions are mapped through later edits, so typing during the upload is safe.
 */
export const uploadKey = new PluginKey<DecorationSet>('wds-upload');

type UploadMeta = { add: { id: object; pos: number } } | { remove: { id: object } };

export function uploadPlaceholders(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: uploadKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        set = set.map(tr.mapping, tr.doc);
        const meta = tr.getMeta(uploadKey) as UploadMeta | undefined;
        if (meta && 'add' in meta) {
          const widget = document.createElement('span');
          widget.className = 'wds-upload-placeholder';
          widget.setAttribute('aria-hidden', 'true');
          set = set.add(tr.doc, [Decoration.widget(meta.add.pos, widget, { id: meta.add.id })]);
        } else if (meta && 'remove' in meta) {
          set = set.remove(set.find(undefined, undefined, (spec) => spec.id === meta.remove.id));
        }
        return set;
      }
    },
    props: {
      decorations: (state) => uploadKey.getState(state)
    }
  });
}

export function findUploadPlaceholder(state: EditorState, id: object): number | null {
  const found = uploadKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id);
  return found && found.length ? found[0].from : null;
}
