# lognes-ai

See who did what. Human or AI agent. You run the agents. We keep the record. Lognes is an independent, EU-hosted, tamper-evident audit log for software and AI agents.

Use `log_action` to write one line and `verify_chain` to recompute the log.

```bash
npm install lognes-ai
```

```ts
import { Lognes } from "lognes-ai";

const lognes = new Lognes({
  key: process.env.LOGNES_API_KEY!,
  baseUrl: "https://api.lognes.ai",
});

await lognes.log_action({
  actor_type: "agent",
  actor_id: "coding-agent",
  action: "policy.bind",
  resource: "policy_1",
  outcome: "executed",
});

console.log(await lognes.verify_chain({ log: "default" }));
```

The `lognes` command checks a proof bundle:

```bash
npx lognes verify bundle.json tsa-ca.crt
```

Hosted keys are open. Get a key at https://lognes.ai/sign-in. For a local API, set `baseUrl` to `http://localhost:8787`.
