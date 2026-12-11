import { starter } from './catalog.js';
import { draftLanguage, draftSource, languageChoices } from './languages.js';
import { requestJson } from './service.js';
import { difficulty, escapeHtml as html, icon, safeExternalUrl } from './ui.js';
import { mountWorkspaceOutput, outputMarkup } from './workspace-output.js';

const entryPoints = {
  java: ' Use class Main with a static main method.',
  kotlin: ' Use a top-level main function.',
  scala: ' Use object Main with a main method.'
};

function languageOptions(server) {
  return Object.entries(languageChoices).filter(([, choice]) => Boolean(choice.runtime) === server)
    .map(([id, choice]) => `<option value="${id}">${choice.name}</option>`).join('');
}

export function mountWorkspace(root, problem, problems, attempt, service, onAccepted) {
  const attemptId = attempt?.id;
  const sourceUrl = safeExternalUrl(problem.source?.url);
  const progress = service.getProgress(attemptId);
  const stop = new AbortController();

  root.innerHTML = `
    <nav class="contest-toolbar" aria-label="Challenge navigation">
      <a href="#problems" class="back-link"><span aria-hidden="true">←</span> All problems</a>
      <div class="challenge-nav">${problems.map(item =>
        `<a href="#solve/${html(encodeURIComponent(item.id))}" aria-label="${html(item.letter)}. ${html(item.title)}" ${item.id === problem.id ? 'aria-current="page"' : ''}>${html(item.letter)}</a>`
      ).join('')}</div>
      ${attemptId ? `<button class="button subtle" data-action="finish">${icon('flag')}Finish Contest</button>` : ''}
    </nav>
    ${attemptId ? '<p class="notice" id="switch-usage"></p>' : ''}
    <div class="workspace-panes" role="group" aria-label="Workspace panels">
      <button type="button" data-pane="problem" aria-controls="problem-pane" aria-pressed="true">${icon('layers')}Problem</button>
      <button type="button" data-pane="editor" aria-controls="editor-pane" aria-pressed="false">${icon('code')}Editor</button>
    </div>
    <div class="workspace-grid" data-pane="problem">
      <article id="problem-pane" class="workspace-card statement-card" aria-labelledby="problem-title">
        <header class="statement-header">${icon('layers')}<span>Problem ${html(problem.letter)}</span></header>
        <div class="statement-body" tabindex="0" role="region" aria-label="Problem statement">
          <h1 id="problem-title" class="problem-title">${html(problem.title)}</h1>
          <div class="statement-meta">${difficulty(problem)}<span>${problem.points} points</span></div>
          <p class="problem-description">${html(problem.description)}</p>
          <div class="statement-section solution-format">
            <h2 id="solution-format-heading">Function</h2>
            <pre id="solution-signature"><code>${html(problem.signature)}</code></pre>
            <p id="stdin-instructions" hidden></p>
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
          ${problem.tags.length ? `<ul class="statement-tags" aria-label="Topics">${problem.tags.map(tag => `<li>${html(tag)}</li>`).join('')}</ul>` : ''}
          ${sourceUrl ? `<p class="statement-credit">Adapted from <a class="challenge-link" href="${html(sourceUrl)}" target="_blank" rel="noopener noreferrer">${html(problem.source.name)}</a>
            ${problem.source.name === 'Exercism' ? '· <a class="challenge-link" href="/assets/exercism-license.txt" target="_blank" rel="noopener noreferrer">MIT license</a>' : ''}</p>` : ''}
        </div>
      </article>
      <div class="workspace-main" id="editor-pane">
        <section class="workspace-card editor-card" aria-labelledby="editor-heading">
          <header class="editor-header">
            <h2 id="editor-heading">${icon('code')} Editor</h2>
            <div class="editor-tools">
              <label for="editor-language" class="sr-only">Programming language</label>
              <select id="editor-language" class="catalog-select language-picker" aria-describedby="editor-runtime">
                <optgroup label="Browser runtimes">${languageOptions(false)}</optgroup>
                <optgroup label="Server runtimes">${languageOptions(true)}</optgroup>
              </select>
              <button class="button subtle" id="reset-code" type="button" aria-label="Reset starter code" title="Reset starter code">${icon('rotate')}</button>
            </div>
          </header>
          <div class="editor-filebar">
            <span id="editor-file" class="editor-filename"></span>
            <div class="editor-runtime-state">
              <span id="editor-runtime" role="status"></span>
              <button class="button subtle" id="retry-runtime" type="button" hidden>Retry</button>
            </div>
          </div>
          <div class="editor-frame">
            <textarea class="editor" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" wrap="off" maxlength="60000" aria-label="JavaScript solution" aria-describedby="editor-help"></textarea>
            <iframe class="monaco-frame" title="Code editor" src="/editor.html" aria-describedby="editor-help" hidden></iframe>
          </div>
          <div class="editor-actions">
            <p class="draft-state" role="status"></p>
            <div class="editor-run-actions">
              <button class="button secondary" id="run-code" type="button" aria-keyshortcuts="Control+Enter Meta+Enter" title="Run samples (Ctrl or Command + Enter)">${icon('play')}Run samples</button>
              <button class="button primary" id="submit-code" type="button" aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter" title="Submit (Ctrl or Command + Shift + Enter)">${icon('send')}Submit</button>
            </div>
          </div>
        </section>
        ${outputMarkup(problem.samples)}
      </div>
    </div>
    <p id="editor-help" class="sr-only">Use Tab to move between controls and Alt and T to indent. Press Control or Command and Enter to run samples. Add Shift to submit.</p>
  `;

  const textarea = root.querySelector('.editor');
  const frame = root.querySelector('.monaco-frame');
  let monaco;
  const getCode = () => monaco ? monaco.getValue() : textarea.value;
  const setCode = value => {
    textarea.value = value;
    monaco?.setValue(value);
  };
  const focusEditor = () => monaco ? monaco.focus() : textarea.focus();
  const picker = root.querySelector('#editor-language');
  const draftState = root.querySelector('.draft-state');
  const runtime = root.querySelector('#editor-runtime');
  const retry = root.querySelector('#retry-runtime');
  const runButton = root.querySelector('#run-code');
  const submitButton = root.querySelector('#submit-code');
  const resetButton = root.querySelector('#reset-code');
  const switchUsage = root.querySelector('#switch-usage');
  const savedLanguage = draftLanguage(progress, problem.id);
  const hasDraft = Object.hasOwn(languageChoices, savedLanguage) && draftSource(progress, problem.id, savedLanguage) !== undefined;
  let language = hasDraft ? savedLanguage : service.getLanguagePreference();
  const savedSources = new Map();
  const runs = new Map();
  let evaluating = false;
  let saveTimer;
  let runtimeCheck = 'pending';
  const available = new Set(['javascript', 'python']);
  const renderOutput = mountWorkspaceOutput(root, problem.samples, stop.signal);
  const theme = new MutationObserver(() => monaco?.setTheme(document.documentElement.dataset.theme));
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function updateEditorLanguage() {
    const label = languageChoices[language].name + ' solution';
    textarea.setAttribute('aria-label', label);
    monaco?.setLanguage(language, label, language === 'javascript' ? 2 : 4);
  }

  frame.addEventListener('arena-editor-ready', event => {
    if (stop.signal.aborted) return;
    const value = textarea.value;
    const focused = document.activeElement === textarea;
    monaco = event.detail;
    setCode(value);
    updateEditorLanguage();
    monaco.setTheme(document.documentElement.dataset.theme);
    textarea.hidden = true;
    frame.hidden = false;
    if (focused) focusEditor();
  }, { signal: stop.signal });
  frame.addEventListener('arena-editor-input', onEdit, { signal: stop.signal });
  frame.addEventListener('arena-editor-run', () => void evaluate(false), { signal: stop.signal });
  frame.addEventListener('arena-editor-submit', () => void evaluate(true), { signal: stop.signal });

  picker.value = language;
  loadLanguage();
  updateSwitchUsage(attempt);
  void checkRuntimes();

  async function checkRuntimes() {
    runtimeCheck = 'pending';
    refreshActions();
    try {
      const { languages } = await requestJson('/api/runner', { signal: stop.signal });
      for (const option of languages) available.add(option);
      runtimeCheck = 'ready';
    } catch {
      runtimeCheck = 'error';
    }
    if (!stop.signal.aborted) {
      refreshActions();
      showRun();
    }
  }

  function showRun() {
    const run = runs.get(language);
    const accepted = !run && service.getProgress(attemptId)?.accepted?.[problem.id];
    const acceptedHere = accepted && (accepted.language ?? 'javascript') === language;
    renderOutput({
      source: getCode(), usesStdin: Boolean(languageChoices[language].runtime), run,
      idle: !available.has(language) ? 'Sample inputs and expected answers' : acceptedHere ? 'Accepted solution saved' : 'Ready to run'
    });
  }

  function refreshActions() {
    const server = Boolean(languageChoices[language].runtime);
    const ready = available.has(language);
    runtime.textContent = ready ? (server ? 'Server runtime ready' : 'Browser runtime')
      : runtimeCheck === 'pending' ? 'Checking server runtime…' : 'Server runtime unavailable';
    runtime.dataset.status = ready ? 'ready' : runtimeCheck === 'pending' ? 'pending' : 'error';
    retry.hidden = !server || ready || runtimeCheck !== 'error';
    picker.disabled = evaluating;
    runButton.disabled = evaluating || !ready;
    submitButton.disabled = evaluating || !ready;
  }

  function loadLanguage() {
    const source = draftSource(service.getProgress(attemptId), problem.id, language);
    setCode(source ?? starter(problem, language));
    if (!savedSources.has(language)) savedSources.set(language, getCode());
    updateEditorLanguage();
    textarea.scrollTop = 0;
    textarea.scrollLeft = 0;
    draftState.textContent = source === undefined ? 'Autosave ready' : 'Draft saved';
    root.querySelector('#editor-file').textContent = languageChoices[language].file;
    const usesStdin = Boolean(languageChoices[language].runtime);
    root.querySelector('#solution-format-heading').textContent = usesStdin ? 'Program input and output' : 'Function';
    root.querySelector('#solution-signature').hidden = usesStdin;
    const instructions = root.querySelector('#stdin-instructions');
    instructions.hidden = !usesStdin;
    instructions.textContent = 'Read one JSON array of arguments from standard input. Print the answer as a JSON number or boolean.' +
      (entryPoints[language] ?? '');
    refreshActions();
    showRun();
  }

  function updateSwitchUsage(currentAttempt) {
    if (switchUsage) switchUsage.textContent = `Tab-switch warnings used: ${currentAttempt.tabSwitches} of 2. A third switch submits your contest.`;
  }

  function captureDraft() {
    clearTimeout(saveTimer);
    if (getCode() !== savedSources.get(language)) service.stageDraft(attemptId, problem.id, getCode(), language);
  }

  async function flush() {
    captureDraft();
    const source = getCode();
    const savedLanguage = language;
    if (source === savedSources.get(language)) {
      if (draftState.textContent === 'Saving draft…') draftState.textContent = 'Draft saved';
      return;
    }
    try {
      const saved = await service.saveDraft({ attemptId, problemId: problem.id, source, language: savedLanguage });
      if (saved) savedSources.set(savedLanguage, source);
      if (language !== savedLanguage || getCode() !== source) return;
      if (saved) {
        draftState.textContent = attemptId ? 'Saved to account' : service.isPersistent() ? 'Draft saved' : 'Draft held in this page';
      } else {
        draftState.textContent = 'Attempt closed';
      }
    } catch {
      if (language === savedLanguage && getCode() === source) {
        draftState.textContent = 'Draft sync failed · retrying';
        if (!stop.signal.aborted && document.visibilityState === 'visible') saveTimer = setTimeout(flush, 3000);
      }
    }
  }

  function onEdit() {
    if (runs.has(language)) showRun();
    captureDraft();
    draftState.textContent = 'Saving draft…';
    saveTimer = setTimeout(flush, attemptId ? 1000 : 300);
  }

  textarea.addEventListener('input', onEdit);
  picker.addEventListener('change', () => {
    void flush();
    language = picker.value;
    service.setLanguagePreference(language);
    loadLanguage();
  });
  retry.addEventListener('click', checkRuntimes);
  const panes = root.querySelectorAll('.workspace-panes button');
  for (const button of panes) {
    button.addEventListener('click', () => {
      root.querySelector('.workspace-grid').dataset.pane = button.dataset.pane;
      for (const pane of panes) pane.setAttribute('aria-pressed', String(pane === button));
    });
  }
  textarea.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void evaluate(event.shiftKey);
      return;
    }
    if (!event.altKey || event.key.toLowerCase() !== 't') return;
    event.preventDefault();
    textarea.setRangeText(language === 'javascript' ? '  ' : '    ', textarea.selectionStart, textarea.selectionEnd, 'end');
    onEdit();
  });
  resetButton.addEventListener('click', () => {
    if (!window.confirm('Replace your current draft with the starter code?')) return;
    setCode(starter(problem, language));
    showRun();
    void flush();
    focusEditor();
  });

  async function evaluate(submit) {
    if (evaluating || !available.has(language)) return;
    if (submit && attemptId) captureDraft();
    else void flush();
    const source = getCode();
    function setRun(result) {
      runs.set(language, { source, ...result });
      showRun();
    }
    if (!source.trim()) {
      setRun({ label: 'Enter a solution first', verdict: 'fail' });
      return;
    }
    evaluating = true;
    refreshActions();
    setRun({ label: submit ? 'Running all tests…' : 'Running samples…', verdict: 'running' });
    try {
      if (submit) {
        const saved = await service.submitCode({ attemptId, problemId: problem.id, source, language });
        if (stop.signal.aborted) return;
        if (!saved) {
          setRun({ label: 'Attempt closed', verdict: 'fail' });
          return;
        }
        if (attemptId && getCode() === source) {
          savedSources.set(language, source);
          draftState.textContent = 'Submitted to account';
        }
      }
      if (stop.signal.aborted) return;
      let results;
      let accepted = false;
      if (submit && attemptId) {
        const grade = await service.gradeCode({ attemptId, problemId: problem.id, signal: stop.signal });
        results = grade.judgment;
        const acceptedSolution = grade.attempt?.accepted[problem.id];
        accepted = Boolean(results && results.passed === results.total && acceptedSolution?.source === source &&
          acceptedSolution.language === language);
        if (!results) throw new Error('The contest judge did not return a verdict. Try submitting again.');
      } else {
        const { runChecks } = await import('./judge.js');
        if (stop.signal.aborted) return;
        results = await runChecks(source, problem.samples, submit ? problem.checks : [], {
          signal: stop.signal, language, problemId: problem.id, eventId: attempt?.contestId, attemptId, submit,
          server: submit && !Array.isArray(problem.checks)
        });
      }
      if (stop.signal.aborted) return;
      if (results.error) {
        setRun({ label: 'Execution error', verdict: 'fail', error: results.error });
        return;
      }
      const passed = results.passed === results.total;
      if (submit && !attemptId && passed) {
        service.recordPracticeAccepted({ problemId: problem.id, source, language });
        accepted = true;
      }
      let label = passed ? 'All samples passed' : 'Some tests failed';
      if (submit && passed) label = accepted ? 'Accepted' : 'Attempt closed';
      else if (submit && attemptId) label = 'Submitted · Some tests failed';
      setRun({
        label, results, count: `${results.passed}/${results.total} tests passed`,
        verdict: passed && (!submit || accepted) ? 'pass' : 'fail'
      });
      if (accepted) onAccepted(problem);
    } catch (error) {
      if (!stop.signal.aborted) setRun({ label: 'Run failed', verdict: 'fail', error: error.message || 'Could not finish the request. Try again.' });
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
      void flush();
      theme.disconnect();
      stop.abort();
    }
  };
}
