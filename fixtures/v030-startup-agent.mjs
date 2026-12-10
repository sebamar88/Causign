// An agent that logs synthetic secrets and dies before the handshake.
// usage: node v030-startup-agent.mjs <stderr|stdout>
// Written with JSON escapes, as some loggers do.
process[process.argv[2]].write(
  "tok_STARTUPSECRET123 https:\\/\\/LITERAL\\/SECRET-PATH\n",
  () => process.exit(1),
);
