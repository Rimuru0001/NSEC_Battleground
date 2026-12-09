import { starter } from './catalog.js';
import { draftLanguage, draftSource, languageChoices } from './languages.js';
import { mountEditorHighlight } from './editor-highlight.js';
import { requestJson } from './service.js';
import { difficulty, escapeHtml as html, icon } from './ui.js';

const entryPoints = {
  java: ' Use class Main with a static main method.',
  kotlin: ' Use a top-level main function.',
  scala: ' Use object Main with a main method.'
};

export function mountWorkspace(root, problem, problems, attempt, service, onAccepted) {
  const attemptId = attempt?.id;
  const progress = service.getProgress(attemptId);
  const sample = problem.samples[0];
  const stop = new AbortController();

  root.innerHTML = `
    <nav class="contest-toolbar" aria-label="Challenge navigation">
      <a href="#problems" class="back-link"><span aria-hidden="true">←</span> All problems</a>
      <div class="challenge-nav">${problems.map(item =>
        `<a href="#solve/${item.id}" aria-label="${html(item.letter)}. ${html(item.title)}" ${item.id === problem.id ? 'aria-current="page"' : ''}>${html(item.letter)}</a>`
      ).join('')}</div>
      ${attemptId ? `<button class="button subtle" data-action="finish">${icon('flag')}Finish Contest</button>` : ''}
    </nav>
    ${attemptId ? '<p class="notice" id="switch-usage"></p>' : ''}
    <div class="workspace-grid">
      <article class="workspace-card statement-card" tabindex="0" aria-labelledby="problem-title">
        <p class="eyebrow">Problem ${html(problem.letter)}</p>
        <h1 id="problem-title" class="problem-title">${html(problem.title)}</h1>
        <div class="statement-meta">${difficulty(problem)}<span>${problem.points} points</span><span>${html(problem.tags.join(' · '))}</span></div>
        <p>${html(problem.description)}</p>
        <div class="statement-section">
          <h2 id="solution-format-heading">Function</h2>
          <pre id="solution-signature"><code>${html(problem.signature)}</code></pre>
          <p id="stdin-instructions" hidden>Read one JSON array of arguments from standard input. Print the answer as a JSON number or boolean.</p>
        </div>
        <div class="statement-section">
          <h2>Input</h2><p>${html(problem.input)}</p>
        </div>
        <div class="statement-section">
          <h2>Output</h2><p>${html(problem.output)}</p>
        </div>
        <div class="statement-section">
          <h2>Constraints</h2><p>${html(problem.constraints)}</p>
        </div>
        <div class="statement-section">
          <h2>Sample</h2>
          <pre><code id="solution-sample"></code></pre>
        </div>
      </article>
      <section class="workspace-card editor-card" aria-labelledby="editor-heading">
        <div class="editor-header">
          <h2 id="editor-heading">${icon('code')} Code Editor</h2>
          <label for="editor-language" class="sr-only">Programming language</label>
          <select id="editor-language" class="catalog-select language-picker">
            ${Object.entries(languageChoices).map(([id, choice]) => `<option value="${id}">${choice.name}</option>`).join('')}
          </select>
          <button class="button subtle" id="reset-code" type="button" aria-label="Reset code" title="Reset code">${icon('rotate')}</button>
        </div>
        <div class="editor-frame">
          <pre class="line-numbers" aria-hidden="true"></pre>
          <div class="editor-input">
            <pre class="editor-highlight" aria-hidden="true"><code></code></pre>
            <textarea class="editor" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" wrap="off" maxlength="60000" aria-label="JavaScript solution" aria-describedby="editor-help"></textarea>
          </div>
        </div>
        <div class="editor-actions">
          <p class="draft-state"></p>
          <button class="button secondary" id="run-code">${icon('play')}Run Samples</button>
          <button class="button primary" id="submit-code">${icon('send')}Submit Code</button>
        </div>
        <section class="output" aria-label="Test results">
          <h3>Test Results</h3>
          <div id="code-result" aria-live="polite"></div>
        </section>
      </section>
    </div>
    <p id="editor-help" class="sr-only">Use Tab to move between controls. Press Alt and T to insert two spaces.</p>
  `;

  const editor = root.querySelector('.editor');
  const picker = root.querySelector('#editor-language');
  const lines = root.querySelector('.line-numbers');
  const draftState = root.querySelector('.draft-state');
  const resultBox = root.querySelector('#code-result');
  const runButton = root.querySelector('#run-code');
  const submitButton = root.querySelector('#submit-code');
  const resetButton = root.querySelector('#reset-code');
  const switchUsage = root.querySelector('#switch-usage');
  let language = draftLanguage(progress, problem.id);
  const savedSources = new Map();
  let evaluating = false;
  let saveTimer;
  let lineCount = 0;
  const available = new Set(['javascript', 'python']);
  const highlight = mountEditorHighlight(editor, root.querySelector('.editor-highlight'),
    () => languageChoices[language].syntax ?? language, stop.signal);

  picker.value = language;
  loadLanguage();
  updateSwitchUsage(attempt);
  void requestJson('/api/runner', { signal: stop.signal }).then(({ languages }) => {
    for (const option of languages) available.add(option);
    refreshActions();
    if (languageChoices[language].runtime && available.has(language)) showReady();
  }).catch(() => {
    // Browser-based languages stay available during compiler outages.
  });

  function showReady() {
    resultBox.textContent = !available.has(language)
      ? languageChoices[language].name + ' compiler is unavailable. You can edit and save your draft.'
      : service.getProgress(attemptId)?.accepted[problem.id] ? 'This problem has an accepted solution.'
      : 'Run the samples to check your solution.';
  }

  function refreshActions() {
    picker.disabled = evaluating;
    runButton.disabled = evaluating || !available.has(language);
    submitButton.disabled = evaluating || !available.has(language);
  }

  function loadLanguage() {
    const source = draftSource(service.getProgress(attemptId), problem.id, language);
    editor.value = source ?? starter(problem, language);
    if (!savedSources.has(language)) savedSources.set(language, editor.value);
    editor.setAttribute('aria-label', languageChoices[language].name + ' solution');
    editor.scrollTop = 0;
    editor.scrollLeft = 0;
    refreshLines();
    draftState.textContent = source === undefined ? 'Autosave ready' : 'Draft saved';
    const usesStdin = Boolean(languageChoices[language].runtime);
    root.querySelector('#solution-format-heading').textContent = usesStdin ? 'Program input and output' : 'Function';
    root.querySelector('#solution-signature').hidden = usesStdin;
    const instructions = root.querySelector('#stdin-instructions');
    instructions.hidden = !usesStdin;
    instructions.textContent = 'Read one JSON array of arguments from standard input. Print the answer as a JSON number or boolean.' +
      (entryPoints[language] ?? '');
    root.querySelector('#solution-sample').textContent = usesStdin
      ? 'Input\n' + JSON.stringify(sample.args) + '\n\nOutput\n' + JSON.stringify(sample.expected)
      : 'solve(' + sample.args.map(arg => JSON.stringify(arg)).join(', ') + ')\n→ ' + JSON.stringify(sample.expected);
    refreshActions();
    showReady();
  }

  function refreshLines() {
    const count = editor.value.split('\n').length;
    if (count !== lineCount) {
      lines.textContent = Array.from({ length: count }, (_, index) => index + 1).join('\n');
      lineCount = count;
    }
    lines.scrollTop = editor.scrollTop;
    highlight();
  }

  function updateSwitchUsage(currentAttempt) {
    if (switchUsage) switchUsage.textContent = `Tab-switch warnings used: ${currentAttempt.tabSwitches} of 2. A third switch submits your contest.`;
  }

  function captureDraft() {
    clearTimeout(saveTimer);
    if (editor.value !== savedSources.get(language)) service.stageDraft(attemptId, problem.id, editor.value, language);
  }

  async function flush() {
    captureDraft();
    const source = editor.value;
    const savedLanguage = language;
    if (source === savedSources.get(language)) {
      if (draftState.textContent === 'Saving draft…') draftState.textContent = 'Draft saved';
      return;
    }
    try {
      const saved = await service.saveDraft({ attemptId, problemId: problem.id, source, language: savedLanguage });
      if (saved) savedSources.set(savedLanguage, source);
      if (language !== savedLanguage || editor.value !== source) return;
      if (saved) {
        draftState.textContent = attemptId ? 'Saved to account' : service.isPersistent() ? 'Draft saved' : 'Draft held in this page';
      } else {
        draftState.textContent = 'Attempt closed';
      }
    } catch {
      if (language === savedLanguage && editor.value === source) {
        draftState.textContent = 'Draft sync failed · retrying';
        if (!stop.signal.aborted && document.visibilityState === 'visible') saveTimer = setTimeout(flush, 3000);
      }
    }
  }

  function onEdit() {
    refreshLines();
    captureDraft();
    draftState.textContent = 'Saving draft…';
    saveTimer = setTimeout(flush, attemptId ? 1000 : 300);
  }

  editor.addEventListener('input', onEdit);
  picker.addEventListener('change', () => {
    void flush();
    language = picker.value;
    loadLanguage();
  });
  editor.addEventListener('scroll', () => { lines.scrollTop = editor.scrollTop; }, { passive: true });
  editor.addEventListener('keydown', event => {
    if (!event.altKey || event.key.toLowerCase() !== 't') return;
    event.preventDefault();
    editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end');
    onEdit();
  });
  resetButton.addEventListener('click', () => {
    if (!window.confirm('Replace your current draft with the starter code?')) return;
    editor.value = starter(problem, language);
    refreshLines();
    void flush();
    editor.focus();
  });

  async function evaluate(submit) {
    if (submit) captureDraft();
    else void flush();
    const source = editor.value;
    if (!source.trim()) {
      resultBox.textContent = 'Enter a solution first.';
      return;
    }
    evaluating = true;
    refreshActions();
    resultBox.innerHTML = '<p>Running tests…</p>';
    try {
      if (submit) {
        const saved = await service.submitCode({ attemptId, problemId: problem.id, source, language });
        if (!saved) {
          resultBox.innerHTML = '<p>This attempt has closed.</p>';
          return;
        }
        if (attemptId && editor.value === source) {
          savedSources.set(language, source);
          draftState.textContent = 'Submitted to account';
        }
      }
      if (stop.signal.aborted) return;
      const { runChecks } = await import('./judge.js');
      if (stop.signal.aborted) return;
      const results = await runChecks(source, problem.samples, submit ? problem.checks : [], {
        signal: stop.signal, language, problemId: problem.id, attemptId, eventId: attempt?.contestId, submit
      });
      if (stop.signal.aborted) return;
      if (results.error) {
        resultBox.innerHTML = '<p><strong class="fail">Execution error</strong></p><pre>' + html(results.error) + '</pre>';
        return;
      }
      const passed = results.passed === results.total;
      const accepted = submit && passed && service.recordAccepted({ attemptId, problemId: problem.id, source, language });
      let label = passed ? 'All samples passed' : 'Some tests failed';
      if (submit && passed) label = accepted ? 'Accepted' : 'Attempt closed';
      else if (submit && attemptId) label = 'Submitted · Some tests failed';
      resultBox.innerHTML = `
        <p><strong class="${passed ? 'pass' : 'fail'}">${label}</strong> · ${results.passed}/${results.total} tests passed</p>
        ${results.samples.map((result, i) => `
          <details><summary>Sample ${i + 1} · ${result.passed ? 'Passed' : 'Failed'}</summary>
            <pre>Expected: ${html(JSON.stringify(problem.samples[i].expected))}\nReturned: ${html(result.output)}</pre>
          </details>`).join('')}
      `;
      if (accepted) onAccepted(problem);
    } catch (error) {
      if (!stop.signal.aborted) resultBox.innerHTML = '<p>' + html(error.message || 'Could not finish the request. Try again.') + '</p>';
    } finally {
      evaluating = false;
      refreshActions();
    }
  }

  runButton.addEventListener('click', () => evaluate(false));
  submitButton.addEventListener('click', () => evaluate(true));

  return {
    flush,
    captureDraft,
    updateSwitchUsage,
    destroy() {
      stop.abort();
      void flush();
    }
  };
}
