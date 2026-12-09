export function mountEditorHighlight(editor, overlay, grammar, signal) {
  const code = overlay.querySelector('code');
  const wrapper = editor.parentElement;
  let prism;
  let frame;
  let composing = false;

  function syncScroll() {
    overlay.scrollTop = editor.scrollTop;
    overlay.scrollLeft = editor.scrollLeft;
  }

  const resize = new ResizeObserver(() => {
    overlay.style.width = editor.clientWidth + 'px';
    overlay.style.height = editor.clientHeight + 'px';
    syncScroll();
  });
  resize.observe(editor);
  editor.addEventListener('scroll', syncScroll, { passive: true, signal });

  function queueHighlight() {
    if (!prism || composing || frame || signal.aborted) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (composing) return;
      const id = grammar();
      const syntax = prism.languages[id];
      if (!syntax) {
        wrapper.removeAttribute('data-highlighted');
        return;
      }
      const source = editor.value;
      code.innerHTML = prism.highlight(source, syntax, id);
      if (source.endsWith('\n')) code.append('\n');
      wrapper.setAttribute('data-highlighted', '');
      syncScroll();
    });
  }

  editor.addEventListener('compositionstart', () => {
    composing = true;
    wrapper.removeAttribute('data-highlighted');
  }, { signal });
  editor.addEventListener('compositionend', () => {
    composing = false;
    queueHighlight();
  }, { signal });
  signal.addEventListener('abort', () => {
    resize.disconnect();
    cancelAnimationFrame(frame);
  }, { once: true });
  void import('../assets/editor-prism.js').then(({ default: highlighter }) => {
    prism = highlighter;
    queueHighlight();
  }).catch(() => {
    // Keep the editable text visible if syntax highlighting fails to load.
  });
  return queueHighlight;
}
