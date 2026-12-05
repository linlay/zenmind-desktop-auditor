// The CLI JSON receipt exposes a shortened Run summary. Query uses the public
// stream so the UI can render complete root-agent content blocks.
export function collectQueryOutput() {
  const blocks = new Map();
  let completed = false;
  let finishReason;
  return {
    add(event, identity) {
      if (event.taskId || (event.chatId && event.chatId !== identity.chatId) ||
          (event.runId && event.runId !== identity.runId)) return;
      if (event.type === 'run.complete') {
        completed = true;
        finishReason = event.finishReason;
        return;
      }
      if (typeof event.contentId !== 'string') return;
      const { contentId } = event;
      if (event.type === 'content.end' && event.status === 'failed' && blocks.delete(contentId)) {
        return { contentId, action: 'remove' };
      }
      if (event.type === 'content.delta' && typeof event.delta === 'string' && event.delta) {
        blocks.set(contentId, (blocks.get(contentId) ?? '') + event.delta);
        return { contentId, action: 'append', text: event.delta };
      }
      if (event.type === 'content.snapshot' && typeof event.text === 'string' &&
          event.status !== 'failed' && blocks.get(contentId) !== event.text) {
        blocks.set(contentId, event.text);
        return { contentId, action: 'replace', text: event.text };
      }
    },
    result(exitCode, identity) {
      if (exitCode !== 4 && !(exitCode === 0 && completed)) return null;
      if (!identity.chatId || !identity.runId) return null;
      return { ...identity, status: exitCode === 4 ? 'awaiting' : 'completed',
        content: [...blocks.values()].filter(Boolean).join('\n\n'),
        ...(typeof finishReason === 'string' && { finishReason }) };
    }
  };
}
