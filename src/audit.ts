/**
 * Append-only JSONL audit log (docs/07-security-and-guardrails.md).
 * Every tool call and subagent delegation is recorded via SDK hooks.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { HookCallbackMatcher, HookEvent, HookInput } from '@anthropic-ai/claude-agent-sdk';

const AUDIT_DIR = path.resolve(process.cwd(), 'audit');
fs.mkdirSync(AUDIT_DIR, { recursive: true });
const auditFile = path.join(AUDIT_DIR, `audit-${new Date().toISOString().slice(0, 10)}.jsonl`);

export function auditWrite(record: Record<string, unknown>): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...record });
  fs.appendFile(auditFile, line + '\n', () => {});
}

function hookRecord(input: HookInput, toolUseID: string | undefined) {
  const base: Record<string, unknown> = {
    event: input.hook_event_name,
    session_id: (input as { session_id?: string }).session_id,
    tool_use_id: toolUseID,
  };
  if (input.hook_event_name === 'PreToolUse') {
    base.tool = input.tool_name;
    base.input = input.tool_input;
  } else if (input.hook_event_name === 'PostToolUse') {
    base.tool = input.tool_name;
    // keep the log small — record only a digest of the response
    const resp = JSON.stringify((input as { tool_response?: unknown }).tool_response ?? '');
    base.response_digest = resp.length > 300 ? resp.slice(0, 300) + `…(${resp.length} chars)` : resp;
  } else if (input.hook_event_name === 'SubagentStart') {
    base.agent = (input as { agent_type?: string }).agent_type;
  }
  return base;
}

/** Hooks config for query(): logs tool calls and subagent activity. */
export const auditHooks: Partial<Record<HookEvent, HookCallbackMatcher[]>> = {
  PreToolUse: [
    {
      hooks: [
        async (input, toolUseID) => {
          auditWrite(hookRecord(input, toolUseID));
          return { continue: true };
        },
      ],
    },
  ],
  PostToolUse: [
    {
      hooks: [
        async (input, toolUseID) => {
          auditWrite(hookRecord(input, toolUseID));
          return { continue: true };
        },
      ],
    },
  ],
  SubagentStart: [
    {
      hooks: [
        async (input, toolUseID) => {
          auditWrite(hookRecord(input, toolUseID));
          return { continue: true };
        },
      ],
    },
  ],
};
