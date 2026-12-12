export const maxCatalogProblems = 1000;

export function setProblems(set, problems) {
  const shared = new Set(set.sharedChallengeIds);
  return problems.filter(problem => problem.setId === set.id || shared.has(problem.id));
}

export function eventProblems(event, problems, sets = []) {
  if (!event.challenges) {
    const set = sets.find(item => item.id === event.setId);
    return setProblems(set ?? { id: event.setId }, problems);
  }

  const byId = new Map(problems.map(problem => [problem.id, problem]));
  return event.challenges.flatMap(({ problemId, points }) => {
    const problem = byId.get(problemId);
    if (!problem) return [];
    const { letter, ...challenge } = problem;
    return [{ ...challenge, points }];
  });
}
