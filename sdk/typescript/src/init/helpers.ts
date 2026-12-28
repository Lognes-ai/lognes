export function helperSource(options: {
  language: "typescript" | "javascript" | "python";
  apiUrl: string;
}) {
  if (options.language === "python") {
    return `import os
from lognes_ai import Lognes

_lognes = Lognes(
    key=os.environ.get("LOGNES_API_KEY", ""),
    base_url=os.environ.get("LOGNES_API_URL", "${options.apiUrl}"),
)


def log_customer_action(*, log, actor_type, actor_id, action, resource, outcome, on_behalf_of=None, correlation_id=None):
    """Write one line to this customer's own log. The software calls this after the action."""
    if not log or log == "default":
        raise ValueError("Pass the customer's id as log. A read-only link opens one log.")
    if not os.environ.get("LOGNES_API_KEY"):
        raise RuntimeError("LOGNES_API_KEY is missing. Run npx lognes-ai init.")
    fields = {
        "log": log,
        "actor_type": actor_type,
        "actor_id": actor_id,
        "action": action,
        "resource": resource,
        "outcome": outcome,
    }
    if on_behalf_of:
        fields["on_behalf_of"] = on_behalf_of
    if correlation_id:
        fields["correlation_id"] = correlation_id
    return _lognes.log_action(**fields)
`;
  }

  const typed = options.language === "typescript";
  return `import { Lognes${typed ? ', type LogActionRequest' : ""} } from "lognes-ai";

const lognes = new Lognes({
  key: process.env.LOGNES_API_KEY ?? "",
  baseUrl: process.env.LOGNES_API_URL ?? "${options.apiUrl}",
});

// The application calls this after it performs the action. One log per customer.
export async function logCustomerAction(input: ${typed ? "LogActionRequest & { log: string }" : "{ log: string } & Record<string, unknown>"}) {
  if (!input.log || input.log === "default") {
    throw new Error("Pass the customer's id as log. A read-only link opens one log.");
  }
  if (!process.env.LOGNES_API_KEY) {
    throw new Error("LOGNES_API_KEY is missing. Run npx lognes-ai init.");
  }
  return lognes.log_action(input${typed ? "" : " as never"});
}
`;
}
