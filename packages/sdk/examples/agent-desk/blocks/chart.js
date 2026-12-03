(()=>{var g="openchamber.sdk",_=1;var Qe=`
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [data-oc-scrolling] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [data-oc-scrolling] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [data-oc-scrolling]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [data-oc-scrolling] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;function Ye(e){let r=e.documentElement;if(r.hasAttribute("data-oc-scrollbar-activity"))return;r.setAttribute("data-oc-scrollbar-activity","");let s=new WeakMap;e.addEventListener("scroll",(i)=>{let u=i.target===e?r:i.target;if(!(u instanceof Element))return;if(!u.hasAttribute("data-oc-scrolling"))u.setAttribute("data-oc-scrolling","");let m=s.get(u);if(m!==void 0)clearTimeout(m);s.set(u,setTimeout(()=>{s.delete(u),u.removeAttribute("data-oc-scrolling")},1000))},{capture:!0,passive:!0})}var $o=`(${Ye.toString()})(document);`;var Ze=128,et=65536;var be=128;var Ae=65536;var tt=8000,ot=192000,rt=120000;var Jt=(e)=>{let r=[],s=0,i=0;return{push:(u)=>{r.push(u),i+=u.length;while(i-s>e&&r.length>1){let m=r.shift();i-=m?.length??0,s=0}},pull:(u)=>{let m=0;while(m<u.length&&r.length>0){let T=r[0],d=Math.min(u.length-m,T.length-s);if(u.set(T.subarray(s,s+d),m),m+=d,s+=d,s>=T.length)r.shift(),i-=T.length,s=0}u.fill(0,m)},clear:()=>{r.length=0,s=0,i=0},get size(){return i-s}}};var eo=/^[a-z][a-z0-9-]{0,39}$/;var Qt=(e)=>Object(e)===e&&!Array.isArray(e),st=(e,r)=>Object.keys(e).every((s)=>r.includes(s)),Yt=(e)=>String(e)===e&&e.length>=1&&e.length<=60,Zt=(e)=>String(e)===e&&e.length>=1&&e.length<=80,to=(e)=>{if(!Array.isArray(e)||e.length>4)return!1;let r=new Set;for(let s of e){if(!Qt(s)||!eo.test(s.id)||!Yt(s.label))return!1;if(s.disabled!==void 0&&s.disabled!==!0&&s.disabled!==!1)return!1;if(r.has(s.id))return!1;if(r.add(s.id),s.kind==="button"){if(!st(s,["kind","id","label","disabled"]))return!1;continue}if(s.kind!=="select"||!st(s,["kind","id","label","value","options","disabled"]))return!1;if(!Zt(s.value)||!Array.isArray(s.options)||s.options.length<1||s.options.length>16)return!1;let i=new Set;for(let u of s.options){if(!Qt(u)||!st(u,["value","label"])||!Zt(u.value)||!Yt(u.label)||i.has(u.value))return!1;i.add(u.value)}if(!i.has(s.value))return!1}return!0};var oo=["{id}","{segment}","{segments+}"];var Pr=new Set(oo);var ro=["turn-finished","turn-failed","permission-asked","question-asked","turn-started","session-created","session-archived","session-deleted"];var Nr=new Set(ro);var Oe=20000000,xe=256;var nt=(e)=>("bytes"in e)?e.bytes.byteLength:e.content.length,so=(e,r)=>{if(e.path!==r.path||e.readOnly!==r.readOnly)return!1;if(e.encoding==="text"||r.encoding==="text")return e.encoding==="text"&&r.encoding==="text"&&e.content===r.content;if(e.bytes.byteLength!==r.bytes.byteLength)return!1;for(let s=0;s<e.bytes.byteLength;s+=1)if(e.bytes[s]!==r.bytes[s])return!1;return!0};var no=/^[A-Za-z0-9_-]{1,80}$/;var io=["left","right","top","bottom"];var ao=(e,r=0,s={remaining:16000})=>{if(--s.remaining<0||r>=32)return!1;if(e===null)return!0;let i=Array.isArray(e)?e:Object(e)===e?Object.values(e):[];for(let u of i)if(!ao(u,r+1,s))return!1;return!0},it=(e)=>{if(e===null||e===!0||e===!1)return!0;if(Array.isArray(e))return Object.keys(e).every((r)=>/^(0|[1-9]\d*)$/.test(r)&&Number(r)<e.length)&&e.every(it);if(Object(e)===e){let r=Object.getPrototypeOf(e);return(r===null||r===Object.prototype)&&Object.values(e).every(it)}return String(e)===e||Number.isFinite(e)},at=(e)=>{try{if(String(e.id)!==e.id||!no.test(e.id)||!Number.isFinite(e.anchor.x)||Math.abs(e.anchor.x)>1e5||!Number.isFinite(e.anchor.y)||Math.abs(e.anchor.y)>1e5||!Number.isFinite(e.anchor.width)||!Number.isFinite(e.anchor.height)||e.anchor.width<=0||e.anchor.height<=0||e.anchor.width>1e5||e.anchor.height>1e5||!Number.isInteger(e.width)||e.width<160||e.width>640||!Number.isInteger(e.height)||e.height<48||e.height>480||e.side!==void 0&&!io.includes(e.side)||e.focus!==void 0&&e.focus!==!0&&e.focus!==!1||!ao(e.data)||!it(e.data))return!1;return JSON.stringify(e.data).length<=16000}catch{return!1}};var uo=/^[0-9a-f]{7,64}$/i,co=(e)=>uo.test(e),ut=255,lo=(e,r,s)=>({openSurface:(i,u)=>e({channel:g,v:_,type:"open-surface",id:r(),payload:u===void 0?{surfaceId:i}:{surfaceId:i,options:u}}),openCommit:(i)=>co(i)?e({channel:g,v:_,type:"open-commit",id:r(),payload:{sha:i}}):s("Commit id must be 7 to 64 hex characters."),openWalkthrough:({base:i})=>{let u=i.trim();if(!u||u.length>ut)return s(`Base must contain 1 to ${ut} characters.`);return e({channel:g,v:_,type:"open-walkthrough",id:r(),payload:{base:u}})}});var lt=2000;var So=["file","directory","other","missing"],pt=(e)=>Boolean(e&&"sessionId"in e),dt=(e)=>Boolean(e&&"sent"in e&&!("sessionId"in e));var Ce=500,ke=32000,Eo=16000,go=128,_o=200,Ie=2000,To=16000,mo=80,Ro=200,fo=16000;var yo=2000;var St=20000,Pe=1024,Ge=2000000;var Me=64000,Ue=8000,Et=4000;var gt=960000;var ho=999,vo=1e4,Se=500,bo=["HOST_UNAVAILABLE","HOST_TIMEOUT","HOST_REJECTED","DISCONNECTED","DISABLED","BAD_PATH","NO_INTEGRATION","NO_SERVICE","SERVICE_FAILED","REQUEST_FAILED","RESPONSE_TOO_LARGE","NO_SESSION","SESSION_BUSY","NOT_GRANTED","NO_DIRECTORY","NOT_FOUND","FILE_TOO_LARGE","DENIED","NO_MODEL","MODEL_FAILED","UNSUPPORTED"],Ao=["stopped","starting","ready","failed"],tr=new Set(bo),Oo=(e)=>tr.has(e),xo=(e)=>e&&Oo(e)?e:"HOST_REJECTED",oe=(e)=>{if(e===void 0)return!1;if(e===null||e===!0||e===!1)return!0;if(String(e)===e)return!0;if(Number(e)===e)return Number.isFinite(e);if(Array.isArray(e))return e.every(oe);if(Object(e)===e)return Object.values(e).every(oe);return!1},Co=(e)=>oe(e)&&JSON.stringify(e).length<=fo,po=(e)=>e?.trim().slice(0,Ro)??"",K=(e)=>{let r=e.id.trim().slice(0,go),s=e.title.trim().slice(0,_o),i=e.url.trim().slice(0,Ie),u=e.text?.trim().slice(0,To),m=e.author?.trim().slice(0,mo),T=e.kind==="pull"?"pull":"issue",d={providerId:e.providerId.trim(),id:r,title:s||r,url:i,kind:T};if(u)d.text=u;if(m)d.author=m;if(T==="pull"){let C=po(e.branches?.head),D=po(e.branches?.base);if(C&&D)d.branches={head:C,base:D}}if(Co(e.data))d.data=e.data;return d},_t=(e)=>{let r=K(e);if(e.projectId)r.projectId=e.projectId;if(e.navigation)r.navigation=e.navigation;if(e.worktree)r.worktree=e.worktree;return r},Tt=(e)=>{let r={text:e.text.trim().slice(0,Eo)};if(e.send)r.send=!0;return r},mt=(e)=>{if(e===null||!Number.isFinite(e))return null;return Math.min(ho,Math.max(0,Math.round(e)))},Rt=(e)=>{if(!Number.isFinite(e))return 0;return Math.min(vo,Math.max(0,Math.ceil(e)))};var re=(e)=>e.length>0&&e.length<=Pe&&!e.includes("\x00")&&!e.includes("\\");var we=(e)=>{if(!e.startsWith("/")||e.includes("\x00")||e.includes("\\")||e.includes("://"))return!1;if(e.length>yo)return!1;return!e.split("/").some((s)=>s==="."||s==="..")},or=new Set(Ao),ft=(e)=>Boolean(e&&"status"in e&&or.has(String(e.status))&&!("body"in e)),Ne=(e)=>Boolean(e&&"status"in e&&"body"in e&&Number.isInteger(e.status)),yt=(e)=>Boolean(e&&"content"in e&&String(e.content)===e.content),ht=(e)=>Boolean(e&&"written"in e&&e.written===!0),vt=(e)=>Boolean(e&&"entries"in e&&Array.isArray(e.entries)),rr=new Set(So),bt=(e)=>Boolean(e&&"kind"in e&&"size"in e&&rr.has(String(e.kind))&&Number.isFinite(e.size)),At=(e)=>Boolean(e&&"text"in e&&String(e.text)===e.text&&!("status"in e)),sr=new Set(["workspace","shells","ready","directory","session","connection","settings","session-lifecycle","item","resolve","action","service-event","status-control-event","popover-closed","file-open","file-snapshot","file-saved","generate-late","microphone-audio","microphone-ended"]),nr=(e)=>Object(e)===e?e:null,ct=(e)=>String(e)===e&&e.length>0,ir=(e)=>{if(!ct(e.id))return null;if(e.ok===!0){let r={channel:g,v:_,type:"result",id:e.id,ok:!0};if(Object(e.payload)===e.payload)r.payload=e.payload;return r}if(e.ok===!1&&ct(e.error))return{channel:g,v:_,type:"result",id:e.id,ok:!1,error:e.error,code:xo(ct(e.code)?e.code:void 0)};return null},Ot=(e)=>{let r=nr(e);if(!r||r.channel!==g||r.v!==_)return null;if(r.type==="result")return ir(r);if(!sr.has(String(r.type))||Object(r.payload)!==r.payload)return null;return r};var ko=(e,r,s,i)=>{let u={channel:g,v:_},m=(d)=>d!==void 0&&(!d.trim()||d.length>1024),T=()=>s("UNSUPPORTED","This OpenChamber cannot target a session or remove a link.");return{sessionLink:(d)=>{if(m(d.sessionId))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(d.sessionId!==void 0&&!i())return T();return e({...u,type:"session-link",id:r(),payload:{...K(d),sessionId:d.sessionId}})},sessionUnlink:({url:d,sessionId:C})=>{if(m(C))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(!i())return T();let D=d.trim().slice(0,Ie);if(!D)return s("BAD_PATH","A link URL is required.");return e({...u,type:"session-unlink",id:r(),payload:{url:D,sessionId:C}})}}};var Io=(e)=>{if(!e||Object(e)!==e)return!1;let r=e;if(r.kind==="image"){let s=String(r.mime),i=String(r.dataUrl),u=r.background===null?null:String(r.background);return s===r.mime&&s.length>0&&i===r.dataUrl&&i.startsWith("data:")&&(u===null||u===r.background)}if(r.kind==="symbol"){let s=String(r.symbol),i=r.color===null?null:String(r.color);return s===r.symbol&&s.length>0&&(i===null||i===r.color)}return!1};var Po=(e,r,s,i)=>{let u={channel:g,v:_},m=async(T)=>{if(T.kind!=="projects")s(T.projectId);let d=await e({...u,type:"workspace-read",id:r(),payload:T});if(!d||!("kind"in d)||!("state"in d)||d.kind!==T.kind)return i("Host did not return workspace data.");return d};return{listProjects:async()=>{let T=await m({kind:"projects"});if(T.kind!=="projects")return i("Expected projects.");return T},getProjectIcon:async(T)=>{s(T);let d=await e({...u,type:"project-icon",id:r(),payload:{projectId:T}});if(!Io(d))return i("Host did not return a project icon.");return d},listWorktrees:async(T)=>{let d=await m({kind:"worktrees",projectId:T});if(d.kind!=="worktrees")return i("Expected worktrees.");return d},listSessions:async(T)=>{let d=await m({kind:"sessions",projectId:T});if(d.kind!=="sessions")return i("Expected sessions.");return d}}};var Go=(e)=>("key"in e)&&("metaKey"in e)&&("ctrlKey"in e),ar=(e)=>(e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s";class l extends Error{code;constructor(e,r){super(r);this.name="HostRequestError",this.code=e}}var Mo=()=>Promise.reject(new l("BAD_PATH",'Request path must start with "/" and stay on the declared origin.')),Le=()=>Promise.reject(new l("BAD_PATH",`File path must be 1 to ${Pe} characters without NUL or backslash.`)),De=(e)=>{if(e===void 0)return;if(Object(e)!==e||Array.isArray(e)||e.scope!==void 0&&e.scope!=="instance"&&e.scope!=="device")throw new l("HOST_REJECTED",'Storage scope must be "instance" or "device".');return e.scope==="device"?"device":void 0},E=(e)=>(e.value+=1,`oc-${e.value}`),xt=(e={})=>{let r=e.target??("window"in globalThis?window:null);if(!r)throw new l("HOST_UNAVAILABLE","No window. connectHost runs in a browser frame.");let s=e.acceptSource??((t)=>t===r.parent),i=e.requestTimeoutMs??St,u=new Set,m=new Set,T=new Set,d=new Set,C=new Set,D=new Set,ie=new Set,ge=new Set,_e=new Set,Te=new Set,me=new Set,Q=new Set,qe=[],ae=null,ue=null,Re=new Set,fe=new Set,ce=null,le=null,Ke=!1,Y=new Map,Z=new Map,ee=new Map,H=!1,S={value:0},p=null,V=null,pe=!1,de=!1,Dt=null,w=null,Ht=(t)=>{if(!t)return null;return{sessionId:t.id,phase:t.busy?"started":"completed"}},M=(t)=>{r.parent.postMessage(t,"*")},Bt=()=>{if(H||r.parent===r||Q.size===0||p?.features?.lateGenerateResults!==!0)return;M({channel:g,v:_,type:"generate-late-listen"})},y=(t,o)=>{for(let c of t)try{c(o)}catch(a){console.error(a)}},Ft=(t)=>{if(!(t instanceof MessageEvent))return;if(!s(t.source))return;let o=Ot(t.data);if(!o)return;if(o.type==="workspace"){let a=Z.get(o.payload.subscriptionId);if(a)y([a],o.payload.snapshot);return}if(o.type==="shells"){let a=ee.get(o.payload.subscriptionId);if(a)y([a],o.payload.snapshot);return}if(o.type==="microphone-audio"){w?.queue.push(o.payload.samples);return}if(o.type==="microphone-ended"){let a=w;if(!a)return;w=null,a.release(),y(a.endedListeners,o.payload.reason);return}if(o.type==="ready"){if(p=o.payload,V=Ht(o.payload.session),y(u,o.payload),y(m,o.payload.directory),y(T,o.payload.session),V)y(d,V);if(y(C,o.payload.connection),y(D,o.payload.settings),y(ie,o.payload.item),o.payload.block)y(ge,o.payload.block);Bt();return}if(o.type==="service-event"){y(_e,o.payload);return}if(o.type==="generate-late"){if(Q.size===0)qe.push(o.payload);else y(Q,o.payload);return}if(o.type==="directory"){if(p)p={...p,directory:o.payload.directory};y(m,o.payload.directory);return}if(o.type==="session"){if(p)p={...p,session:o.payload.session};if(!o.payload.session)V=null;else if(V?.sessionId!==o.payload.session.id)V=Ht(o.payload.session);y(T,o.payload.session);return}if(o.type==="session-lifecycle"){V=o.payload,y(d,o.payload);return}if(o.type==="connection"){if(p)p={...p,connection:o.payload.connection};y(C,o.payload.connection);return}if(o.type==="settings"){if(p)p={...p,settings:o.payload.settings};y(D,o.payload.settings);return}if(o.type==="item"){if(p)p={...p,item:o.payload.item};y(ie,o.payload.item);let a=t.ports[0];a?.postMessage(null),a?.close();return}if(o.type==="status-control-event"){y(Te,o.payload);return}if(o.type==="popover-closed"){y(me,o.payload);return}if(o.type==="action"){let a=(f)=>{if(!H)M({channel:g,v:_,type:"action-result",id:o.id,payload:f})},R=ue;if(!R){a({ok:!1,error:"This extension does not handle background actions."});return}Promise.resolve().then(()=>R(o.payload)).then(()=>a({ok:!0}),(f)=>{let h=(f instanceof Error?f.message:String(f)).trim();a({ok:!1,error:(h||"Action failed.").slice(0,Se)})});return}if(o.type==="file-open"){let a=o.payload;if(le&&so(le,a))return;le=a,y(Re,o.payload);return}if(o.type==="file-saved"){y(fe,o.payload.version);return}if(o.type==="file-snapshot"){let a=(h)=>{if(!H)M({channel:g,v:_,type:"file-snapshot-result",id:o.id,payload:h})},R=(h)=>a({error:(h.trim()||"Could not read the edited file.").slice(0,Se)}),f=ce;if(!f){R("This extension does not edit files.");return}Promise.resolve().then(()=>f(o.payload.purpose)).then((h)=>{if(nt(h)>Oe){R(`The file is over ${Oe} ${"bytes"in h?"bytes":"characters"}.`);return}if(h.version.length>xe){R(`The snapshot version is over ${xe} characters.`);return}a({snapshot:"bytes"in h?{bytes:h.bytes,version:h.version}:{content:h.content,version:h.version}})},(h)=>R(h instanceof Error?h.message:String(h)));return}if(o.type==="resolve"){let a=(f)=>{M({channel:g,v:_,type:"resolve-result",id:o.id,payload:f})},R=ae;if(!R){a({error:"This extension does not resolve commands."});return}Promise.resolve().then(()=>R(o.payload)).then((f)=>a({item:f?K(f):null}),(f)=>{let h=(f instanceof Error?f.message:String(f)).trim();a({error:(h||"Command failed.").slice(0,Se)})});return}let c=Y.get(o.id);if(!c)return;if(clearTimeout(c.timer),Y.delete(o.id),o.ok){c.resolve(o.payload);return}c.reject(new l(o.code,o.error))};r.addEventListener("message",Ft),M({channel:g,v:_,type:"hello"});let k=(t,o=i)=>{if(H||r.parent===r)return Promise.reject(new l("HOST_UNAVAILABLE","No host frame. This page is not in an iframe."));return new Promise((c,a)=>{let R=setTimeout(()=>{Y.delete(t.id),a(new l("HOST_TIMEOUT","Host did not answer in time."))},o);Y.set(t.id,{resolve:c,reject:a,timer:R}),M(t)})},x=(t)=>k(t).then(()=>{return}),O={channel:g,v:_},je=(t)=>{if(!H&&r.parent!==r)M(t)},Vt=()=>je({...O,type:"file-save"}),ze=()=>{if(!H&&r.parent!==r)M({...O,type:"microphone-close",id:E(S)})},Wo=async()=>{if(w)throw new l("HOST_REJECTED","The microphone is already open in this frame.");if(p?.features?.microphone!==!0)throw new l("UNSUPPORTED","This OpenChamber cannot share the microphone with extensions.");let t=globalThis.AudioContext;if(typeof t!=="function")throw new l("UNSUPPORTED","This frame has no Web Audio.");let o=new t;if(o.sampleRate<tt||o.sampleRate>ot)throw o.close().catch(()=>{return}),new l("UNSUPPORTED",`Audio at ${o.sampleRate} Hz is not supported.`);let c=o.state==="suspended"?o.resume().catch(()=>{return}):void 0,a=Jt(Math.round(o.sampleRate/4)),R=o.createScriptProcessor(1024,1,1);R.onaudioprocess=(L)=>a.pull(L.outputBuffer.getChannelData(0));let f=o.createMediaStreamDestination();R.connect(f);let h=new Set,te={queue:a,endedListeners:h,release:()=>{R.onaudioprocess=null,R.disconnect(),a.clear();for(let L of f.stream.getTracks())L.stop();o.close().catch(()=>{return})}};w=te;try{let L=await k({...O,type:"microphone-open",id:E(S),payload:{sampleRate:o.sampleRate}},rt);if(!L||!("opened"in L)||L.opened!==!0)throw new l("HOST_REJECTED","Host did not open the microphone.");if(await c,w!==te)throw new l("DISCONNECTED","The microphone closed while it was opening.")}catch(L){if(w===te)w=null;throw te.release(),ze(),L}return{stream:f.stream,close:()=>{if(w!==te)return;w=null,te.release(),ze()},onEnded:(L)=>(h.add(L),()=>{h.delete(L)})}},Wt=(t)=>{if(!Go(t)||!ar(t))return;t.preventDefault(),Vt()},Xt=(t)=>{if(!Go(t)||t.key!=="Escape"||p?.surface!=="popover"||!p.popover)return;t.preventDefault(),jt(p.popover.id,"escape").catch(()=>{return})},ye=()=>{let t=p?.surface==="popover"?p.popover:void 0;if(!t)return;let o=pe||de;if(Dt===o)return;Dt=o,zt(t.id,o).catch(()=>{return})},he=()=>{if(p?.surface!=="popover"||pe)return;pe=!0,ye()},$t=(t)=>{if(p?.surface!=="popover"||t.relatedTarget!==null||!pe)return;pe=!1,ye()},qt=()=>{if(p?.surface!=="popover"||de)return;de=!0,ye()},Kt=()=>{if(p?.surface!=="popover"||!de)return;de=!1,ye()},B=(t,o=1024)=>{if(!t.trim()||t.length>o)throw new l("HOST_REJECTED",`Identity must contain 1 to ${o} characters.`)},Je=async(t,o)=>{if(t.kind!=="projects")B(t.projectId);let c=E(S);Z.set(c,o);try{await x({...O,type:"workspace-subscribe",id:E(S),payload:{subscriptionId:c,query:t}})}catch(a){if(Z.delete(c),!H)M({...O,type:"workspace-unsubscribe",id:E(S),payload:{subscriptionId:c}});throw a}return()=>{if(!Z.delete(c)||H)return;M({...O,type:"workspace-unsubscribe",id:E(S),payload:{subscriptionId:c}})}},Xo=async(t,o)=>{if(t.kind==="session")B(t.sessionId);if(t.kind==="project")B(t.projectId);let c=E(S);ee.set(c,o);try{await x({...O,type:"shells-subscribe",id:E(S),payload:{subscriptionId:c,scope:t}})}catch(a){if(ee.delete(c),!H)M({...O,type:"shells-unsubscribe",id:E(S),payload:{subscriptionId:c}});throw a}return()=>{if(!ee.delete(c)||H)return;M({...O,type:"shells-unsubscribe",id:E(S),payload:{subscriptionId:c}})}},ve=async(t)=>{if("key"in t&&(t.key.length===0||t.key.length>Ze))throw new l("HOST_REJECTED","Storage key must contain 1 to 128 characters.");if(t.op==="set"&&!oe(t.value))throw new l("HOST_REJECTED","Storage values must be JSON.");if(t.op==="set"&&new TextEncoder().encode(JSON.stringify(t.value)).length>et)throw new l("HOST_REJECTED","Storage value exceeds 64 KiB.");if(t.scope==="device"&&p?.features?.deviceStorage!==!0)throw new l("UNSUPPORTED","This host does not support device storage.");let o=await k({...O,type:"storage",id:E(S),payload:t});if(!o||!("storage"in o)||o.op!==t.op)throw new l("HOST_REJECTED","Host did not return storage data.");return o},jt=(t,o)=>p?.features?.popovers!==!0&&!(p?.surface==="popover"&&p.popover?.id===t)?Promise.reject(new l("UNSUPPORTED","This host does not support popovers.")):x({...O,type:"popover-close",id:E(S),payload:o?{id:t,reason:o}:{id:t}}),zt=(t,o)=>p?.features?.popovers!==!0&&!(p?.surface==="popover"&&p.popover?.id===t)?Promise.reject(new l("UNSUPPORTED","This host does not support popovers.")):x({...O,type:"popover-anchor",id:E(S),payload:{id:t,active:o}});return r.addEventListener("keydown",Xt,!0),r.addEventListener("pointerover",he),r.addEventListener("pointermove",he),r.addEventListener("pointerout",$t),r.addEventListener("focus",qt),r.addEventListener("blur",Kt),{onAction:(t)=>(ue=t,()=>{if(ue===t)ue=null}),...Po(k,()=>E(S),B,(t)=>Promise.reject(new l("HOST_REJECTED",t))),onProjects:(t)=>Je({kind:"projects"},(o)=>{if(o.kind==="projects")t(o)}),onWorktrees:(t,o)=>Je({kind:"worktrees",projectId:t},(c)=>{if(c.kind==="worktrees")o(c)}),onSessions:(t,o)=>Je({kind:"sessions",projectId:t},(c)=>{if(c.kind==="sessions")o(c)}),onRunningShells:(t,o)=>Xo(t,o),readShellOutput:async(t,o)=>{B(t,be);let c=o?.cursor;if(c!==void 0&&(!Number.isInteger(c)||c<0))throw new l("HOST_REJECTED","Shell output cursor must be a non-negative integer.");let a=o?.tailBytes;if(a!==void 0&&(!Number.isInteger(a)||a<1||a>Ae))throw new l("HOST_REJECTED",`Shell output tailBytes must be an integer between 1 and ${Ae}.`);let f=await k({...O,type:"shell-output",id:E(S),payload:{shellId:t,cursor:c,tailBytes:a}});if(!f||typeof f.output!=="string"||!Number.isFinite(f.cursor))throw new l("HOST_REJECTED","Host did not return shell output.");return f},stopShell:async(t)=>{if(B(t,be),(await k({...O,type:"shell-stop",id:E(S),payload:{shellId:t}}))?.stopped!==!0)throw new l("HOST_REJECTED","Host did not stop the shell.");return{stopped:!0}},openSession:async(t,o)=>{B(t),await x({...O,type:"open-session",id:E(S),payload:{sessionId:t,messageId:o?.messageId}})},storage:{get:async(t,o)=>{let c=De(o),a={op:"get",key:t};if(c)a.scope=c;let R=await ve(a);return R.op==="get"&&R.found?R.value:void 0},set:async(t,o,c)=>{let a=De(c),R={op:"set",key:t,value:o};if(a)R.scope=a;await ve(R)},delete:async(t,o)=>{let c=De(o),a={op:"delete",key:t};if(c)a.scope=c;await ve(a)},keys:async(t)=>{let o=De(t),c={op:"keys"};if(o)c.scope=o;let a=await ve(c);if(a.op!=="keys")throw new l("HOST_REJECTED","Expected storage keys.");return a.keys}},onReady:(t)=>{if(u.add(t),p)t(p);return()=>{u.delete(t)}},onDirectory:(t)=>{if(m.add(t),p)t(p.directory);return()=>{m.delete(t)}},onSession:(t)=>{if(T.add(t),p)t(p.session);return()=>{T.delete(t)}},onSessionLifecycle:(t)=>{if(d.add(t),V)t(V);return()=>{d.delete(t)}},onConnection:(t)=>{if(C.add(t),p)t(p.connection);return()=>{C.delete(t)}},onSettings:(t)=>{if(D.add(t),p)t(p.settings);return()=>{D.delete(t)}},onItem:(t)=>{if(ie.add(t),p)t(p.item);return()=>{ie.delete(t)}},onBlock:(t)=>{if(ge.add(t),p?.block)t(p.block);return()=>{ge.delete(t)}},onServiceEvent:(t)=>(_e.add(t),()=>{_e.delete(t)}),onStatusControl:(t)=>(Te.add(t),()=>{Te.delete(t)}),onPopoverClosed:(t)=>(me.add(t),()=>{me.delete(t)}),setStatusControls:(t)=>{if(p?.features?.statusControls!==!0)return Promise.reject(new l("UNSUPPORTED","This host does not support status controls."));if(!to(t))return Promise.reject(new l("HOST_REJECTED","Status controls must have unique bounded ids and valid selected options."));return x({...O,type:"status-controls",id:E(S),payload:{controls:t}})},openPopover:(t)=>{if(p?.features?.popovers!==!0)return Promise.reject(new l("UNSUPPORTED","This host does not support popovers."));if(!at(t))return Promise.reject(new l("HOST_REJECTED","Popover requests need bounded geometry and JSON data."));return x({...O,type:"popover-open",id:E(S),payload:t})},closePopover:jt,setPopoverAnchorActive:zt,onResolve:(t)=>(ae=t,()=>{if(ae===t)ae=null}),toast:(t)=>{let o=t.message.trim();if(!o||o.length>Ce)return Promise.reject(new l("HOST_REJECTED",`Toast message must contain 1 to ${Ce} characters.`));if(t.copy&&t.copy!==!0&&(!t.copy.text.length||t.copy.text.length>ke))return Promise.reject(new l("HOST_REJECTED",`Toast copy text must contain 1 to ${ke} characters.`));return x({channel:g,v:_,type:"toast",id:E(S),payload:{...t,message:o}})},openUrl:(t)=>x({channel:g,v:_,type:"open-url",id:E(S),payload:{url:t}}),...lo(x,()=>E(S),(t)=>Promise.reject(new l("HOST_REJECTED",t))),answerBlock:(t)=>x({channel:g,v:_,type:"block-answer",id:E(S),payload:{text:t.trim().slice(0,lt)}}),writeClipboard:(t)=>x({channel:g,v:_,type:"clipboard-write",id:E(S),payload:{text:t}}),compose:(t)=>x({channel:g,v:_,type:"compose",id:E(S),payload:t}),attach:(t)=>x({channel:g,v:_,type:"attach",id:E(S),payload:K(t)}),startSession:async(t)=>{if(t.projectId!==void 0)B(t.projectId);let o=t.worktree;if(o&&o!==!0)if(o.kind==="existing")B(o.directory);else{if(o.name!==void 0)B(o.name,200);if(o.baseBranch!==void 0)B(o.baseBranch,200)}let c=await k({channel:g,v:_,type:"start-session",id:E(S),payload:_t(t)},e.requestTimeoutMs??180000);if(!pt(c))throw new l("HOST_REJECTED","Host did not return a session.");return c},prompt:(t)=>k({channel:g,v:_,type:"prompt",id:E(S),payload:Tt(t)}).then((o)=>{if(!dt(o))throw new l("HOST_REJECTED","Host did not return a prompt result.");return o}),...ko(x,()=>E(S),(t,o)=>Promise.reject(new l(t,o)),()=>p?.features?.sessionLinks===!0),close:()=>x({channel:g,v:_,type:"close",id:E(S)}),oauthStart:()=>x({channel:g,v:_,type:"oauth-start",id:E(S)}),oauthDisconnect:()=>x({channel:g,v:_,type:"oauth-disconnect",id:E(S)}),request:(t)=>(we(t.path)?k({channel:g,v:_,type:"request",id:E(S),payload:t}):Mo()).then((o)=>{if(!Ne(o))throw new l("HOST_REJECTED","Host request result was empty.");return o}),serviceRequest:(t)=>(we(t.path)?k({channel:g,v:_,type:"service-request",id:E(S),payload:t}):Mo()).then((o)=>{if(!Ne(o))throw new l("HOST_REJECTED","Host service request result was empty.");return o}),serviceStatus:()=>k({channel:g,v:_,type:"service-status",id:E(S)}).then((t)=>{if(!ft(t))throw new l("HOST_REJECTED","Host did not return service status.");return t}),readFile:(t)=>(re(t)?k({channel:g,v:_,type:"file-read",id:E(S),payload:{path:t}}):Le()).then((o)=>{if(!yt(o))throw new l("HOST_REJECTED","Host did not return file content.");return o}),writeFile:(t,o)=>{if(!re(t))return Le();if(o.length>Ge)return Promise.reject(new l("FILE_TOO_LARGE",`Content is over ${Ge} characters.`));return k({channel:g,v:_,type:"file-write",id:E(S),payload:{path:t,content:o}}).then((c)=>{if(!ht(c))throw new l("HOST_REJECTED","Host did not confirm the write.");return c})},listDir:(t)=>(re(t)?k({channel:g,v:_,type:"file-list",id:E(S),payload:{path:t}}):Le()).then((o)=>{if(!vt(o))throw new l("HOST_REJECTED","Host did not return directory entries.");return o}),stat:(t)=>(re(t)?k({channel:g,v:_,type:"file-stat",id:E(S),payload:{path:t}}):Le()).then((o)=>{if(!bt(o))throw new l("HOST_REJECTED","Host did not return file status.");return o}),generate:(t)=>{let o=t.prompt.trim(),c=t.system?.trim();if(o.length===0||o.length>Me)return Promise.reject(new l("HOST_REJECTED",`Prompt must be 1 to ${Me} characters.`));if(c!==void 0&&(c.length===0||c.length>Ue))return Promise.reject(new l("HOST_REJECTED",`System prompt must be 1 to ${Ue} characters.`));let a=t.maxOutputTokens===void 0?void 0:Math.min(Et,Math.max(1,Math.floor(t.maxOutputTokens)));if(a!==void 0&&!Number.isFinite(a))return Promise.reject(new l("HOST_REJECTED","maxOutputTokens must be a number."));let R={prompt:o};if(c!==void 0)R.system=c;if(a!==void 0)R.maxOutputTokens=a;return k({channel:g,v:_,type:"generate",id:E(S),payload:R},e.requestTimeoutMs??gt).then((f)=>{if(!At(f))throw new l("HOST_REJECTED","Host did not return generated text.");return f})},onLateGenerateResult:(t)=>{Q.add(t);for(let o of qe.splice(0))y([t],o);return Bt(),()=>{Q.delete(t)}},openMicrophone:Wo,setBadge:(t)=>x({channel:g,v:_,type:"badge",id:E(S),payload:{count:mt(t)}}),setHeight:(t)=>x({channel:g,v:_,type:"resize",id:E(S),payload:{height:Rt(t)}}),onFileOpen:(t)=>{if(Re.add(t),!Ke)Ke=!0,r.addEventListener("keydown",Wt,!0);if(le)t(le);return()=>{Re.delete(t)}},onFileSnapshot:(t)=>(ce=t,()=>{if(ce===t)ce=null}),onFileSaved:(t)=>(fe.add(t),()=>{fe.delete(t)}),reportFileChange:(t)=>je({...O,type:"file-change",payload:{dirty:t.dirty,edited:t.edited}}),requestFileSave:Vt,reportFileUnsupported:()=>je({...O,type:"file-unsupported"}),dispose:()=>{for(let t of Z.keys())M({...O,type:"workspace-unsubscribe",id:E(S),payload:{subscriptionId:t}});Z.clear();for(let t of ee.keys())M({...O,type:"shells-unsubscribe",id:E(S),payload:{subscriptionId:t}});if(ee.clear(),w)ze(),w.release(),w=null;if(H=!0,ae=null,ue=null,ce=null,Re.clear(),fe.clear(),Ke)r.removeEventListener("keydown",Wt,!0);r.removeEventListener("message",Ft),r.removeEventListener("keydown",Xt,!0),r.removeEventListener("pointerover",he),r.removeEventListener("pointermove",he),r.removeEventListener("pointerout",$t),r.removeEventListener("focus",qt),r.removeEventListener("blur",Kt);for(let t of Y.values())clearTimeout(t.timer),t.reject(new l("HOST_UNAVAILABLE","Host client was disposed."));Y.clear(),u.clear(),m.clear(),T.clear(),d.clear(),C.clear(),D.clear(),ie.clear(),ge.clear(),_e.clear(),Te.clear(),me.clear(),Q.clear(),qe.length=0}}};var Uo=["browser.open","browser.snapshot","browser.click","browser.type","browser.select","browser.scroll","browser.back","browser.forward","browser.inspect","browser.capture","browser.resize","browser.close"];var ps=new Set(Uo);var wo=["none","agent","user"];var Ss=new Set(wo);var ur=[["--oc-bg","background"],["--oc-elevated","elevated"],["--oc-fg","foreground"],["--oc-muted","muted"],["--oc-subtle","subtle"],["--oc-border","border"],["--oc-hover","hover"],["--oc-selection","selection"],["--oc-focus","focus"],["--oc-primary","primary"],["--oc-muted-surface","mutedSurface"],["--oc-elevated-fg","elevatedForeground"],["--oc-active","active"],["--oc-selection-fg","selectionForeground"],["--oc-primary-fg","primaryForeground"],["--oc-primary-text","primaryText"],["--oc-success-text","successText"],["--oc-warning-text","warningText"],["--oc-error-text","errorText"],["--oc-info-text","infoText"],["--oc-success","success"],["--oc-warning","warning"],["--oc-error","error"],["--oc-info","info"],["--oc-font","font"],["--oc-mono","mono"],["--oc-radius","radius"],["--surface-background","background"],["--surface-elevated","elevated"],["--surface-foreground","foreground"],["--surface-muted-foreground","muted"],["--surface-subtle","subtle"],["--interactive-border","border"],["--interactive-hover","hover"],["--interactive-selection","selection"],["--interactive-focus-ring","focus"],["--primary","primary"],["--surface-muted","mutedSurface"],["--surface-elevated-foreground","elevatedForeground"],["--interactive-active","active"],["--interactive-selection-foreground","selectionForeground"],["--primary-foreground","primaryForeground"],["--primary-text","primaryText"],["--success-text","successText"],["--warning-text","warningText"],["--error-text","errorText"],["--info-text","infoText"],["--status-success","success"],["--status-warning","warning"],["--status-error","error"],["--status-info","info"],["--font-sans","font"],["--font-mono","mono"],["--radius","radius"]],cr=[["--oc-syntax-keyword","--syntax-keyword","syntaxKeyword"],["--oc-syntax-string","--syntax-string","syntaxString"],["--oc-syntax-number","--syntax-number","syntaxNumber"],["--oc-syntax-function","--syntax-function","syntaxFunction"],["--oc-syntax-type","--syntax-type","syntaxType"],["--oc-syntax-comment","--syntax-comment","syntaxComment"],["--oc-syntax-variable","--syntax-variable","syntaxVariable"],["--oc-syntax-operator","--syntax-operator","syntaxOperator"]],No=(e,r)=>{r.style.colorScheme=e.mode;for(let[s,i]of ur)r.style.setProperty(s,e.tokens[i]);for(let[s,i,u]of cr){let m=e.tokens[u]??"";r.style.setProperty(s,m),r.style.setProperty(i,m)}r.style.setProperty("font-family",e.tokens.font),r.style.setProperty("font-size",e.tokens.fontSize??"0.875rem"),r.style.setProperty("line-height","1.45"),r.style.setProperty("color",e.tokens.foreground)},Ct=(e,r)=>{if(No(e.theme,r),r.dataset)r.dataset.ocSurface=e.surface,r.dataset.ocTheme=e.theme.mode};var lr={"surface-background":"bg","surface-elevated":"elevated","surface-elevated-foreground":"elevated-fg","surface-foreground":"fg","surface-muted-foreground":"muted","surface-muted":"muted-surface","surface-subtle":"subtle","interactive-border":"border","interactive-hover":"hover","interactive-active":"active","interactive-selection":"selection","interactive-selection-foreground":"selection-fg","interactive-focus-ring":"focus",primary:"primary","primary-foreground":"primary-fg","primary-text":"primary-text","success-text":"success-text","warning-text":"warning-text","error-text":"error-text","info-text":"info-text","status-success":"success","status-warning":"warning","status-error":"error","status-info":"info","font-sans":"font","font-mono":"mono",radius:"radius"},v=(e,r)=>`var(--${e}, var(--oc-${lr[e]}, ${r}))`,X=v("surface-background","transparent"),Be=v("surface-elevated","transparent"),se=v("surface-elevated-foreground","inherit"),N=v("surface-foreground","inherit"),b=v("surface-muted-foreground","gray"),pr=v("surface-muted","transparent"),j=v("interactive-border","currentColor"),U=v("interactive-hover","transparent"),z=v("interactive-active","transparent"),kt=v("interactive-selection","transparent"),It=v("interactive-selection-foreground","inherit"),W=v("primary","currentColor"),Pt=v("primary-text","inherit"),Gt=v("error-text","inherit"),dr=v("font-sans","inherit"),Mt=v("font-mono","monospace"),Bo=v("radius","9px"),Ut=`calc(${Bo} - 2px)`,Lo=`calc(${Bo} - 4px)`,A=(e,r,s="transparent")=>`color-mix(in srgb, ${e} ${r}%, ${s})`,Do=`background-image: linear-gradient(${U}, ${U});`,wt=(e,r="0.5px")=>`box-shadow: inset 0 0 0 ${r} ${e}, var(--oc-sdk-field-lift);`,Nt="border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);",Ho="box-shadow: var(--oc-sdk-lit);",Lt=`inset 0 0.5px 0 0 ${A(N,8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`,Sr=`
:root {
  --oc-sdk-edge: ${A(N,16)};
  --oc-sdk-field-bg: ${Be};
  --oc-sdk-raised-bg: ${X};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${A(N,14)};
  --oc-sdk-field-bg: ${A(X,50,Be)};
  --oc-sdk-raised-bg: ${Be};
  --oc-sdk-field-lift: ${Lt};
  --oc-sdk-raised-lift: ${Lt};
  --oc-sdk-lit: ${Lt};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`,He=(e)=>{let r=v(`status-${e}`,"currentColor");return`
.oc-sdk[data-tone="${e}"], .oc-sdk [data-tone="${e}"] { --oc-sdk-tone: ${r}; --oc-sdk-tone-text: ${v(`${e}-text`,"inherit")}; }`},n=(e)=>`calc(${e}rem / 14)`,Er=`
.oc-sdk { box-sizing: border-box; font-size: 0.875rem; line-height: 1.45; }
.oc-sdk *, .oc-sdk *::before, .oc-sdk *::after { box-sizing: border-box; }
/* :where() keeps the reset at zero specificity so every primitive class below overrides it. */
:where(.oc-sdk) :where(button, input, textarea), :where(button.oc-sdk, input.oc-sdk, textarea.oc-sdk) { font: inherit; color: inherit; margin: 0; }
:where(.oc-sdk) :where(button), :where(button.oc-sdk) { cursor: pointer; background: none; border: 0; padding: 0; }
.oc-sdk button:disabled, button.oc-sdk:disabled, .oc-sdk[aria-disabled="true"], .oc-sdk [aria-disabled="true"] { opacity: .5; pointer-events: none; }

.oc-sdk-btn { display: inline-flex; align-items: center; justify-content: center; gap: ${n(8)}; height: ${n(32)}; padding: 0 ${n(12)}; border: 1px solid transparent; font-size: 0.875rem; font-weight: 500; line-height: 1; white-space: nowrap; }
.oc-sdk-btn[data-size="sm"] { gap: ${n(6)}; height: ${n(28)}; padding: 0 ${n(10)}; font-size: 0.8125rem; }
.oc-sdk-btn[data-size="xs"] { gap: ${n(4)}; height: ${n(24)}; padding: 0 ${n(8)}; font-size: 0.75rem; }
.oc-sdk-btn[data-loading="true"] { opacity: .5; pointer-events: none; }
.oc-sdk-btn > .oc-sdk-spinner-ring { width: ${n(14)}; height: ${n(14)}; }

.oc-sdk-field { display: flex; flex-direction: column; gap: ${n(4)}; min-width: 0; }
.oc-sdk-field-label { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-field-note { font-size: 0.75rem; }
.oc-sdk-input { display: block; width: 100%; min-width: 0; height: ${n(32)}; padding: 0 ${n(10)}; border: 0; font-size: 0.875rem; line-height: 1.45; appearance: none; }
textarea.oc-sdk-input { height: auto; padding: ${n(8)} ${n(10)}; resize: vertical; }

.oc-sdk-search { position: relative; min-width: 0; }
.oc-sdk-search .oc-sdk-input { padding-left: ${n(34)}; padding-right: ${n(34)}; }
.oc-sdk-search-icon { position: absolute; left: ${n(11)}; top: 50%; transform: translateY(-50%); pointer-events: none; }
.oc-sdk-search-clear { position: absolute; right: ${n(6)}; top: 50%; transform: translateY(-50%); display: none; align-items: center; justify-content: center; width: ${n(24)}; height: ${n(24)}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-clear { display: inline-flex; }

.oc-sdk-select { position: relative; display: flex; flex-direction: column; gap: ${n(4)}; min-width: 0; }
.oc-sdk-trigger { display: inline-flex; align-items: center; gap: ${n(6)}; align-self: flex-start; width: auto; max-width: 100%; min-width: 0; height: ${n(28)}; padding: 0 ${n(10)}; border: 1px solid transparent; font-size: 0.8125rem; text-align: left; }
.oc-sdk-trigger-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-trigger-chevron { flex: 0 0 auto; }
.oc-sdk-popup { position: fixed; z-index: 50; display: flex; flex-direction: column; gap: ${n(2)}; min-width: ${n(160)}; max-width: calc(100vw - ${n(16)}); max-height: min(${n(320)}, calc(100vh - ${n(16)})); overflow: auto; padding: ${n(4)}; border: 1px solid transparent; }
.oc-sdk-popup-search { flex: 0 0 auto; padding: ${n(2)} ${n(2)} ${n(4)}; }
.oc-sdk-popup-search .oc-sdk-input { height: ${n(28)}; font-size: 0.8125rem; }
.oc-sdk-option { display: flex; align-items: center; gap: ${n(8)}; width: 100%; padding: ${n(6)} ${n(8)}; font-size: 0.8125rem; text-align: left; }
.oc-sdk-option-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-option-hint { flex: 0 0 auto; font-size: 0.75rem; }
.oc-sdk-option-check { flex: 0 0 auto; display: inline-flex; width: ${n(14)}; visibility: hidden; }
.oc-sdk-option[aria-selected="true"] > .oc-sdk-option-check { visibility: visible; }
.oc-sdk-popup-empty { padding: ${n(8)}; font-size: 0.8125rem; }

.oc-sdk-check { display: inline-flex; align-items: flex-start; gap: ${n(8)}; width: 100%; text-align: left; }
.oc-sdk-check-box { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: ${n(14)}; height: ${n(14)}; margin-top: ${n(3)}; border: 1px solid transparent; }
.oc-sdk-check-box > svg { display: none; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box > svg { display: block; }
.oc-sdk-check-thumb { flex: 0 0 auto; position: relative; width: ${n(36)}; height: ${n(20)}; --oc-sdk-thumb-travel: ${n(16)}; }
.oc-sdk-check-thumb::after { content: ""; position: absolute; top: ${n(2)}; left: ${n(2)}; width: ${n(16)}; height: ${n(16)}; }
.oc-sdk-check-text { display: flex; flex-direction: column; min-width: 0; }
.oc-sdk-check-label { font-size: 0.875rem; }
.oc-sdk-check-desc { font-size: 0.75rem; }

.oc-sdk-tabs { display: inline-flex; gap: ${n(2)}; padding: ${n(2)}; max-width: 100%; overflow: auto; }
.oc-sdk-tab { display: inline-flex; align-items: center; gap: ${n(6)}; height: ${n(28)}; padding: 0 ${n(10)}; border: 1px solid transparent; font-size: 0.8125rem; font-weight: 500; white-space: nowrap; }
.oc-sdk-tab-count { font-size: 0.75rem; font-variant-numeric: tabular-nums; }

.oc-sdk-badge { display: inline-flex; align-items: center; padding: ${n(1)} ${n(6)}; font-size: ${n(11)}; font-weight: 500; line-height: ${n(16)}; white-space: nowrap; }

.oc-sdk-list { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.oc-sdk-row { display: flex; align-items: center; gap: ${n(8)}; width: 100%; padding: ${n(6)} ${n(8)}; text-align: left; }
.oc-sdk-row-lead { flex: 0 0 auto; width: ${n(64)}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.oc-sdk-row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-row-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-meta { flex: 0 0 auto; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-list-empty { padding: ${n(16)} ${n(8)}; text-align: center; font-size: 0.8125rem; }

.oc-sdk-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${n(4)}; padding: ${n(40)} ${n(16)}; text-align: center; }
.oc-sdk-empty-title { margin: 0; font-size: 0.8125rem; font-weight: 600; }
.oc-sdk-empty-body { margin: 0; max-width: 32rem; font-size: 0.8125rem; }
.oc-sdk-empty-action { margin-top: ${n(12)}; }

@keyframes oc-sdk-spin { to { transform: rotate(360deg); } }
.oc-sdk-spinner { display: inline-flex; align-items: center; gap: ${n(8)}; font-size: 0.8125rem; }
.oc-sdk-spinner-ring { width: ${n(16)}; height: ${n(16)}; border: 2px solid transparent; animation: oc-sdk-spin .8s linear infinite; }
.oc-sdk-spinner[data-size="sm"] .oc-sdk-spinner-ring { width: ${n(12)}; height: ${n(12)}; }

.oc-sdk-banner { display: flex; align-items: flex-start; gap: ${n(12)}; padding: ${n(8)} ${n(12)}; border: 1px solid transparent; }
.oc-sdk-banner-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: ${n(2)}; }
.oc-sdk-banner-title { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-banner-body { font-size: 0.8125rem; }
.oc-sdk-banner-action { flex: 0 0 auto; }

.oc-sdk-separator { display: flex; align-items: center; gap: ${n(8)}; width: 100%; margin: ${n(8)} 0; font-size: 0.75rem; }
.oc-sdk-separator::before, .oc-sdk-separator::after { content: ""; flex: 1 1 auto; height: 1px; }
.oc-sdk-separator[data-labeled="false"]::after { display: none; }
.oc-sdk-popup > .oc-sdk-separator { margin: ${n(4)} 0; }

.oc-sdk-progress { display: flex; flex-direction: column; gap: ${n(4)}; min-width: 0; }
.oc-sdk-progress-label { display: flex; justify-content: space-between; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-progress-track { height: ${n(6)}; overflow: hidden; }
.oc-sdk-progress-fill { height: 100%; transform-origin: left; transition: transform 200ms ease-out; }
.oc-sdk-progress-value { display: inline-flex; align-items: center; gap: ${n(2)}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { font-weight: 600; }

.oc-sdk-menu { position: relative; display: inline-flex; }

.oc-sdk-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.oc-sdk-text img { display: block; max-width: 100%; margin: ${n(8)} 0; }

/* Under a finger the controls reach the app's touch sizes: rows and options 44px like its sheets, every other
   control at least 36px. Inputs keep 16px text, below which iOS zooms the page on focus. */
@media (pointer: coarse) {
  .oc-sdk-btn, .oc-sdk-input { height: ${n(40)}; }
  .oc-sdk-btn[data-size="sm"], .oc-sdk-btn[data-size="xs"], .oc-sdk-trigger, .oc-sdk-tab, .oc-sdk-popup-search .oc-sdk-input { height: ${n(36)}; }
  .oc-sdk-input, .oc-sdk-popup-search .oc-sdk-input { font-size: max(16px, 0.875rem); }
  .oc-sdk-search-clear { width: ${n(36)}; height: ${n(36)}; right: 0; }
  .oc-sdk-row, .oc-sdk-option { min-height: ${n(44)}; }
  .oc-sdk-check { min-height: ${n(36)}; padding: ${n(8)} 0; }
}
`,Fo=`${Sr}
.oc-sdk { color: ${N}; font-family: ${dr}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${Do} }
.oc-sdk-mono { font-family: ${Mt}; }
.oc-sdk-muted { color: ${b}; }
${He("success")}${He("warning")}${He("error")}${He("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${W}; --oc-sdk-tone-text: ${Pt}; }

.oc-sdk-btn { border-radius: ${Ut}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${Lo}; }
.oc-sdk-btn[data-variant="default"] { color: ${Pt}; background: ${A(W,10,X)}; border-color: ${A(W,12)}; ${Ho} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${A(W,16,X)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${A(W,22,X)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${pr}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${U}, ${U}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${z}, ${z}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${se}; ${Nt} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${U}, ${U}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${z}, ${z}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${U}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${z}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error","red")}; color: ${Gt}; background: ${A("var(--oc-sdk-tone)",7,X)}; border-color: ${A("var(--oc-sdk-tone)",12)}; ${Ho} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${A("var(--oc-sdk-tone)",9,X)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${A("var(--oc-sdk-tone)",11,X)}; box-shadow: none; }

.oc-sdk-field-note { color: ${b}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${Gt}; }
.oc-sdk-input { border-radius: ${Ut}; background: var(--oc-sdk-field-bg); color: ${se}; ${wt("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${b}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${U}, ${U}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${wt(A(N,26),"1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${wt(v("status-error","red"),"1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${Mt}; }

.oc-sdk-search-icon { color: ${b}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${W}; }
.oc-sdk-search-clear { border-radius: ${Lo}; color: ${b}; }
.oc-sdk-search-clear:hover { background: ${U}; color: ${N}; }

.oc-sdk-trigger { border-radius: ${Ut}; background: var(--oc-sdk-raised-bg); color: ${se}; ${Nt} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${U}, ${U}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${z}, ${z}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${b}; }
.oc-sdk-trigger-chevron { color: ${b}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${se}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${Be}; background-clip: padding-box; color: ${se}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${U}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${kt}; color: ${It}; }
.oc-sdk-option-check { color: ${N}; }
.oc-sdk-option[data-destructive="true"] { color: ${Gt}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${A(v("status-error","red"),10)}; }
.oc-sdk-option-hint { color: ${b}; }
.oc-sdk-popup-empty { color: ${b}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${j}; border-radius: 4px; color: ${N}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${A(N,60,j)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${j}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${X}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${W}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${Do} }
.oc-sdk-check-desc { color: ${b}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${A(N,4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${b}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${N}; }
.oc-sdk-tab[aria-selected="true"] { color: ${It}; background: ${kt}; border-color: ${j}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${se}; background: var(--oc-sdk-raised-bg); ${Nt} }
.oc-sdk-tab-count { color: ${b}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${A(N,6)}; color: ${b}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${A("var(--oc-sdk-tone)",15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${U}; }
.oc-sdk-row[aria-selected="true"] { background: ${kt}; color: ${It}; }
.oc-sdk-row-lead { font-family: ${Mt}; color: ${b}; }
.oc-sdk-row-sub { color: ${b}; }
.oc-sdk-row-meta { color: ${b}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${b}; }

.oc-sdk-empty-body { color: ${b}; }

.oc-sdk-spinner { color: ${b}; }
.oc-sdk-spinner-ring { border-color: ${j}; border-top-color: ${W}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${A("var(--oc-sdk-tone)",10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${b}; }

.oc-sdk-separator { color: ${b}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${A(j,40)}; }

.oc-sdk-progress-label { color: ${b}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${A(N,6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${W}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success","currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text","inherit")}; }

.oc-sdk-text a { color: ${Pt}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${A(j,60)}; }
`,I=`
${Qe}
${Er}
${Fo}`;var Vo="oc-sdk-ui-style";var P=(e)=>{let r=document.getElementById(Vo);if(r instanceof HTMLStyleElement){if(r.textContent!==e)r.textContent=e;return}Ye(document);let s=document.createElement("style");s.id=Vo,s.textContent=e,document.head.appendChild(s)},G=(e,r)=>{let s=document.createElement(e);if(r)s.className=r;return s},q=(e)=>{let r=G("button",e);return r.type="button",r},F=(e,r)=>{let s=r??"";if(e.textContent!==s)e.textContent=s};var gr=()=>{let e=document.createElement("span");return e.className="oc-sdk-spinner-ring",e.setAttribute("aria-hidden","true"),e},ne=(e,r)=>{P(I);let s=r,i=q("oc-sdk oc-sdk-btn"),u=gr(),m=document.createElement("span");i.append(m),e.append(i);let T=()=>{if(i.dataset.variant=s.variant??"default",i.dataset.size=s.size??"default",i.disabled=Boolean(s.disabled)||Boolean(s.loading),i.dataset.loading=s.loading?"true":"false",i.setAttribute("aria-busy",s.loading?"true":"false"),s.loading&&u.parentNode!==i)i.prepend(u);else if(!s.loading&&u.parentNode===i)u.remove();F(m,s.label)},d=()=>{if(s.disabled||s.loading)return;s.onClick()};return i.addEventListener("click",d),T(),{update:(C)=>{s={...s,...C},T()},dispose:()=>{i.removeEventListener("click",d),i.remove()}}};var $e=xt(),J=document.querySelector("#root");if(!J)throw Error("DeskChart: missing root");J.style.padding="12px";$e.onReady((e)=>Ct(e,document.documentElement));$e.onBlock(({args:e,answered:r})=>{let s=(e.values??"").split(",").map(Number).filter(Number.isFinite),i=Math.max(1,...s);J.replaceChildren();let u=document.createElement("div");u.textContent=e.title??"",u.style.font="600 13px var(--oc-font, system-ui)";let m=document.createElement("div");m.style.cssText="display:flex;align-items:flex-end;gap:6px;height:96px;margin-top:8px";for(let d of s){let C=document.createElement("div");C.style.cssText=`flex:1;height:${d/i*100}%;background:currentColor;opacity:.6;border-radius:3px 3px 0 0`,C.title=String(d),m.append(C)}J.append(u,m);let T=document.createElement("div");T.style.marginTop="10px",J.append(T),ne(T,{label:r??"Explain this",variant:"outline",size:"sm",disabled:r!==null,onClick:()=>{$e.answerBlock("Explain this chart")}})});new ResizeObserver(()=>{$e.setHeight(Math.ceil(J.getBoundingClientRect().height))}).observe(J);})();
