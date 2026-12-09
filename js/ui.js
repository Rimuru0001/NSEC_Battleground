const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

export function icon(name) {
  return '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
}

export function difficulty(problem) {
  return '<span class="difficulty ' + problem.difficulty.toLowerCase() + '">' + problem.difficulty + '</span>';
}
