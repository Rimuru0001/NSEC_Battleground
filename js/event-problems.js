export const maxCatalogProblems = 1000;

export function eventProblems(event, problems) {
  if (!event.challenges) return problems.filter(problem => problem.setId === event.setId);

  const byId = new Map(problems.map(problem => [problem.id, problem]));
  return event.challenges.flatMap(({ problemId, points }) => {
    const problem = byId.get(problemId);
    if (!problem) return [];
    const { letter, ...challenge } = problem;
    return [{ ...challenge, points }];
  });
}
