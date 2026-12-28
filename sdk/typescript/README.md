# lognes-ai

See who did what. Human or AI agent. You run the agents. We keep the record. Lognes is an independent, EU-hosted, tamper-evident audit log for software and AI agents.

Use `log_action` to write one line and `verify_chain` to recompute the log.

This package is not on npm yet. From the repository root:

```ts
// example.ts
import { Lognes } from "./sdk/typescript/src/index.ts";

const lognes = new Lognes({
  key: process.env.LOGNES_API_KEY!,
  baseUrl: "http://localhost:8787",
});

async function main() {
  await lognes.log_action({
    actor_type: "agent",
    actor_id: "coding-agent",
    action: "policy.bind",
    resource: "policy_1",
    outcome: "executed",
  });
  console.log(await lognes.verify_chain({ log: "default" }));
}

void main();
```

```bash
npx tsx example.ts
```

The published package will export the same client from `lognes-ai`, and the `lognes` command will check a proof bundle:

```bash
lognes verify bundle.json tsa-ca.crt
```

Hosted keys are open. Start the local API with the steps in `/docs/setup`.
