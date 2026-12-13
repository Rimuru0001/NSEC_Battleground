import { editor, KeyCode, KeyMod } from 'monaco-editor/esm/vs/editor/editor.api.js';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker';
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/esm/vs/editor/contrib/comment/browser/comment.js';
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController.js';
import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/csharp/csharp.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/fsharp/fsharp.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/go/go.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/java/java.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/kotlin/kotlin.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/pascal/pascal.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/perl/perl.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/php/php.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/ruby/ruby.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/rust/rust.contribution.js';
import 'monaco-editor/esm/vs/basic-languages/scala/scala.contribution.js';
import './languages';

(self as Window & { MonacoEnvironment?: { getWorker: () => Worker } }).MonacoEnvironment = {
  getWorker: () => new EditorWorker()
};
const frame = window.frameElement;
const model = editor.createModel('', 'javascript');
const code = editor.create(document.querySelector<HTMLElement>('#monaco-editor')!, {
  model,
  theme: 'vs-dark',
  automaticLayout: true,
  minimap: { enabled: false },
  folding: false,
  tabFocusMode: true,
  scrollBeyondLastLine: false,
  wordWrap: 'off',
  padding: { top: 12, bottom: 12 },
  fontSize: 14,
  ariaLabel: 'Solution code',
  renderWhitespace: 'selection'
});

let replacing = false;
const limit = 60_000;

function signal(name: string) {
  frame?.dispatchEvent(new Event(name));
}

function setTheme(theme: string) {
  document.documentElement.dataset.theme = theme;
  const styles = getComputedStyle(document.documentElement);
  const background = styles.getPropertyValue('--surface-inset').trim();
  editor.defineTheme('arena', {
    base: theme === 'dark' ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [],
    colors: {
      // Monaco expects six-digit token colors, including after CSS minification.
      'editor.background': background.replace(/^#([\da-f])([\da-f])([\da-f])$/i, '#$1$1$2$2$3$3'),
      'editor.foreground': styles.getPropertyValue('--text').trim(),
      'editorLineNumber.foreground': styles.getPropertyValue('--dim').trim(),
      'editor.lineHighlightBackground': styles.getPropertyValue('--surface-raised').trim()
    }
  });
  editor.setTheme('arena');
}

code.onDidChangeModelContent(() => {
  if (replacing) return;
  const value = model.getValue();
  if (value.length > limit) {
    replacing = true;
    model.setValue(value.slice(0, limit));
    replacing = false;
  }
  signal('arena-editor-input');
});
code.addCommand(KeyMod.CtrlCmd | KeyCode.Enter, () => signal('arena-editor-run'));
code.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter, () => signal('arena-editor-submit'));
code.addCommand(KeyMod.Alt | KeyCode.KeyT, () => code.trigger('keyboard', 'type', { text: ' '.repeat(model.getOptions().tabSize) }));

window.addEventListener('keydown', event => {
  if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    event.stopPropagation();
    if (frame) frame.ownerDocument.defaultView?.dispatchEvent(new Event('arena:commands'));
  }
}, true);

frame?.dispatchEvent(new CustomEvent('arena-editor-ready', { detail: {
  getValue: () => model.getValue(),
  setValue(value: string) {
    if (model.getValue() === value) return;
    replacing = true;
    model.setValue(value);
    replacing = false;
  },
  setLanguage(language: string, label: string, tabSize: number) {
    editor.setModelLanguage(model, language === 'python2' ? 'python' : language);
    code.updateOptions({ ariaLabel: label });
    model.updateOptions({ tabSize, insertSpaces: true });
    code.setPosition({ lineNumber: 1, column: 1 });
    code.setScrollPosition({ scrollTop: 0, scrollLeft: 0 });
  },
  setTheme,
  focus: () => code.focus()
} }));
