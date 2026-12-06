// Turn OpenClaw chat.history messages into simple display items (pure, tested).

function partsText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n');
}

function toolNames(content) {
  if (!Array.isArray(content)) return [];
  return content
    .filter((part) => part?.type === 'toolCall')
    .map((part) => (part.name === 'dispatch_action' && typeof part.arguments?.id === 'string' ? part.arguments.id : part.name))
    .filter((name) => typeof name === 'string' && !['tool_search', 'tool_describe'].includes(name))
    .map((name) => name.replace(/^openclaw:[^:]+:/, ''));
}

/** @returns {{ id: string, kind: 'user'|'agent'|'activity'|'error', text: string, at: number|null }[]} */
export function chatItems(messages) {
  const items = [];
  for (const [index, message] of (messages ?? []).entries()) {
    const id = message?.__openclaw?.id ?? `${index}`;
    const at = Number.isFinite(message?.timestamp) ? message.timestamp : null;
    if (message?.role === 'user') {
      const text = partsText(message.content).trim();
      if (text) items.push({ id, kind: 'user', text, at });
    } else if (message?.role === 'assistant') {
      const text = partsText(message.content).trim();
      if (text && text !== 'NO_REPLY') items.push({ id, kind: 'agent', text, at });
      if (message.stopReason === 'error') {
        items.push({ id: `${id}-error`, kind: 'error', text: message.errorMessage ?? 'The run failed.', at });
      }
    } else if (message?.role === 'custom' && message.display !== false) {
      const tools = toolNames(message.content);
      if (tools.length > 0) {
        items.push({ id, kind: 'activity', text: `Used ${[...new Set(tools)].join(', ')}`, at });
      } else {
        const text = partsText(message.content).trim();
        if (text) items.push({ id, kind: /couldn't be completed|error|failed/i.test(text) ? 'error' : 'activity', text, at });
      }
    } else if (message?.role === 'toolResult' && message.isError) {
      const text = partsText(message.content).trim();
      if (text) items.push({ id, kind: 'error', text: `${message.toolName ?? 'Tool'}: ${text.slice(0, 400)}`, at });
    }
  }
  return items;
}

export function parseChatMessage(value) {
  const text = String(value ?? '').trim();
  if (text === '') return { error: 'Write a message first.' };
  if (text.length > 8000) return { error: 'Keep messages under 8000 characters.' };
  return { text };
}
