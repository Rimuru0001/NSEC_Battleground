import { languages } from 'monaco-editor/esm/vs/editor/editor.api.js';

const extras = [
  { id: 'd', keywords: ['auto', 'bool', 'class', 'foreach', 'if', 'import', 'int', 'return', 'struct', 'void'], comment: /\/\/.*$/, open: /\/\*/, close: /\*\// },
  { id: 'haskell', keywords: ['case', 'class', 'data', 'deriving', 'do', 'if', 'import', 'let', 'module', 'of', 'then', 'where'], comment: /--.*$/, open: /\{-/, close: /-\}/ },
  { id: 'ocaml', keywords: ['and', 'begin', 'else', 'end', 'fun', 'if', 'in', 'let', 'match', 'module', 'rec', 'then', 'type', 'with'], comment: /$^/, open: /\(\*/, close: /\*\)/ }
];

for (const { id, keywords, comment, open, close } of extras) {
  languages.register({ id });
  languages.setMonarchTokensProvider(id, {
    keywords,
    tokenizer: {
      root: [
        [comment, 'comment'],
        [open, 'comment', '@comment'],
        [/"(?:[^"\\]|\\.)*"/, 'string'],
        [/\b\d+(?:\.\d+)?\b/, 'number'],
        [/[A-Za-z_][\w']*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }]
      ],
      comment: [[close, 'comment', '@pop'], [open, 'comment', '@push'], [/./, 'comment']]
    }
  });
}
