export const defaultLanguage = 'javascript';

export const languageChoices = {
  javascript: { name: 'JavaScript', file: 'solution.js' },
  python: { name: 'Python 3', file: 'solution.py' },
  cpp: { name: 'C++', runtime: 'c++', file: 'main.cpp' },
  c: { name: 'C', runtime: 'c', file: 'main.c' },
  csharp: { name: 'C#', runtime: 'csharp.net', file: 'Main.cs' },
  d: { name: 'D', runtime: 'd', file: 'main.d' },
  fsharp: { name: 'F#', runtime: 'fsharp.net', file: 'Main.fs' },
  go: { name: 'Go', runtime: 'go', file: 'main.go' },
  haskell: { name: 'Haskell', runtime: 'haskell', file: 'Main.hs' },
  java: { name: 'Java', runtime: 'java', file: 'Main.java' },
  kotlin: { name: 'Kotlin', runtime: 'kotlin', file: 'Main.kt' },
  ocaml: { name: 'OCaml', runtime: 'ocaml', file: 'main.ml' },
  pascal: { name: 'Pascal', runtime: 'pascal', file: 'main.pas' },
  perl: { name: 'Perl', runtime: 'perl', file: 'main.pl' },
  php: { name: 'PHP', runtime: 'php', file: 'main.php' },
  python2: { name: 'Python 2', syntax: 'python', runtime: 'python2', file: 'main.py' },
  ruby: { name: 'Ruby', runtime: 'ruby', file: 'main.rb' },
  rust: { name: 'Rust', runtime: 'rust', file: 'main.rs' },
  scala: { name: 'Scala', runtime: 'scala', file: 'Main.scala' }
};

export function draftLanguage(state, problemId) {
  return state?.draftLanguages?.[problemId] ?? defaultLanguage;
}

export function draftSource(state, problemId, language) {
  return language === draftLanguage(state, problemId)
    ? state?.drafts?.[problemId]
    : state?.alternateDrafts?.[problemId]?.[language];
}

export function updateDraft(state, { problemId, language, source }, makeLatest = true) {
  const previousLanguage = draftLanguage(state, problemId);
  if (makeLatest) {
    if (language !== previousLanguage) {
      const alternates = state.alternateDrafts ??= {};
      const drafts = alternates[problemId] ??= {};
      if (Object.hasOwn(state.drafts, problemId)) drafts[previousLanguage] = state.drafts[problemId];
      delete drafts[language];
    }
    (state.draftLanguages ??= {})[problemId] = language;
    state.drafts[problemId] = source;
  } else {
    const alternates = state.alternateDrafts ??= {};
    (alternates[problemId] ??= {})[language] = source;
  }
}
