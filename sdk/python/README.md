# lognes-ai

See who did what. Human or AI agent. You run the agents. We keep the record. Lognes is an independent, EU-hosted, tamper-evident audit log for software and AI agents.

Use `log_action` to write one line and `verify_chain` to recompute the log.

Python 3.10 or newer.

```bash
pip install lognes-ai
```

```python
from lognes_ai import Lognes

lognes = Lognes(key="lg_live_…", base_url="https://api.lognes.ai")
lognes.log_action(
    actor_type="agent",
    actor_id="coding-agent",
    action="policy.bind",
    resource="policy_1",
    outcome="executed",
)
print(lognes.verify_chain(log="default"))
```

Hosted keys are open. Get a key at https://lognes.ai/sign-in. For a local API, set `base_url` to `http://localhost:8787`.
