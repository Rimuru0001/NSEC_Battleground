export const linkedPractice = {
  hackerrank: {
    name: 'HackerRank', host: 'www.hackerrank.com',
    pattern: /^\/challenges\/([a-z0-9-]{1,100})(?:\/(?:problem|discussion|leaderboard|editorial|submissions))?\/?$/,
    path: slug => '/challenges/' + slug + '/problem'
  },
  leetcode: {
    name: 'LeetCode', host: 'leetcode.com',
    pattern: /^\/problems\/([a-z0-9-]{1,100})(?:\/(?:description|solutions|submissions|editorial))?\/?$/,
    path: slug => '/problems/' + slug + '/'
  }
};

export function linkedPracticeProblem(provider, slug) {
  if (!Object.hasOwn(linkedPractice, provider) || !/^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/.test(slug ?? '')) return null;
  const link = linkedPractice[provider];
  return {
    id: provider + ':' + slug, provider, slug, letter: link.name, tags: [],
    title: slug.split('-').filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join(' '),
    source: { name: link.name, url: 'https://' + link.host + link.path(slug) }
  };
}

export function linkedProvider(set) {
  const name = set?.startsWith('external:') ? set.slice(9) : '';
  return Object.hasOwn(linkedPractice, name) ? name : undefined;
}

export function problemFromPracticeLink(provider, address) {
  if (!Object.hasOwn(linkedPractice, provider) || !URL.canParse(address)) return null;
  const url = new URL(address);
  const link = linkedPractice[provider];
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      url.hostname.replace(/^www\./, '') !== link.host.replace(/^www\./, '')) return null;
  const match = link.pattern.exec(url.pathname);
  return match ? linkedPracticeProblem(provider, match[1]) : null;
}
