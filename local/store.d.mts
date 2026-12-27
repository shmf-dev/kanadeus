export function library(
  root: string,
  tools: Record<string, string>
): (op: string, body: unknown) => Promise<unknown>
