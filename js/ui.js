const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

export function icon(name) {
  return '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
}

export function safeExternalUrl(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
}

export function difficulty(problem) {
  const level = ['Easy', 'Medium', 'Hard', 'Unrated'].includes(problem.difficulty) ? problem.difficulty : 'Unrated';
  return '<span class="difficulty ' + level.toLowerCase() + '">' + level + '</span>';
}
