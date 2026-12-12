import { programStarters } from './language-starters.js';

export const contest = {
  id: 'nsec-sprint-01',
  name: 'NSEC Sprint #01',
  durationMinutes: 45,
  warningsAllowed: 2
};

const stdinStarters = {
  javascript: "const input = require('node:fs').readFileSync(0, 'utf8');\n\n// Read the input and print the answer.\n",
  python: 'import sys\n\ndata = sys.stdin.read()\n# Read the input and print the answer.\n',
  python2: 'import sys\n\ndata = sys.stdin.read()\n# Read the input and print the answer.\n',
  cpp: '#include <iostream>\n\nint main() {\n    std::ios::sync_with_stdio(false);\n    std::cin.tie(nullptr);\n\n    // Read from std::cin and write to std::cout.\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n    /* Read from stdin and write to stdout. */\n    return 0;\n}\n',
  java: 'public class Main {\n    public static void main(String[] args) {\n        // Read from System.in and write to System.out.\n    }\n}\n',
  kotlin: 'fun main() {\n    // Read from standard input and print the answer.\n}\n'
};

export function starter(problem, language = 'javascript') {
  if (problem.codeforces || problem.provider === 'hackerrank') return stdinStarters[language] ?? '';
  if (problem.provider === 'leetcode') {
    return language === 'python' ? 'class Solution:\n    def solve(self, *args):\n        # Return your answer.\n        return None\n'
      : 'function solve(...args) {\n  // Return your answer.\n  return null;\n}\n';
  }
  if (language === 'python') return 'def solve(*args):\n    # Write your solution here.\n    pass\n';
  if (language !== 'javascript') return programStarters[language] ?? '';
  return 'function ' + problem.signature + ' {\n  // Write your solution here.\n  \n}\n';
}
