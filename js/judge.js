import { requestJson } from './service.js';

export function runChecks(source, samples, checks = [], { signal, language = 'javascript', problemId, eventId, attemptId, submit = false } = {}) {
  if (language !== 'javascript' && language !== 'python') {
    return requestJson('/api/runner', {
      method: 'POST', signal, body: { language, source, problemId, eventId, attemptId, submit }
    });
  }
  const fixtures = [...samples, ...checks];
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ error: 'Run cancelled.' });
      return;
    }

    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Isolated code runner';
    frame.sandbox = 'allow-scripts';
    frame.src = new URL('../runner.html', import.meta.url).href;

    const setupFailure = language === 'python'
      ? { error: 'The Python runtime could not start.', unavailable: true }
      : { error: 'Time limit exceeded.' };
    let timeoutId = setTimeout(() => finish(setupFailure), language === 'python' ? 25_000 : 3500);

    function finish(result) {
      clearTimeout(timeoutId);
      window.removeEventListener('message', receive);
      signal?.removeEventListener('abort', abort);
      frame.remove();
      resolve(result);
    }

    function abort() {
      finish({ error: 'Run cancelled.' });
    }

    function receive(event) {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return;
      if (event.data?.type === 'ready') {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => finish({ error: 'Time limit exceeded.' }), 3500);
        return;
      }
      if (event.data?.type !== 'result') return;
      const { error, outputs, unavailable } = event.data;
      if (error || !Array.isArray(outputs)) {
        finish({ error: typeof error === 'string' ? error : 'The runner did not return a result.', unavailable });
        return;
      }

      const results = fixtures.map((fixture, index) => ({
        passed: outputs[index] === JSON.stringify(fixture.expected),
        output: typeof outputs[index] === 'string' ? outputs[index].slice(0, 400) : 'No return value'
      }));
      finish({
        passed: results.filter(result => result.passed).length,
        total: results.length,
        samples: results.slice(0, samples.length)
      });
    }

    window.addEventListener('message', receive);
    signal?.addEventListener('abort', abort, { once: true });
    frame.onload = () => frame.contentWindow?.postMessage({
      type: 'run', source, language, inputs: fixtures.map(fixture => fixture.args)
    }, '*');
    document.body.append(frame);
  });
}
