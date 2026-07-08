import { syncDelegationGuard } from '../src/guards.js';
const hook = syncDelegationGuard.hooks[0];
const mk = (tool_input: Record<string, unknown>) => ({
  hook_event_name: 'PreToolUse' as const, tool_name: 'Agent', tool_input,
  tool_use_id: 't', session_id: 's', transcript_path: '', cwd: '', permission_mode: 'default',
});
const a = await hook(mk({ subagent_type: 'marketing', prompt: 'x' }) as never, 't1', { signal: new AbortController().signal });
console.log('omitted flag  →', JSON.stringify((a as { hookSpecificOutput?: { updatedInput?: unknown } }).hookSpecificOutput?.updatedInput ?? 'NO REWRITE'));
const b = await hook(mk({ subagent_type: 'sales', run_in_background: true, prompt: 'x' }) as never, 't2', { signal: new AbortController().signal });
console.log('explicit true →', JSON.stringify((b as { hookSpecificOutput?: { updatedInput?: unknown } }).hookSpecificOutput?.updatedInput ?? 'NO REWRITE'));
const c = await hook(mk({ subagent_type: 'sales', run_in_background: false, prompt: 'x' }) as never, 't3', { signal: new AbortController().signal });
console.log('already false →', JSON.stringify((c as { hookSpecificOutput?: { updatedInput?: unknown } }).hookSpecificOutput?.updatedInput ?? 'NO REWRITE (correct)'));
