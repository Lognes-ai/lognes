import { join } from "node:path";
import { readText, writeText } from "./files";

export const INSTRUCTION_START = "<!-- lognes-project-instructions:start -->";
export const INSTRUCTION_END = "<!-- lognes-project-instructions:end -->";

export const projectInstructionBody = `## Lognes audit log

This project uses Lognes. Lognes is an independent, EU-hosted, tamper-evident audit log for software and AI agents. The application keeps its own data. Lognes keeps the record and lets a customer check it.

When you add or change a relevant action, write a Lognes line from the code that performs that action. Do this for payments, deletions, changes to access rights, and actions by AI agents. Also do it when a customer may later ask who did what.

- Call \`logCustomerAction\` in TypeScript or JavaScript, or \`log_customer_action\` in Python. If that helper is missing, call \`log_action\`.
- Pass the customer's id as \`log\`. Use one log per customer. A read-only link opens one log.
- Send ids and hashes, not personal data, document contents, or prompts.
- Required fields: actor_type, actor_id, action, resource, outcome. For an agent, actor_id is the agent and on_behalf_of is the person it acts for.
- Log the real outcome: requested, approved, rejected, denied, executed, or failed.
- If the software collected an approval, log that as its own line with the same correlation_id.
- After writing, call \`verify_chain\` for that customer's log when you check the work.
- Do not add a mutable audit table. Do not stop after adding MCP. Do not commit \`LOGNES_API_KEY\`.
- Lognes does not control, approve, monitor, or judge agents. It records what the software reports. Any later change is detectable. Lognes is not a certification and does not replace legal advice.
`;

function markedBlock() {
  return `${INSTRUCTION_START}\n${projectInstructionBody.trim()}\n${INSTRUCTION_END}\n`;
}

function upsertMarked(existing: string | null, heading: string) {
  const block = markedBlock();
  if (!existing || !existing.trim()) return `${heading}\n\n${block}`;
  if (existing.includes(INSTRUCTION_START) && existing.includes(INSTRUCTION_END)) {
    return existing.replace(
      new RegExp(`${INSTRUCTION_START}[\\s\\S]*?${INSTRUCTION_END}\\n?`),
      block,
    );
  }
  const prefix = existing.endsWith("\n") ? existing : `${existing}\n`;
  return `${prefix}\n${block}`;
}

function cursorRule() {
  return `---
description: New relevant actions must write a Lognes audit log line
alwaysApply: true
---

${INSTRUCTION_START}
${projectInstructionBody.trim()}
${INSTRUCTION_END}
`;
}

export async function writeProjectInstructions(dir: string) {
  const agentsPath = join(dir, "AGENTS.md");
  const claudePath = join(dir, "CLAUDE.md");
  const rulePath = join(dir, ".cursor", "rules", "lognes.mdc");
  const fallbackRulePath = join(dir, ".cursor", "rules", "lognes-audit-log.mdc");

  await writeText(agentsPath, upsertMarked(await readText(agentsPath), "# Agent instructions"));
  await writeText(claudePath, upsertMarked(await readText(claudePath), "# Claude instructions"));

  const existingRule = await readText(rulePath);
  const writtenRule =
    !existingRule || existingRule.includes(INSTRUCTION_START) ? rulePath : fallbackRulePath;
  await writeText(writtenRule, cursorRule());

  return {
    agents: "AGENTS.md",
    claude: "CLAUDE.md",
    cursor: writtenRule.slice(dir.length + 1),
  };
}
