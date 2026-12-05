const modeTitles = { question: '人工提问', approval: '审批请求', form: '待填写表单', planning: '规划确认' };

const list = value => Array.isArray(value) ? value : [];

function append(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

export function awaitingCard(value) {
  const waiting = value.awaiting;
  const card = document.createElement('section');
  card.className = 'hitl-card';
  card.setAttribute('aria-label', 'HITL 人工处理');
  append(card, 'h4', 'HITL · ' + (modeTitles[waiting?.mode] || '等待人工处理'));

  if (waiting) {
    const items = [...list(waiting.questions), ...list(waiting.approvals), ...list(waiting.forms),
      waiting.form, waiting.planning].filter(Boolean);
    for (const item of items) {
      const section = append(card, 'div', '');
      const title = item.question || item.title || item.description || item.prompt || item.label || item.toolName;
      if (title) append(section, 'strong', title);
      const reason = item.reason || item.policy?.reason;
      if (reason) append(section, 'p', reason);
      if (item.command) append(section, 'pre', item.command);
      const options = list(item.options).filter(Boolean);
      if (options.length) {
        const choices = append(section, 'ul', '');
        for (const choice of options) {
          const label = typeof choice === 'string' ? choice : choice.label || choice.title || choice.value || choice.decision;
          if (label) {
            const row = append(choices, 'li', label);
            if (choice.description) append(row, 'small', ' · ' + choice.description);
          }
        }
      }
    }
    const details = append(card, 'details', '');
    append(details, 'summary', '原始等待事件');
    append(details, 'pre', JSON.stringify(waiting, null, 2));
  } else {
    append(card, 'p', 'CLI 返回了人工处理要求。可查看本次调用的原始诊断。');
  }
  append(card, 'p', 'CLI 已以退出码 4 结束。人工答复需要交互式 CLI 会话。');
  return card;
}
