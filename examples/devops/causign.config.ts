export default {
  schemaVersion: "1",
  agents: {
    devops: { command: process.execPath, args: ["agent.mjs"] },
    deploy: { command: process.execPath, args: ["deploy-agent.mjs"] },
    recovery: { command: process.execPath, args: ["recovery-agent.mjs"] },
  },
  evaluators: {},
};
