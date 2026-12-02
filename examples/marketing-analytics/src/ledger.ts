/** A record of the tools that really ran, written by the application itself and
 * independent of Causign, so a run can be checked against it. */
import { appendFileSync } from "node:fs";

export function note(entry: object): void {
  const path = process.env.MARKETING_EXEC_LOG;
  if (path)
    appendFileSync(path, `${JSON.stringify({ pid: process.pid, ...entry })}\n`);
}

export function recorded<I, O>(tool: string, run: (input: I) => O) {
  return async (input: I): Promise<Awaited<O>> => {
    try {
      const output = await run(input);
      note({ tool, input, ok: true, output });
      return output;
    } catch (error) {
      note({ tool, input, ok: false, error: String(error) });
      throw error;
    }
  };
}
