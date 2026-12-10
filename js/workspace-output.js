export function outputMarkup(samples) {
  return `
    <section class="workspace-card output" aria-labelledby="test-results-heading">
      <header class="output-header">
        <h2 id="test-results-heading">Test results</h2>
        <p id="code-result" role="status"></p>
      </header>
      <div class="output-body">
        <p id="result-stale" class="result-stale" role="status" hidden>Code has changed since this run.</p>
        <pre id="run-error" class="run-error" hidden></pre>
        <div class="sample-bar">
          <div class="sample-picker" role="group" aria-label="Sample cases">
            ${samples.map((_, index) => `<button type="button" data-sample="${index}" aria-pressed="${index === 0}">
              <span class="sample-dot" aria-hidden="true"></span>Sample ${index + 1}
            </button>`).join('')}
          </div>
          <button class="button subtle" id="copy-sample" type="button">Copy input</button>
        </div>
        <p id="copy-status" class="sr-only" role="status"></p>
        <div class="sample-values">
          <div><h3>Input</h3><pre><code id="case-input"></code></pre></div>
          <div><h3>Expected</h3><pre><code id="case-expected"></code></pre></div>
          <div id="returned-value" hidden><h3>Returned</h3><pre><code id="case-returned"></code></pre></div>
        </div>
      </div>
    </section>`;
}

export function mountWorkspaceOutput(root, samples, signal) {
  const summary = root.querySelector('#code-result');
  const stale = root.querySelector('#result-stale');
  const error = root.querySelector('#run-error');
  const copy = root.querySelector('#copy-sample');
  const copyStatus = root.querySelector('#copy-status');
  const input = root.querySelector('#case-input');
  const expected = root.querySelector('#case-expected');
  const returned = root.querySelector('#case-returned');
  const returnedValue = root.querySelector('#returned-value');
  const buttons = [...root.querySelectorAll('[data-sample]')];
  let selected = 0;
  let previous;
  let previousIdle;
  let displayed = {};

  function showSample() {
    const sample = samples[selected];
    const sampleResults = displayed.run?.results?.samples;
    const result = sampleResults?.[selected];
    input.textContent = displayed.usesStdin
      ? JSON.stringify(sample.args) : 'solve(' + sample.args.map(arg => JSON.stringify(arg)).join(', ') + ')';
    expected.textContent = JSON.stringify(sample.expected);
    returnedValue.hidden = !result;
    returned.textContent = result?.output || 'No output';
    returnedValue.dataset.verdict = result?.passed ? 'pass' : 'fail';
    for (const [index, button] of buttons.entries()) {
      const sampleResult = sampleResults?.[index];
      button.setAttribute('aria-pressed', String(index === selected));
      button.dataset.verdict = sampleResult ? sampleResult.passed ? 'pass' : 'fail' : '';
      const status = sampleResult ? sampleResult.passed ? ', passed' : ', failed' : '';
      button.setAttribute('aria-label', `Sample ${index + 1}${status}`);
    }
    copy.textContent = 'Copy input';
  }

  for (const [index, button] of buttons.entries()) {
    button.addEventListener('click', () => {
      selected = index;
      showSample();
    }, { signal });
  }

  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(input.textContent);
      copy.textContent = 'Copied';
      copyStatus.textContent = 'Sample input copied.';
    } catch {
      const selection = window.getSelection();
      const text = document.createRange();
      text.selectNodeContents(input);
      selection.removeAllRanges();
      selection.addRange(text);
      copyStatus.textContent = 'Sample input selected. Use your copy shortcut.';
    }
  }, { signal });

  return function renderOutput({ usesStdin, run, idle, source }) {
    stale.hidden = !run?.source || run.source === source || run.verdict === 'running';
    if (previous === run && previousIdle === idle && displayed.usesStdin === usesStdin) return;
    if (previous !== run) {
      const failure = run?.results?.samples?.findIndex(result => !result.passed);
      if (failure >= 0) selected = failure;
      previous = run;
    }
    previousIdle = idle;
    displayed = { usesStdin, run };
    summary.textContent = run ? [run.label, run.count].filter(Boolean).join(' · ') : idle;
    summary.dataset.verdict = run?.verdict ?? '';
    error.hidden = !run?.error;
    error.textContent = run?.error ?? '';
    showSample();
  };
}
