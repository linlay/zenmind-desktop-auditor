import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function databasePath(env=process.env,platform=process.platform) {
  if(env.WEBAPP_DATA_DIR)return path.join(env.WEBAPP_DATA_DIR,'workbench.sqlite');
  if(platform==='win32')return path.join(env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local'),'ZenMind','personal-workbench','workbench.sqlite');
  if(platform==='darwin')return path.join(os.homedir(),'Library','Application Support','ZenMind','personal-workbench','workbench.sqlite');
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(),'.local','share'),'zenmind','personal-workbench','workbench.sqlite');
}
const fail=message=>{const e=new Error(message);e.status=400;throw e};
const str=(v,max=500)=>{if(typeof v!=='string'||!v||v.length>max)fail('Invalid string');return v};
const serialize=v=>{const s=JSON.stringify(v);if(!s || s.length>2000000)fail('Data too large');return s};
export function openStore(filename=':memory:') {
  if(filename!==':memory:')fs.mkdirSync(path.dirname(filename),{recursive:true});
  const existing=filename!==':memory:' && fs.existsSync(filename) && fs.statSync(filename).size>0;
  const db=new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  const version=Number(db.prepare('PRAGMA user_version').get().user_version);
  if(version>1){db.close();throw new Error('Database version is newer than this application');}
  if(version===0 && existing)db.prepare('VACUUM INTO ?').run(filename+'.pre-v1-'+Date.now()+'.bak');
  if(version===0)db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS local_tasks(id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS imports(id TEXT PRIMARY KEY, imported_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reminder_receipts(key TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('unknown','succeeded')), target TEXT, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots(account TEXT NOT NULL, resource TEXT NOT NULL, query_key TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(account,resource,query_key));
    PRAGMA user_version=1; COMMIT;`);
  const now=()=>new Date().toISOString();
  const transaction=work=>{db.exec('BEGIN IMMEDIATE');try{const r=work();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
  function validTask(t){if(!t||typeof t!=='object')fail('Invalid task');str(t.id,160);str(t.title,1000);if(typeof t.done!=='boolean'||typeof t.due!=='string'||t.due.length>200||typeof t.category!=='string'||t.category.length>200||!['普通','高优先级'].includes(t.priority))fail('Invalid task');return {id:t.id,title:t.title,done:t.done,due:t.due,category:t.category,priority:t.priority};}
  function receiptKey(key){if(typeof key!=='string'||!/^workbench-reminder:\d{4}-\d{2}-\d{2}:[a-f0-9]{32}$/.test(key))fail('Invalid receipt');return key;}
  function cacheKey(input){const account=str(input.account,200),resource=str(input.resource,20),key=str(input.key,2000);if(!['agenda','tasks','detail','weather','stocks'].includes(resource))fail('Invalid resource');return [account,resource,key]}
  const store={
    tasks(){return db.prepare('SELECT payload FROM local_tasks ORDER BY rowid').all().map(row=>JSON.parse(row.payload));},
    importLegacy({tasks=[],receipts={}}){
      if(!Array.isArray(tasks)||tasks.length>10000||!receipts||typeof receipts!=='object'||Array.isArray(receipts)||Object.keys(receipts).length>10000)fail('Invalid import');
      const valid=tasks.map(validTask).filter(t=>t.id.startsWith('t-'));
      const entries=Object.entries(receipts);for(const [key,status]of entries){receiptKey(key);if(!['unknown','succeeded'].includes(status))fail('Invalid receipt status')}
      return transaction(()=>{
        if(!db.prepare('SELECT id FROM imports WHERE id=?').get('localStorage-v2')){
          for(const t of valid)db.prepare('INSERT OR IGNORE INTO local_tasks VALUES(?,?,?)').run(t.id,serialize(t),now());
          db.prepare('INSERT INTO imports VALUES(?,?)').run('localStorage-v2',now());
        }
        for(const[key,status]of entries)db.prepare(`INSERT INTO reminder_receipts VALUES(?,?,NULL,?) ON CONFLICT(key) DO UPDATE SET status=CASE WHEN excluded.status='succeeded' THEN 'succeeded' ELSE reminder_receipts.status END`).run(key,status,now());
        return {tasks:store.tasks()};
      });
    },
    patchTasks({upsert=[],remove=[]}){if(!Array.isArray(upsert)||!Array.isArray(remove)||upsert.length>10000||remove.length>10000)fail('Invalid tasks');const valid=upsert.map(validTask);remove.forEach(v=>str(v,160));return transaction(()=>{for(const t of valid)db.prepare('INSERT INTO local_tasks VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').run(t.id,serialize(t),now());for(const id of remove)db.prepare('DELETE FROM local_tasks WHERE id=?').run(id);return{tasks:store.tasks()}})},
    receipt(key){return db.prepare('SELECT status FROM reminder_receipts WHERE key=?').get(receiptKey(key))?.status || '';},
    claimReceipt({key,target}){receiptKey(key);str(target,300);const result=db.prepare('INSERT OR IGNORE INTO reminder_receipts VALUES(?,?,?,?)').run(key,'unknown',target,now());return{claimed:result.changes===1,status:store.receipt(key)};},
    completeReceipt({key}){receiptKey(key);const r=db.prepare("UPDATE reminder_receipts SET status='succeeded',updated_at=? WHERE key=?").run(now(),key);if(!r.changes)fail('Receipt must be reserved first');return{status:'succeeded'};},
    cacheGet(input){const row=db.prepare('SELECT payload,updated_at FROM snapshots WHERE account=? AND resource=? AND query_key=?').get(...cacheKey(input));const ttl=input.resource==='agenda'?30:90;if(row && Date.parse(row.updated_at)<Date.now()-ttl*86400000)return null;return row?{data:JSON.parse(row.payload),updatedAt:row.updated_at}:null;},
    cachePut(input){const keys=cacheKey(input);const payload=serialize(input.data);const updatedAt=now();db.prepare('INSERT INTO snapshots VALUES(?,?,?,?,?) ON CONFLICT(account,resource,query_key) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').run(...keys,payload,updatedAt);return{updatedAt};},
    cacheDelete(input){db.prepare('DELETE FROM snapshots WHERE account=? AND resource=? AND query_key=?').run(...cacheKey(input));return{ok:true}},
    close(){db.close()}
  };
  db.prepare("DELETE FROM snapshots WHERE updated_at < ?").run(new Date(Date.now()-90*86400000).toISOString());
  return store;
}
