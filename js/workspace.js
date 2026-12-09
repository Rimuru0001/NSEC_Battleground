import { starter } from './catalog.js';
import { difficulty, escapeHtml as html, icon } from './ui.js';

export function mountWorkspace(root, problem, problems, attempt, service, onAccepted) {
  const attemptId = attempt?.id;
  const progress = service.getProgress(attemptId);
  const startingSource = starter(problem);
  const sample = problem.samples[0];
  const stop = new AbortController();

  root.innerHTML = `
    <nav class="contest-toolbar" aria-label="Challenge navigation">
      <a href="#problems" class="back-link">All problems</a>
      <div class="challenge-nav">${problems.map(item =>
        `<a href="#solve/${item.id}" aria-label="${html(item.letter)}. ${html(item.title)}" ${item.id === problem.id ? 'aria-current="page"' : ''}>${html(item.letter)}</a>`
      ).join('')}</div>
      ${attemptId ? `<button class="button subtle" data-action="finish">${icon('flag')}Finish Contest</button>` : ''}
    </nav>
    ${attemptId ? '<p class="notice" id="switch-usage"></p>' : ''}
    <div class="workspace-grid">
      <article class="workspace-card">
        <p class="eyebrow"><span></span> Problem ${html(problem.letter)}</p>
        <h1 class="problem-title">${html(problem.title)}</h1>
        <div class="statement-meta">${difficulty(problem)}<span>${problem.points} points</span><span>${html(problem.tags.join(' · '))}</span></div>
        <p>${html(problem.description)}</p>
        <div class="statement-section">
          <h2>Function</h2><pre><code>${html(problem.signature)}</code></pre>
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
          <pre><code>${html('solve(' + sample.args.map(arg => JSON.stringify(arg)).join(', ') + ')\n→ ' + JSON.stringify(sample.expected))}</code></pre>
        </div>
      </article>
      <section class="workspace-card editor-card" aria-labelledby="editor-heading">
        <div class="editor-header">
          <h2 id="editor-heading">Code Editor</h2><span class="language">JavaScript</span>
          <button class="button subtle" id="reset-code" type="button" aria-label="Reset code" title="Reset code">${icon('rotate')}</button>
        </div>
        <div class="editor-frame">
          <pre class="line-numbers" aria-hidden="true"></pre>
          <textarea class="editor" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" wrap="off" maxlength="60000" aria-label="JavaScript solution" aria-describedby="editor-help"></textarea>
        </div>
        <div class="editor-actions">
          <p class="draft-state"></p>
          <button class="button secondary" id="run-code">${icon('play')}Run Samples</button>
          <button class="button primary" id="submit-code">${icon('send')}Submit Code</button>
        </div>
        <section class="output" aria-label="Test results">
          <h3>Test Results</h3>
          <div id="code-result" aria-live="polite"><p>${progress?.accepted[problem.id] ? 'This problem has an accepted solution.' : 'Run the samples to check your solution.'}</p></div>
        </section>
      </section>
    </div>
    <p id="editor-help" class="sr-only">Use Tab to move between controls. Press Alt and T to insert two spaces.</p>
  `;

  const editor = root.querySelector('.editor');
  const lines = root.querySelector('.line-numbers');
  const draftState = root.querySelector('.draft-state');
  const resultBox = root.querySelector('#code-result');
  const runButton = root.querySelector('#run-code');
  const submitButton = root.querySelector('#submit-code');
  const resetButton = root.querySelector('#reset-code');
  const switchUsage = root.querySelector('#switch-usage');
  let lastSaved = progress?.drafts[problem.id] ?? startingSource;
  let saveTimer;
  let lineCount = 0;

  editor.value = lastSaved;
  draftState.textContent = progress?.drafts[problem.id] === undefined ? 'Autosave ready' : 'Draft saved';
  refreshLines();
  updateSwitchUsage(attempt);

  function refreshLines() {
    const count = editor.value.split('\n').length;
    if (count !== lineCount) {
      lines.textContent = Array.from({ length: count }, (_, index) => index + 1).join('\n');
      lineCount = count;
    }
    lines.scrollTop = editor.scrollTop;
  }

  function updateSwitchUsage(currentAttempt) {
    if (switchUsage) switchUsage.textContent = `Tab-switch warnings used: ${currentAttempt.tabSwitches} of 2. A third switch submits your contest.`;
  }

  function captureDraft() {
    clearTimeout(saveTimer);
    service.stageDraft(attemptId, problem.id, editor.value);
  }

  async function flush() {
    captureDraft();
    const source = editor.value;
    if (source === lastSaved) {
      if (draftState.textContent === 'Saving draft…') draftState.textContent = 'Draft saved';
      return;
    }
    try {
      const saved = await service.saveDraft({ attemptId, problemId: problem.id, source });
      if (editor.value !== source) return;
      if (saved) {
        lastSaved = source;
        draftState.textContent = attemptId ? 'Saved to account' : service.isPersistent() ? 'Draft saved' : 'Draft held in this page';
      } else {
        draftState.textContent = 'Attempt closed';
      }
    } catch {
      if (editor.value === source) draftState.textContent = 'Draft sync failed · retrying';
      if (!stop.signal.aborted && document.visibilityState === 'visible') saveTimer = setTimeout(flush, 3000);
    }
  }

  function onEdit() {
    refreshLines();
    captureDraft();
    draftState.textContent = 'Saving draft…';
    saveTimer = setTimeout(flush, attemptId ? 1000 : 300);
  }

  editor.addEventListener('input', onEdit);
  editor.addEventListener('scroll', () => { lines.scrollTop = editor.scrollTop; }, { passive: true });
  editor.addEventListener('keydown', event => {
    if (!event.altKey || event.key.toLowerCase() !== 't') return;
    event.preventDefault();
    editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end');
    onEdit();
  });
  resetButton.addEventListener('click', () => {
    if (!window.confirm('Replace your current draft with the starter code?')) return;
    editor.value = startingSource;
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
    runButton.disabled = true;
    submitButton.disabled = true;
    resultBox.innerHTML = '<p>Running tests…</p>';
    try {
      if (submit) {
        const saved = await service.submitCode({ attemptId, problemId: problem.id, source });
        if (!saved) {
          resultBox.innerHTML = '<p>This attempt has closed.</p>';
          return;
        }
        if (attemptId && editor.value === source) {
          lastSaved = source;
          draftState.textContent = 'Submitted to account';
        }
      }
      if (stop.signal.aborted) return;
      const { runChecks } = await import('./judge.js');
      if (stop.signal.aborted) return;
      const results = await runChecks(source, problem.samples, submit ? problem.checks : [], { signal: stop.signal });
      if (stop.signal.aborted) return;
      if (results.error) {
        resultBox.innerHTML = '<p><strong class="fail">Execution error</strong></p><pre>' + html(results.error) + '</pre>';
        return;
      }
      const passed = results.passed === results.total;
      const accepted = submit && passed && service.recordAccepted({ attemptId, problemId: problem.id, source });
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
      runButton.disabled = false;
      submitButton.disabled = false;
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
