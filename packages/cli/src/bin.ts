#!/usr/bin/env node
import { main } from "./main.js";
const controller = new AbortController();
const interrupt = () => controller.abort();
process.on("SIGINT", interrupt);
// Agents lead their own process group on POSIX, so a cancelled job or a closed
// terminal reaches only the runner, which has to end them. Once: a second signal
// still stops a runner that cannot finish.
process.once("SIGTERM", interrupt);
process.once("SIGHUP", interrupt);
try {
  process.exitCode = await main(process.argv.slice(2), {
    stdout: (message) => console.log(message),
    stderr: (message) => console.error(message),
    signal: controller.signal,
  });
} finally {
  process.removeListener("SIGINT", interrupt);
}
