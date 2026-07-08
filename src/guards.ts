/**
 * Mechanical guards on the orchestrator runtime (not prompt-enforced).
 *
 * Background-delegated subagents lose the in-process SDK MCP connectors in
 * this deployment ("Stream closed" / phantom tool calls), so delegation MUST
 * be synchronous. The system prompt says so, but prompts are not enforcement:
 * this PreToolUse hook rewrites every Task/Agent call to run_in_background:
 * false before it executes.
 */
import type { HookCallbackMatcher } from '@anthropic-ai/claude-agent-sdk';
import { auditWrite } from './audit.js';

export const syncDelegationGuard: HookCallbackMatcher = {
  matcher: 'Task|Agent',
  hooks: [
    async (input, toolUseID) => {
      if (input.hook_event_name !== 'PreToolUse') return { continue: true };
      const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
      if (toolInput.run_in_background === false) return { continue: true };
      auditWrite({
        event: 'GuardForcedSyncDelegation',
        tool_use_id: toolUseID,
        original_run_in_background: toolInput.run_in_background ?? null,
      });
      return {
        continue: true,
        hookSpecificOutput: {
          hookEventName: 'PreToolUse' as const,
          updatedInput: { ...toolInput, run_in_background: false },
        },
      };
    },
  ],
};

/**
 * Harness coordination tools that only make sense for background agents.
 * Blocked outright so the orchestrator can never wander into the
 * dispatch-and-poll pattern instead of synchronous delegation.
 */
export const BACKGROUND_COORDINATION_TOOLS = [
  'SendMessage',
  'ScheduleWakeup',
  'TaskOutput',
  'TaskStop',
  'Monitor',
  'PushNotification',
];
