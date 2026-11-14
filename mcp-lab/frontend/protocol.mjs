export function problem(code, message) { return Object.assign(new Error(message), { code }); }
export function validateRequest(input) {
  const invalid = message => { throw problem('invalid_arguments', message); };
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['url', 'toolName', 'arguments', 'auth'].includes(key))) invalid('只接受 URL、工具名、参数和认证模式；不能传入凭据或自定义 headers。');
  if (typeof input.url !== 'string' || !input.url.trim() || input.url.length > 8192) invalid('请填写远程 MCP 地址。');
  let url; try { url = new URL(input.url); } catch { invalid('请填写完整的 HTTP(S) 地址。'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.hash) invalid('MCP 地址仅支持 HTTP(S)，不能包含账号、密码或片段。');
  if (input.auth !== undefined && !['sso', 'none'].includes(input.auth)) invalid('认证模式仅支持 sso 或 none。');
  if (input.auth !== 'none' && url.protocol !== 'https:') invalid('SSO 仅支持 HTTPS。无认证的 HTTP 服务请选择“不发送身份”。');
  if (typeof input.toolName !== 'string' || !input.toolName.trim() || input.toolName.length > 256) invalid('请填写服务实际提供的工具名称。');
  if (!input.arguments || typeof input.arguments !== 'object' || Array.isArray(input.arguments)) invalid('工具参数必须是 JSON 对象。');
  return input;
}
export function parseRequest({ url, toolName, auth, argumentsText }) {
  let args; try { args = JSON.parse(argumentsText); } catch { throw problem('invalid_arguments', '工具参数不是合法 JSON，请检查引号、逗号和括号。'); }
  return validateRequest({ url: url.trim(), toolName: toolName.trim(), arguments: args, auth });
}
export function validateResult(value) {
  if (!value?.mcp || typeof value.mcp !== 'object' || Array.isArray(value.mcp) || !Array.isArray(value.mcp.content) || (value.mcp.isError !== undefined && typeof value.mcp.isError !== 'boolean')) throw problem('invalid_response', '宿主没有返回合法的 MCP 工具结果。');
  return value;
}
export function failure(error, cancelled = false) {
  const code = cancelled || error.name === 'AbortError' ? 'cancelled' : error.code || 'mcp_unavailable';
  const messages = {
    cancelled: '已取消等待。远端操作可能已经发生，请先核对执行结果。',
    mcp_canceled: '执行已取消。取消不会回滚远端已发生的操作。',
    mcp_timeout: '调用超时，远端执行结果可能未知。请先核对，勿直接重复写操作。',
    mcp_outcome_unknown: '连接中断，无法确认远端是否完成。系统没有自动重试，请先核对。',
    sso_identity_unavailable: '没有可用的 SSO 身份。请检查宿主登录；容器部署需供应服务端身份文件。',
    mcp_authority_required: '宿主调用身份无效，请检查 Desktop 与 Platform 是否配套更新。',
    app_grant_required: '应用实例或宿主身份已经失效，请重新打开应用。',
    sdk_unavailable: '当前宿主未提供 mcp.invoke，请更新 Desktop 和 Platform 后重启。',
    bridge_unavailable: '宿主通道不可用，请检查应用和 Platform 的运行状态。',
    mcp_connect_failed: '无法连接 MCP 服务，请核对地址、协议和服务授权。',
    mcp_call_failed: 'MCP 服务拒绝了调用，请核对工具名与参数。',
    mcp_result_too_large: '结果超过宿主大小限制，请缩小查询范围。'
  };
  const state = ['cancelled', 'mcp_canceled'].includes(code) ? 'cancelled' : ['mcp_timeout', 'mcp_outcome_unknown'].includes(code) ? 'unknown' : 'failed';
  return { code, state, message: messages[code] || error.message || '调用失败。' };
}
