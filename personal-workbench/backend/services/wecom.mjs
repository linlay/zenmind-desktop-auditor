import {createHash} from 'node:crypto';
import {createBackendClient} from '../desktop-bridge.mjs';
import {identity, dateRange, today, jsonArgs, taskFilter, queryTasks, queryMeetings, mergeAgenda, queryAgendaDetail, resolveGroup, reminder} from '../generated/wecom.mjs';

const codeOf = error => error?.code || error?.message || 'connector_unavailable';
const fatal = error => ['connector_auth_required','connector_auth_expired','app_grant_required','desktop_identity_required','account_changed'].includes(codeOf(error));
const fail = code => {throw Object.assign(new Error(code), {code});};
export function backendSDK(env = process.env) {
  if (!env.DESKTOP_ACTION_BRIDGE_URL || !env.DESKTOP_ACTION_BRIDGE_TOKEN) fail('desktop_backend_unavailable');
  return createBackendClient({url:env.DESKTOP_ACTION_BRIDGE_URL,token:env.DESKTOP_ACTION_BRIDGE_TOKEN});
}
export function createWecomService({store,config,getSDK = backendSDK}) {
  let tail=Promise.resolve(), pending=0;
  // Serialize complete workflows, not individual CLI calls, to keep account and receipt checks together.
  function enqueue(work) {
    if(pending>=8)return Promise.reject(Object.assign(new Error('connector_busy'),{code:'connector_busy'}));
    pending++;
    const result=tail.then(work);tail=result.catch(()=>{}).finally(()=>pending--);return result;
  }
  async function session() {
    const sdk=getSDK();
    await sdk.connector.describe({connectorId:'wecom'});
    let revision;
    const invoke=async(args,key)=>{
      const result=await sdk.connector.invoke({connectorId:'wecom',adapter:'cli',args,...(key?{idempotencyKey:key}:{}),...(revision?{credentialRevision:revision}:{})});
      if(revision && result.credentialRevision && revision!==result.credentialRevision)fail('account_changed');
      revision=result.credentialRevision || revision;
      if(result.exitCode!==0)fail('connector_call_failed');
      let output;try{output=JSON.parse(result.stdout)}catch{fail('invalid_upstream_response')}
      if(!output || typeof output!=='object' || Array.isArray(output))fail('invalid_upstream_response');
      if(output.success===false || (output.errcode!==undefined && output.errcode!==0))fail('connector_call_failed');
      return output;
    };
    const who=await identity(invoke);
    const check=async()=>{if((await identity(invoke)).userId!==who.userId)fail('account_changed');};
    return {invoke,who,check};
  }
  const taskKey=JSON.stringify([config.documentId,config.sheetTitle,config.fields,config.openStates]);
  const cacheInput=(who,resource,key)=>({account:who.userId,resource,key});
  const receiptKey=(who)=>`workbench-reminder:${today()}:${createHash('sha256').update(who.userId).digest('hex').slice(0,32)}`;
  function snapshot(who,date) {
    return {who,config,date,tasks:store.cacheGet(cacheInput(who,'tasks',taskKey)),agenda:store.cacheGet(cacheInput(who,'agenda',date)),receipt:store.receipt(receiptKey(who))};
  }
  async function syncResource(s,resource,date) {
    const key=resource==='tasks'?taskKey:date;
    let data;
    if(resource==='tasks')data=await queryTasks(s.invoke,await taskFilter(s.invoke,'all',config),s.who,config);
    else {
      const schedules=await s.invoke(jsonArgs(['calendar','schedules','list'],dateRange(date)));
      if(schedules.schedule_list!==undefined && !Array.isArray(schedules.schedule_list))fail('invalid_upstream_response');
      if(schedules.schedule_list===undefined && schedules.schedule_list_count!==0)fail('invalid_upstream_response');
      data=mergeAgenda(schedules.schedule_list || [],await queryMeetings(s.invoke,date));
    }
    await s.check();
    store.cachePut({...cacheInput(s.who,resource,key),data});
  }
  const operations={
    async connection(){const {who}=await session();return {who,checkedAt:new Date().toISOString()};},
    async snapshot({date=today()}){dateRange(date);const s=await session();return snapshot(s.who,date);},
    async refresh({date=today(),resource='all'}) {
      dateRange(date);if(!['all','tasks','agenda'].includes(resource))fail('invalid_arguments');
      const s=await session(),errors={};
      for(const name of resource==='all'?['tasks','agenda']:[resource]) {
        try{await syncResource(s,name,date)}catch(error){if(fatal(error))throw error;errors[name]=codeOf(error);}
      }
      await s.check();return {...snapshot(s.who,date),errors};
    },
    async detail({date,key}) {
      dateRange(date);if(typeof key!=='string'||key.length>1000)fail('invalid_arguments');
      const s=await session();
      // Resolve IDs from this account's server-owned agenda; never accept arbitrary CLI input or foreign cache keys.
      const items=store.cacheGet(cacheInput(s.who,'agenda',date))?.data;
      const item=items?.find(value=>value.key===key);if(!item)fail('agenda_item_unavailable');
      const input=cacheInput(s.who,'detail',key);
      try{const detail=await queryAgendaDetail(s.invoke,item);await s.check();store.cachePut({...input,data:detail});return {who:s.who,detail};}
      catch(error){store.cacheDelete(input);throw error;}
    },
    async send() {
      const s=await session(),key=receiptKey(s.who),previous=store.receipt(key);
      if(previous)return {who:s.who,status:previous,duplicate:true};
      const tasks=await queryTasks(s.invoke,await taskFilter(s.invoke,'all',config),undefined,config);
      if(!tasks.length)return {who:s.who,status:'empty',count:0};
      const content=reminder(tasks,today(),config),chatId=await resolveGroup(s.invoke,config);
      await s.check();
      const claim=store.claimReceipt({key,target:chatId});if(!claim.claimed)return {who:s.who,status:claim.status,duplicate:true};
      try {
        const result=await s.invoke(jsonArgs(['message','aibot','send'],{chat_id:chatId,msg_type:'markdown',markdown:{content}}),key);
        if(result.success!==true)fail('invocation_outcome_unknown');
        await s.check();store.completeReceipt({key});
        return {who:s.who,status:'succeeded',count:tasks.length,target:config.reminderChatId||config.reminderGroupName};
      }catch{fail('invocation_outcome_unknown');}
    }
  };
  return {call(operation,input={}) {
    if(!Object.hasOwn(operations,operation))return Promise.reject(Object.assign(new Error('invalid_arguments'),{code:'invalid_arguments'}));
    const allowed={connection:[],snapshot:['date'],refresh:['date','resource'],detail:['date','key'],send:[]}[operation];
    if(Object.keys(input).some(key=>!allowed.includes(key)))return Promise.reject(Object.assign(new Error('invalid_arguments'),{code:'invalid_arguments'}));
    return enqueue(()=>operations[operation](input));
  }};
}
