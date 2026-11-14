// Keep form nodes in place so collapsing never resets input or running requests.
export function setupCompactUI() {
 const cards=[...document.querySelectorAll('.workspace-grid>.panel,.method-card')];
 for(const card of cards){
  const heading=card.querySelector(':scope>.panel-heading,:scope>.method-header,:scope>h3');
  if(!heading)continue;
  const disclosure=document.createElement('details');disclosure.className='card-disclosure';
  disclosure.open=!!card.querySelector('#artifact-prompt,#chat-message,#execute-message');
  const summary=document.createElement('summary');summary.className='card-summary';summary.append(heading);
  const body=document.createElement('div');body.className='card-body';body.append(...card.childNodes);
  disclosure.append(summary,body);card.append(disclosure);
 }
 for(const output of document.querySelectorAll('.output')){
  const initial=output.textContent;
  const update=()=>{
   const text=output.textContent.trim();
   const empty=output.dataset.empty==='true'||!text||text===initial||/^(当前通道尚未运行|尚未运行|等待执行|等待调用|等待连接|等待消息|尚未选择产物|暂无事件)$/.test(text);
   output.hidden=empty;
   const group=output.closest('.method-result,.event-result');if(group)group.hidden=empty;
   if(!empty){const card=output.closest('.card-disclosure');if(card)card.open=true;}
  };
  update();new MutationObserver(update).observe(output,{childList:true,characterData:true,subtree:true});
 }
}

export function renderSkillRows(container,items,attachable,selected) {
 const rows=items.map(item=>{
  const canAttach=attachable.has(item.skillId),row=document.createElement(canAttach?'label':'div');row.className='skill-row';
  if(canAttach){const input=document.createElement('input');input.type='checkbox';input.value=item.skillId;input.checked=selected.has(item.skillId);row.append(input);}
  const name=document.createElement('span');name.textContent=item.name || item.skillId;
  const status=document.createElement('span');status.className='skill-state';status.textContent=item.agentHasSkill?'已挂载':canAttach?'可附加':'未挂载';
  row.append(name,status);return row;
 });
 container.replaceChildren(...rows);
}
