const limit = 24_000;

export function stdinTestMarkup(examples = [], functionMode = false) {
  return `
    <section class="workspace-card output" aria-labelledby="test-results-heading">
      <header class="output-header">
        <h2 id="test-results-heading">${examples.length ? 'Test cases' : 'Custom test'}</h2>
        <p id="code-result" role="status"></p>
      </header>
      <div class="output-body stdin-test">
        ${examples.length ? `<div class="sample-picker" role="group" aria-label="Codeforces examples">
          ${examples.map((_, index) => `<button type="button" data-stdin-example="${index}" aria-pressed="false">Sample ${index + 1}</button>`).join('')}
        </div>` : ''}
        ${functionMode ? '<label>Function or method name<input id="custom-test-method" maxlength="80" spellcheck="false" value="solve"></label>' : ''}
        <label>${functionMode ? 'Arguments (JSON array)' : 'Input'}<textarea id="custom-test-input" rows="5" maxlength="${limit}" spellcheck="false"></textarea></label>
        <label>${functionMode ? 'Expected result (optional JSON)' : 'Expected output (optional)'}<textarea id="custom-test-expected" rows="3" maxlength="${limit}" spellcheck="false"></textarea></label>
        ${functionMode ? '' : `<label>Output comparison<select id="custom-test-comparison">
          <option value="tokens">Ignore whitespace</option>
          <option value="exact">Match whitespace</option>
        </select></label>`}
        <p id="result-stale" class="result-stale" role="status" hidden>Code or test data has changed since this run.</p>
        <pre id="run-error" class="run-error" hidden></pre>
        <div class="sample-values" id="stdout-result" hidden>
          <div><h3>Actual output</h3><pre><code id="custom-test-output"></code></pre></div>
        </div>
      </div>
    </section>`;
}

export function mountStdinTest(root, signal, { examples = [], saved, save } = {}) {
  const input = root.querySelector('#custom-test-input');
  const expectedOutput = root.querySelector('#custom-test-expected');
  const method = root.querySelector('#custom-test-method');
  const comparison = root.querySelector('#custom-test-comparison');
  const summary = root.querySelector('#code-result');
  const stale = root.querySelector('#result-stale');
  const error = root.querySelector('#run-error');
  const result = root.querySelector('#stdout-result');
  const output = root.querySelector('#custom-test-output');
  const buttons = [...root.querySelectorAll('[data-stdin-example]')];
  let displayed;
  let exampleIndex = -1;

  function read() {
    return { stdin: input.value, expected: expectedOutput.value, method: method?.value.trim(),
      comparison: comparison?.value, exampleIndex };
  }

  function showStale() {
    const { run, source } = displayed;
    const test = read();
    stale.hidden = !run?.test || run.verdict === 'running' ||
      (run.source === source && run.test.stdin === test.stdin && run.test.expected === test.expected &&
        run.test.method === test.method && run.test.comparison === test.comparison);
  }

  function updateExamples() {
    const current = examples[exampleIndex];
    if (current && (input.value !== current.input || expectedOutput.value !== current.output)) exampleIndex = -1;
    for (const [index, button] of buttons.entries()) {
      button.setAttribute('aria-pressed', String(index === exampleIndex));
    }
    if (displayed) showStale();
    save?.(read());
  }

  function selectExample(index) {
    exampleIndex = index;
    input.value = examples[index].input;
    expectedOutput.value = examples[index].output;
    updateExamples();
  }

  for (const [index, button] of buttons.entries()) {
    button.addEventListener('click', () => selectExample(index), { signal });
  }
  input.addEventListener('input', updateExamples, { signal });
  expectedOutput.addEventListener('input', updateExamples, { signal });
  method?.addEventListener('input', updateExamples, { signal });
  comparison?.addEventListener('change', updateExamples, { signal });
  if (saved) {
    input.value = typeof saved.stdin === 'string' ? saved.stdin : '';
    expectedOutput.value = typeof saved.expected === 'string' ? saved.expected : '';
    if (method && typeof saved.method === 'string') method.value = saved.method;
    if (comparison && saved.comparison === 'exact') comparison.value = 'exact';
    if (Number.isInteger(saved.exampleIndex) && examples[saved.exampleIndex]) exampleIndex = saved.exampleIndex;
    updateExamples();
  } else if (examples.length) selectExample(0);

  return {
    read,
    render(state) {
      displayed = state;
      const { run, idle } = state;
      summary.textContent = run?.label ?? idle;
      summary.dataset.verdict = run?.verdict ?? '';
      error.hidden = !run?.error;
      error.textContent = run?.error ?? '';
      result.hidden = run?.output === undefined;
      output.textContent = run?.output || 'No output';
      showStale();
    }
  };
}

export function summarizeStdinRun(result, { expected, comparison, exampleIndex }) {
  if (result.error) return { label: 'Execution error', error: result.error, verdict: 'fail' };
  const output = result.output;
  if (result.truncated) return { label: 'Output truncated', output };
  if (!expected && exampleIndex < 0) return { label: 'Run complete', output };
  const normalize = comparison === 'exact' ? value => value.replace(/\r\n/g, '\n')
    : value => value.trim().split(/\s+/).join(' ');
  const matches = normalize(output) === normalize(expected);
  return { label: matches ? 'Output matches' : 'Output differs', output, verdict: matches ? 'pass' : 'fail' };
}

export function readFunctionTest(test) {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(test.method)) throw new Error('Enter a function or method name, such as solve.');
  let args;
  try { args = JSON.parse(test.stdin); } catch { /* Report the same format error for invalid JSON and non-arrays. */ }
  if (!Array.isArray(args)) throw new Error('Enter arguments as a JSON array, such as [[2,7,11,15],9].');
  let expected;
  if (test.expected.trim()) {
    try { expected = JSON.parse(test.expected); } catch { throw new Error('Enter a valid JSON value for the expected result.'); }
  }
  return { args, method: test.method, expected };
}

function sameJson(actual, expected) {
  const pairs = [[actual, expected]];
  while (pairs.length) {
    const [left, right] = pairs.pop();
    if (left === right) continue;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
        Array.isArray(left) !== Array.isArray(right)) return false;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    for (const key of keys) {
      if (!Object.hasOwn(right, key)) return false;
      pairs.push([left[key], right[key]]);
    }
  }
  return true;
}

export function summarizeFunctionRun(result, expected) {
  if (result.error) return { label: 'Execution error', error: result.error, verdict: 'fail' };
  if (result.truncated) return { label: 'Output truncated', output: result.output };
  let actual;
  try { actual = JSON.parse(result.output); }
  catch {
    return { label: 'Invalid result', error: 'Return a JSON value from your function or method.', verdict: 'fail' };
  }
  if (expected === undefined) return { label: 'Run complete', output: result.output };
  const matches = sameJson(actual, expected);
  return { label: matches ? 'Output matches' : 'Output differs', output: result.output, verdict: matches ? 'pass' : 'fail' };
}
