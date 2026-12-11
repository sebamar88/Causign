// The only file added for Causign.
import { serveAgent } from "@causign/sdk";
import {
  createVercelHandler,
  vercelBridgeOptions,
} from "@causign/adapter-vercel";
import { answer, model, tools } from "./my-app.mjs";

await serveAgent(
  createVercelHandler(
    { model, tools },
    // `model` and `tools` arrive instrumented: pass these on, not the originals.
    ({ input, model, tools, signal, onStepEnd }) =>
      answer(input.question, { model, tools, signal, onStepEnd }),
  ),
  vercelBridgeOptions,
);
