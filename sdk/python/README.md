# lognes-ai

See who did what. Human or AI agent. You run the agents. We keep the record. Lognes is an independent, EU-hosted, tamper-evident audit log for software and AI agents.

Use `log_action` to write one line and `verify_chain` to recompute the log.

This package is not on PyPI yet. Python 3.10 or newer. From the repository root:

```python
from lognes_ai import Lognes

lognes = Lognes(key="lg_test_…", base_url="http://localhost:8787")
lognes.log_action(
    actor_type="agent",
    actor_id="coding-agent",
    action="policy.bind",
    resource="policy_1",
    outcome="executed",
)
print(lognes.verify_chain(log="default"))
```

```bash
PYTHONPATH=sdk/python/src python3 your_script.py
```

Hosted keys are open. Start the local API with the steps in `/docs/setup`.
