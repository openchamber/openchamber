const faultAsset='chat-error-boundary-GI6QAgvT.js';
const faultDigest='d45179934d081fd13c0e0416cf19d43ae5acaddc12aefb39087b6427be6a1d18';
export function kind(message){
  if(/does not provide an export|Fixture load failed/i.test(message))return 'fixture-module';
  if(/RuntimeAPIProvider|I18nProvider|SyncProvider|ChildStoreManager not initialized/i.test(message))return 'provider';
  if(/validateDOMNesting|cannot be a (?:child|descendant)|hydration|nested (?:button|form)/i.test(message))return 'dom';
  if(/bootstrap|session.warming/i.test(message))return 'bootstrap';
  if(/OpencodeApiError|filesystem home|Failed to (?:load location|inspect sessions|update shared settings|normalize OpenCode)|Failed to fetch|unexpected status/i.test(message))return 'api';
  return 'other';
}
export function classifyDiagnostics(entries,context){
  let accepted=0;
  const notes=[];
  const assetFrame=frame=>frame.url?.endsWith('/assets/'+faultAsset)&&frame.lineNumber===2&&frame.columnNumber===699;
  for(const [index,event] of entries.entries()){
    const {method,level,message,stack}=event;
    const category=kind(message);
    if(method!=='Runtime.exceptionThrown'&&!['error','warning','assert'].includes(level)&&category==='other')continue;
    const exception=method==='Runtime.exceptionThrown';
    const ownsStack=stack?.some(f=>f.url?.split('/').at(-1)?.startsWith(context.unit+'-')||f.url?.endsWith('/'+context.unit+'.js'))??false;
    const first=message.split('\n')[0];
    const acceptedFault=context.side==='react'&&context.id==='chat-error-boundary-open-details'&&context.assetDigest===faultDigest&&
      index<context.bootDiagnosticCount&&first==='Error: Failed A'&&(assetFrame(stack?.[0]??{})||event.errorObject&&/^    at .*\(http:\/\/127\.0\.0\.1:\d+\/assets\/chat-error-boundary-GI6QAgvT\.js:3:700\)$/.test(message.split('\n')[1]??''))&&accepted===0;
    if(acceptedFault)accepted++;
    const scope=acceptedFault?'expected-fixture':ownsStack||category==='provider'||category==='fixture-module'?'fixture':exception?'unresolved-exception':category==='api'||category==='bootstrap'?'runtime-service':'unresolved';
    notes.push({...event,category,scope,stage:index<context.bootDiagnosticCount?'boot':'after-boot'});
  }
  return {clean:notes.every(n=>n.scope==='expected-fixture'),notes};
}
