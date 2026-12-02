// A scenario must assert something. Tests about other behavior use these.
export const neutral = {
  id: "neutral",
  type: "run.latencyLessThan" as const,
  parameters: { milliseconds: 1e9 },
  negated: false,
  requirements: [],
};
export const asserting =
  <D extends { assertions?: unknown[] }, R>(
    define: (name: string, d: D) => R,
  ) =>
  (name: string, definition: D): R =>
    define(
      name,
      definition.assertions
        ? definition
        : { ...definition, assertions: [neutral] },
    );
