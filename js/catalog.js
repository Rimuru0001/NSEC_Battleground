export const contest = {
  id: 'nsec-sprint-01',
  name: 'NSEC Sprint #01',
  durationMinutes: 45,
  warningsAllowed: 2
};

export const sampleStandings = [
  { name: 'ByteKnight', initials: 'BK', color: 'violet', solved: 5, score: 500 },
  { name: 'NullPointer', initials: 'NP', color: 'blue', solved: 4, score: 425 },
  { name: 'StackSmith', initials: 'SS', color: 'orange', solved: 3, score: 325 },
  { name: 'BitShifter', initials: 'BS', color: 'blue', solved: 3, score: 225 },
  { name: 'QueuePilot', initials: 'QP', color: 'violet', solved: 2, score: 125 }
];

export function starter(problem) {
  return 'function ' + problem.signature + ' {\n  // Write your solution here.\n  \n}\n';
}
