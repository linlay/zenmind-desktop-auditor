import manifest from '../webapp.json' with { type: 'json' };

export const defaultValues = Object.fromEntries(manifest.userConfig.fields.map(field => [field.name, field.default]));
function invalid(field) { const error = new Error(`设置项“${field}”无效，请在 Desktop 的应用设置中修改。`); error.name = 'WorkbenchSettingsError'; throw error; }
export function parseSettings(values = {}) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) invalid('应用配置');
  const raw = { ...defaultValues, ...values };
  const string = (key, required = true) => {
    if (typeof raw[key] !== 'string' || /[\x00-\x1f]/.test(raw[key])) invalid(key);
    const value = raw[key].trim(); if (required && !value) invalid(key); return value;
  };
  const documentUrl = string('documentUrl');
  let url; try { url = new URL(documentUrl); } catch { invalid('督办文档链接'); }
  if (url.protocol !== 'https:' || url.hostname !== 'doc.weixin.qq.com' || url.username || url.password || !/^\/smartsheet\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) invalid('督办文档链接');
  const openStates = string('openStates').split(/[,，]/).map(value=>value.trim()).filter(Boolean);
  if (!openStates.length || openStates.length > 32 || new Set(openStates).size !== openStates.length) invalid('未完成状态');
  const todoState = string('todoState'); if (!openStates.includes(todoState)) invalid('待办状态名称');
  const fields = Object.fromEntries(['title','owner','status','created','due','project','proposer'].map(key=>[key,string(key+'Field')]));
  if (new Set(Object.values(fields)).size !== 7) invalid('督办字段映射');
  const coordinate = (key, min, max) => { const value=raw[key]; if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)invalid(key);return value; };
  const reminderGroupName=string('reminderGroupName',false),reminderChatId=string('reminderChatId',false);
  if (!reminderGroupName && !reminderChatId) invalid('提醒群');
  if (reminderChatId && !/^[A-Za-z0-9_:@.-]{1,256}$/.test(reminderChatId)) invalid('提醒群 chatId');
  if (typeof raw.stockWatchlist !== 'string') invalid('自选股列表');
  const lines=raw.stockWatchlist.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if (!lines.length || lines.length>20) invalid('自选股列表');
  const ids=new Set();
  const legacy={'105.NVDA':'nvda','1.688256':'cambricon','116.02513':'glm','116.00100':'minimax'};
  const stocks=lines.map(line=>{
    const [secid,name,category='other',extra]=line.split('|').map(value=>value.trim());
    if (!/^(0|1|105|106|107|116)\.[A-Za-z0-9]{1,16}$/.test(secid)||!name||name.length>40||!['chip','model','other'].includes(category)||extra!==undefined||ids.has(secid))invalid('自选股列表');
    ids.add(secid);const [exchange,symbol]=secid.split('.');const hk=exchange==='116',cn=exchange==='0'||exchange==='1';
    return {id:legacy[secid]||secid,secid,symbol,name,english:'',category,label:category==='chip'?'AI 芯片':category==='model'?'大模型':'其他',currency:hk?'HKD':cn?'CNY':'USD',market:hk?'港交所':exchange==='0'?'深交所':exchange==='1'?'上交所':'美股',mark:name.slice(0,1),color:'#526aa5',source:`https://quote.eastmoney.com/${hk?'hk':exchange==='0'?'sz':exchange==='1'?'sh':'us/'}${symbol}.html`};
  });
  return { documentUrl:url.href.replaceAll('(', '%28').replaceAll(')', '%29'),documentId:url.pathname.split('/')[2],sheetTitle:string('sheetTitle'),viewId:string('viewId',false)||url.searchParams.get('viewId')||'',openStates,todoState,fields,reminderGroupName,reminderChatId,weatherCity:string('weatherCity'),weatherLatitude:coordinate('weatherLatitude',-90,90),weatherLongitude:coordinate('weatherLongitude',-180,180),stocks };
}
export const defaultSettings = parseSettings();
