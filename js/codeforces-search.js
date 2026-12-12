import { requestJson } from './service.js';

export function searchCodeforces(query, page, { difficulty, signal } = {}) {
  const params = new URLSearchParams({ view: 'search', page });
  const search = query.trim().replace(/^#?(\d+)\s*[/.-]?\s*([a-z][a-z0-9]*)$/i, '$1$2');
  if (search) params.set('q', search);
  if (difficulty && difficulty !== 'all') params.set('difficulty', difficulty);
  return requestJson('/api/codeforces?' + params, { signal });
}

export function codeforcesPractice(problem) {
  const { contestId, index, rating } = problem;
  return {
    ...problem, id: 'codeforces:' + contestId + ':' + index, codeforces: true, letter: contestId + index,
    difficulty: rating == null ? 'Unrated' : rating < 1400 ? 'Easy' : rating < 1900 ? 'Medium' : 'Hard'
  };
}
