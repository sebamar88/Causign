export default {
  schemaVersion: "1",
  agents: {
    vercel: { command: process.execPath, args: ["agent.mjs"] },
  },
  evaluators: {},
};
