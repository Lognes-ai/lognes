# Lognes

Lognes is an independent, EU-hosted, tamper-evident audit log for software and AI agents.

See who did what. Human or AI agent. You run the agents. We keep the record.

Use `log_action` to write one line and `verify_chain` to recompute the log.

```bash
# Get a sandbox key. No account is needed.
curl -sS -X POST https://api.lognes.ai/v1/sandbox

# Write one line.
curl -sS -X POST https://api.lognes.ai/v1/actions \
  -H "Authorization: Bearer $LOGNES_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"actor_type":"agent","actor_id":"coding-agent","action":"policy.bind","resource":"policy_1","outcome":"executed"}'

# Recompute the log.
curl -sS "https://api.lognes.ai/v1/chain/verify?log=default" \
  -H "Authorization: Bearer $LOGNES_API_KEY"
```

This repository holds `spec/`, `core/`, and `sdk/`. The server stays closed.

Licence: Apache-2.0. Copyright: OneNet Holding B.V.

Docs: https://lognes.ai/docs
MCP Registry: ai.lognes/audit-log
