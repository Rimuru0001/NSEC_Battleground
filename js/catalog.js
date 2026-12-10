import { programStarters } from './language-starters.js';

export const contest = {
  id: 'nsec-sprint-01',
  name: 'NSEC Sprint #01',
  durationMinutes: 45,
  warningsAllowed: 2
};

export function starter(problem, language = 'javascript') {
  if (language === 'python') return 'def solve(*args):\n    # Write your solution here.\n    pass\n';
  if (language !== 'javascript') return programStarters[language] ?? '';
  return 'function ' + problem.signature + ' {\n  // Write your solution here.\n  \n}\n';
}
