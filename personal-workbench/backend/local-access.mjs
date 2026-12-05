// Personal data and connector effects are local-only until the app has a remote-user auth contract.
export function isLocalRequest(request) {
  if(request.headers['x-workbench-request']!=='1' || !request.headers['content-type']?.startsWith('application/json'))return false;
  if(request.headers['sec-fetch-site']==='cross-site')return false;
  try {
    const origin=new URL(request.headers.origin);
    return origin.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(origin.hostname) && !origin.username && !origin.password;
  }catch{return false;}
}
