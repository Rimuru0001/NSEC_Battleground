import katex from 'katex';

export function renderCodeforcesMath(root) {
  for (const section of root.querySelectorAll('[data-codeforces-text]')) {
    const text = section.textContent;
    if (!text.includes('$$')) continue;
    const content = document.createDocumentFragment();
    let offset = 0;
    for (const match of text.matchAll(/\$\$\$([\s\S]+?)\$\$\$|(?<!\$)\$\$([\s\S]+?)\$\$(?!\$)/g)) {
      content.append(text.slice(offset, match.index));
      const inline = document.createElement('span');
      try {
        katex.render(match[1] ?? match[2], inline, {
          output: 'mathml', displayMode: Boolean(match[2]), trust: false, maxExpand: 100, maxSize: 8, strict: 'ignore'
        });
        content.append(inline);
      } catch {
        content.append(match[1] ?? match[2]);
      }
      offset = match.index + match[0].length;
    }
    content.append(text.slice(offset));
    section.replaceChildren(content);
  }
}
