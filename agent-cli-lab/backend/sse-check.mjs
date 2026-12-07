// The fixture holds its final model chunk until the CLI emits the first one.
export const firstChunk = 'Lab SSE first chunk';
export const lastChunk = ' / last chunk';

export function checkSSE(action, releaseModel) {
  let name = 'message', data = [], chatId, runId, text = '';
  const contentIds = new Set();
  let complete = false, result = false, done = false, released = false, problem = '';
  function accept(event, payload) {
    if (done) throw Error('收到 [DONE] 后仍有事件');
    if (event === 'message' && payload === '[DONE]') {
      if (!complete || (action === 'execute' && !result)) throw Error('Run 或交卷完成前收到了 [DONE]');
      done = true;
      return;
    }
    const value = JSON.parse(payload);
    if (event === 'execute.result') {
      if (action !== 'execute' || !complete || result || value.chatId !== chatId ||
          value.status !== 'success' || value.output?.ok !== true) throw Error('交卷帧的顺序、身份或结果有误');
      result = true;
      return;
    }
    if (event !== 'message' || typeof value?.type !== 'string') throw Error('收到未知或无效的 SSE 事件');
    if (value.taskId) return;
    if (value.type === 'run.start') {
      if (runId || !value.runId || !value.chatId) throw Error('缺少唯一的 Run 和 Chat 身份');
      ({ runId, chatId } = value);
    }
    if (value.type === 'content.start' && runId && value.runId === runId) contentIds.add(value.contentId);
    if (value.type === 'content.delta' && contentIds.has(value.contentId)) {
      if (complete || typeof value.delta !== 'string') throw Error('正文增量无效');
      text += value.delta;
      if (!released && text === firstChunk) released = releaseModel();
    }
    if (value.type === 'run.complete') {
      if (complete || !runId || value.runId !== runId || !released || text !== firstChunk + lastChunk) {
        throw Error('Run 完成前未逐次收到夹具的两段正文');
      }
      complete = true;
    }
  }
  return {
    line(raw) {
      if (problem) return;
      const line = raw.replace(/\r$/u, '');
      if (!line) {
        try { if (data.length) accept(name, data.join('\n')); }
        catch (error) { problem = error instanceof SyntaxError ? 'SSE 数据不是有效 JSON' : error.message; }
        name = 'message';
        data = [];
      } else if (line.startsWith('event:')) {
        name = line.slice(6).replace(/^ /u, '');
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /u, ''));
      } else if (!line.startsWith(':')) {
        problem = 'stdout 包含无法识别的 SSE 行';
      }
    },
    finish(pending) {
      if (problem) return problem;
      if (pending || data.length || name !== 'message') return 'stdout 包含未结束的 SSE 帧';
      if (!released) return '未在测试模型完成前收到正文增量';
      return done ? '' : '缺少 [DONE] 结束帧';
    }
  };
}
