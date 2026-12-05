import {isLocalGatewayRequest} from './local-gateway.mjs';
import {createWecomService} from './services/wecom.mjs';
import {isLocalRequest} from './local-access.mjs';
import {openStore} from './store.mjs';
import { readRuntimeValues } from './runtime-settings.mjs';
import { parseSettings } from './settings.mjs';
import { createStockService } from './services/stocks.mjs';
import { createHealthService } from './services/health.mjs';
import { createServer } from 'node:http';
import { createWeatherService } from './services/weather.mjs';

export function createWorkbenchServer({ weather, health = createHealthService(), stocks, values = readRuntimeValues(), store = openStore(), getSDK, frontend } = {}) {
  const config=parseSettings(values);
  const wecom=createWecomService({store,config,getSDK});
  weather ??= createWeatherService({latitude:config.weatherLatitude,longitude:config.weatherLongitude});
  stocks ??= createStockService({watchlist:config.stocks});
  async function persistedPublic(resource,key,read,maxAge) {
    const cacheInput={account:'public',resource,key};
    try {
      const data=await read();
      if(resource==='stocks' && data.quotes?.some(q=>q.error))throw new Error('partial_quotes');
      try{store.cachePut({...cacheInput,data})}catch{return {...data,cacheWarning:'本地缓存保存失败'}}
      return data;
    }catch(error){
      const cached=store.cacheGet(cacheInput);
      if(cached && Date.now()-Date.parse(cached.updatedAt)<maxAge)return {...cached.data,stale:true,cachedAt:cached.updatedAt};
      if(resource==='stocks' && error.message==='partial_quotes')return read();
      throw error;
    }
  }
  const server = createServer(async (request, response) => {
    const reply = (status, data, headers = {}) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
      response.end(JSON.stringify(data));
    };
    try {
      const pathname = new URL(request.url || '/', 'http://127.0.0.1').pathname;
      const local = isLocalGatewayRequest(request);
      if (frontend && pathname !== '/health' && await frontend(pathname, request.method, response)) return;
      if (['/api/storage','/api/wecom'].includes(pathname) && request.method === 'POST') {
        if(!local || !isLocalRequest(request))return reply(403,{error:'Invalid request'});
        let body='';for await(const chunk of request){body+=chunk;if(Buffer.byteLength(body)>4000000)return reply(413,{error:'Request too large'});}
        let input;try{input=JSON.parse(body)}catch{return reply(400,{error:'Invalid JSON'})}
        if(!input || typeof input!=='object' || Array.isArray(input))return reply(400,{error:'Invalid input'});
        if(pathname==='/api/wecom') {
          const {operation,...args}=input;
          try{return reply(200,await wecom.call(operation,args))}
          catch(error){const code=error.code || error.message;return reply(503,{code:typeof code==='string' && /^[a-z_]{1,80}$/.test(code)?code:'connector_unavailable'});}
        }
        // Connector caches and receipts are exclusively written by backend workflows.
        const operations={'import':()=>store.importLegacy(input),'tasks.patch':()=>store.patchTasks(input),'tasks.list':()=>({tasks:store.tasks()})};
        if(!Object.hasOwn(operations,input.operation))return reply(400,{error:'Unknown operation'});
        return reply(200,operations[input.operation]());
      }
      if (request.method !== 'GET') return reply(405, { error: 'Method not allowed' }, { Allow: 'GET' });
      if (pathname === '/api/workbench-config') {
        const {weatherCity, weatherLatitude, weatherLongitude, stockWatchlist} = values;
        return reply(200, local
          ? { values, personalStorage: 'sqlite' }
          : { values: {weatherCity, weatherLatitude, weatherLongitude, stockWatchlist}, personalStorage: 'browser' });
      }
      if (pathname === '/health' || pathname === '/api/health') {
        return reply(200, local ? health.snapshot() : { status: 'ok', app: 'personal-workbench' });
      }
      if (pathname === '/api/stocks') return reply(200, await persistedPublic('stocks',JSON.stringify(config.stocks.map(s=>s.secid)),()=>stocks.getQuotes(),7*86400000));
      if (pathname !== '/api/weather') return reply(404, { error: 'Not found' });
      try {
        return reply(200, await persistedPublic('weather',JSON.stringify([config.weatherLatitude,config.weatherLongitude]),()=>weather.getForecast(),86400000));
      } catch {
        return reply(503, { error: '天气暂时无法更新，请稍后重试。' });
      }
    } catch(error) {
      return reply(error.status || 500, { error: '服务暂时不可用。' });
    }
  });
  server.once('close',()=>store.close());
  return server;
}
