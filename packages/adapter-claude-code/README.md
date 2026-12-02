# @causign/adapter-claude-code

Discover Claude-compatible agent definitions and prepare output tests through native Claude Code. Reference version: 2.1.284. Output shape: `{text:string}`; capability: `observe.output`. Tools, MCP, ordinary hooks/settings and skills are disabled for this profile; managed policy and native auth remain in effect.

Part of [Causign](https://github.com/sebamar88/Causign): behavioral contract testing for AI agents. Developer preview; keep all `@causign/*` packages at the same version. **This adapter is an earlier preview and was not part of the 0.2.0 validation.** It makes no tool interception or tool control claims.

Native and explicit Windows-to-WSL targets use literal argument arrays. Changed definitions invalidate prepared launches. Models are never run during discovery.

[Agent discovery](https://github.com/sebamar88/Causign/blob/main/docs/agent-discovery.md)
