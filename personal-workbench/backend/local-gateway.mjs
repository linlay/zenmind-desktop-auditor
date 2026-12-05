// Personal tools must not expose host capabilities through a published/LAN gateway.
export function isLocalGatewayRequest(req) {
 const local=value=>typeof value==='string'&&/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(value);
 // The Platform web gateway sets this header for every published business request.
 if(req.headers['x-webapp-auth-mode']!==undefined)return false;
 if(!local(req.headers.host)||req.headers['sec-fetch-site']==='cross-site')return false;
 if(req.headers['x-forwarded-host']!==undefined&&!local(req.headers['x-forwarded-host']))return false;
 if(req.headers.origin){try{const u=new URL(req.headers.origin);if(u.protocol!=='http:'||!local(u.host))return false;}catch{return false;}}
 return true;
}
