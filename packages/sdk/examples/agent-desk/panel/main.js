(()=>{var _="openchamber.sdk",T=1;var Je=`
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
`;function Qe(e){let r=e.documentElement;if(r.hasAttribute("data-oc-scrollbar-activity"))return;r.setAttribute("data-oc-scrollbar-activity","");let s=new WeakMap;e.addEventListener("scroll",(i)=>{let a=i.target===e?r:i.target;if(!(a instanceof Element))return;if(!a.hasAttribute("data-oc-scrolling"))a.setAttribute("data-oc-scrolling","");let m=s.get(a);if(m!==void 0)clearTimeout(m);s.set(a,setTimeout(()=>{s.delete(a),a.removeAttribute("data-oc-scrolling")},1000))},{capture:!0,passive:!0})}var Jo=`(${Qe.toString()})(document);`;var Ye=128,Ze=65536;var be=128;var Ae=65536;var et=8000,tt=192000,ot=120000;var Yt=(e)=>{let r=[],s=0,i=0;return{push:(a)=>{r.push(a),i+=a.length;while(i-s>e&&r.length>1){let m=r.shift();i-=m?.length??0,s=0}},pull:(a)=>{let m=0;while(m<a.length&&r.length>0){let d=r[0],c=Math.min(a.length-m,d.length-s);if(a.set(d.subarray(s,s+c),m),m+=c,s+=c,s>=d.length)r.shift(),i-=d.length,s=0}a.fill(0,m)},clear:()=>{r.length=0,s=0,i=0},get size(){return i-s}}};var oo=/^[a-z][a-z0-9-]{0,39}$/;var Zt=(e)=>Object(e)===e&&!Array.isArray(e),rt=(e,r)=>Object.keys(e).every((s)=>r.includes(s)),eo=(e)=>String(e)===e&&e.length>=1&&e.length<=60,to=(e)=>String(e)===e&&e.length>=1&&e.length<=80,ro=(e)=>{if(!Array.isArray(e)||e.length>4)return!1;let r=new Set;for(let s of e){if(!Zt(s)||!oo.test(s.id)||!eo(s.label))return!1;if(s.disabled!==void 0&&s.disabled!==!0&&s.disabled!==!1)return!1;if(r.has(s.id))return!1;if(r.add(s.id),s.kind==="button"){if(!rt(s,["kind","id","label","disabled"]))return!1;continue}if(s.kind!=="select"||!rt(s,["kind","id","label","value","options","disabled"]))return!1;if(!to(s.value)||!Array.isArray(s.options)||s.options.length<1||s.options.length>16)return!1;let i=new Set;for(let a of s.options){if(!Zt(a)||!rt(a,["value","label"])||!to(a.value)||!eo(a.label)||i.has(a.value))return!1;i.add(a.value)}if(!i.has(s.value))return!1}return!0};var so=["{id}","{segment}","{segments+}"];var Dr=new Set(so);var no=["turn-finished","turn-failed","permission-asked","question-asked","turn-started","session-created","session-archived","session-deleted"];var Wr=new Set(no);var Oe=20000000,xe=256;var st=(e)=>("bytes"in e)?e.bytes.byteLength:e.content.length,io=(e,r)=>{if(e.path!==r.path||e.readOnly!==r.readOnly)return!1;if(e.encoding==="text"||r.encoding==="text")return e.encoding==="text"&&r.encoding==="text"&&e.content===r.content;if(e.bytes.byteLength!==r.bytes.byteLength)return!1;for(let s=0;s<e.bytes.byteLength;s+=1)if(e.bytes[s]!==r.bytes[s])return!1;return!0};var ao=/^[A-Za-z0-9_-]{1,80}$/;var uo=["left","right","top","bottom"];var co=(e,r=0,s={remaining:16000})=>{if(--s.remaining<0||r>=32)return!1;if(e===null)return!0;let i=Array.isArray(e)?e:Object(e)===e?Object.values(e):[];for(let a of i)if(!co(a,r+1,s))return!1;return!0},nt=(e)=>{if(e===null||e===!0||e===!1)return!0;if(Array.isArray(e))return Object.keys(e).every((r)=>/^(0|[1-9]\d*)$/.test(r)&&Number(r)<e.length)&&e.every(nt);if(Object(e)===e){let r=Object.getPrototypeOf(e);return(r===null||r===Object.prototype)&&Object.values(e).every(nt)}return String(e)===e||Number.isFinite(e)},it=(e)=>{try{if(String(e.id)!==e.id||!ao.test(e.id)||!Number.isFinite(e.anchor.x)||Math.abs(e.anchor.x)>1e5||!Number.isFinite(e.anchor.y)||Math.abs(e.anchor.y)>1e5||!Number.isFinite(e.anchor.width)||!Number.isFinite(e.anchor.height)||e.anchor.width<=0||e.anchor.height<=0||e.anchor.width>1e5||e.anchor.height>1e5||!Number.isInteger(e.width)||e.width<160||e.width>640||!Number.isInteger(e.height)||e.height<48||e.height>480||e.side!==void 0&&!uo.includes(e.side)||e.focus!==void 0&&e.focus!==!0&&e.focus!==!1||!co(e.data)||!nt(e.data))return!1;return JSON.stringify(e.data).length<=16000}catch{return!1}};var lo=/^[0-9a-f]{7,64}$/i,po=(e)=>lo.test(e),at=255,So=(e,r,s)=>({openSurface:(i,a)=>e({channel:_,v:T,type:"open-surface",id:r(),payload:a===void 0?{surfaceId:i}:{surfaceId:i,options:a}}),openCommit:(i)=>po(i)?e({channel:_,v:T,type:"open-commit",id:r(),payload:{sha:i}}):s("Commit id must be 7 to 64 hex characters."),openWalkthrough:({base:i})=>{let a=i.trim();if(!a||a.length>at)return s(`Base must contain 1 to ${at} characters.`);return e({channel:_,v:T,type:"open-walkthrough",id:r(),payload:{base:a}})}});var ct=2000;var go=["file","directory","other","missing"],lt=(e)=>Boolean(e&&"sessionId"in e),pt=(e)=>Boolean(e&&"sent"in e&&!("sessionId"in e));var Ce=500,ke=32000,_o=16000,To=128,mo=200,Ie=2000,Ro=16000,fo=80,yo=200,ho=16000;var vo=2000;var dt=20000,Pe=1024,Ge=2000000;var Me=64000,Ue=8000,St=4000;var Et=960000;var bo=999,Ao=1e4,Se=500,Oo=["HOST_UNAVAILABLE","HOST_TIMEOUT","HOST_REJECTED","DISCONNECTED","DISABLED","BAD_PATH","NO_INTEGRATION","NO_SERVICE","SERVICE_FAILED","REQUEST_FAILED","RESPONSE_TOO_LARGE","NO_SESSION","SESSION_BUSY","NOT_GRANTED","NO_DIRECTORY","NOT_FOUND","FILE_TOO_LARGE","DENIED","NO_MODEL","MODEL_FAILED","UNSUPPORTED"],xo=["stopped","starting","ready","failed"],ir=new Set(Oo),Co=(e)=>ir.has(e),ko=(e)=>e&&Co(e)?e:"HOST_REJECTED",te=(e)=>{if(e===void 0)return!1;if(e===null||e===!0||e===!1)return!0;if(String(e)===e)return!0;if(Number(e)===e)return Number.isFinite(e);if(Array.isArray(e))return e.every(te);if(Object(e)===e)return Object.values(e).every(te);return!1},Io=(e)=>te(e)&&JSON.stringify(e).length<=ho,Eo=(e)=>e?.trim().slice(0,yo)??"",K=(e)=>{let r=e.id.trim().slice(0,To),s=e.title.trim().slice(0,mo),i=e.url.trim().slice(0,Ie),a=e.text?.trim().slice(0,Ro),m=e.author?.trim().slice(0,fo),d=e.kind==="pull"?"pull":"issue",c={providerId:e.providerId.trim(),id:r,title:s||r,url:i,kind:d};if(a)c.text=a;if(m)c.author=m;if(d==="pull"){let U=Eo(e.branches?.head),D=Eo(e.branches?.base);if(U&&D)c.branches={head:U,base:D}}if(Io(e.data))c.data=e.data;return c},gt=(e)=>{let r=K(e);if(e.projectId)r.projectId=e.projectId;if(e.navigation)r.navigation=e.navigation;if(e.worktree)r.worktree=e.worktree;return r},_t=(e)=>{let r={text:e.text.trim().slice(0,_o)};if(e.send)r.send=!0;return r},Tt=(e)=>{if(e===null||!Number.isFinite(e))return null;return Math.min(bo,Math.max(0,Math.round(e)))},mt=(e)=>{if(!Number.isFinite(e))return 0;return Math.min(Ao,Math.max(0,Math.ceil(e)))};var oe=(e)=>e.length>0&&e.length<=Pe&&!e.includes("\x00")&&!e.includes("\\");var we=(e)=>{if(!e.startsWith("/")||e.includes("\x00")||e.includes("\\")||e.includes("://"))return!1;if(e.length>vo)return!1;return!e.split("/").some((s)=>s==="."||s==="..")},ar=new Set(xo),Rt=(e)=>Boolean(e&&"status"in e&&ar.has(String(e.status))&&!("body"in e)),Ne=(e)=>Boolean(e&&"status"in e&&"body"in e&&Number.isInteger(e.status)),ft=(e)=>Boolean(e&&"content"in e&&String(e.content)===e.content),yt=(e)=>Boolean(e&&"written"in e&&e.written===!0),ht=(e)=>Boolean(e&&"entries"in e&&Array.isArray(e.entries)),ur=new Set(go),vt=(e)=>Boolean(e&&"kind"in e&&"size"in e&&ur.has(String(e.kind))&&Number.isFinite(e.size)),bt=(e)=>Boolean(e&&"text"in e&&String(e.text)===e.text&&!("status"in e)),cr=new Set(["workspace","shells","ready","directory","session","connection","settings","session-lifecycle","item","resolve","action","service-event","status-control-event","popover-closed","file-open","file-snapshot","file-saved","generate-late","microphone-audio","microphone-ended"]),lr=(e)=>Object(e)===e?e:null,ut=(e)=>String(e)===e&&e.length>0,pr=(e)=>{if(!ut(e.id))return null;if(e.ok===!0){let r={channel:_,v:T,type:"result",id:e.id,ok:!0};if(Object(e.payload)===e.payload)r.payload=e.payload;return r}if(e.ok===!1&&ut(e.error))return{channel:_,v:T,type:"result",id:e.id,ok:!1,error:e.error,code:ko(ut(e.code)?e.code:void 0)};return null},At=(e)=>{let r=lr(e);if(!r||r.channel!==_||r.v!==T)return null;if(r.type==="result")return pr(r);if(!cr.has(String(r.type))||Object(r.payload)!==r.payload)return null;return r};var Po=(e,r,s,i)=>{let a={channel:_,v:T},m=(c)=>c!==void 0&&(!c.trim()||c.length>1024),d=()=>s("UNSUPPORTED","This OpenChamber cannot target a session or remove a link.");return{sessionLink:(c)=>{if(m(c.sessionId))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(c.sessionId!==void 0&&!i())return d();return e({...a,type:"session-link",id:r(),payload:{...K(c),sessionId:c.sessionId}})},sessionUnlink:({url:c,sessionId:U})=>{if(m(U))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(!i())return d();let D=c.trim().slice(0,Ie);if(!D)return s("BAD_PATH","A link URL is required.");return e({...a,type:"session-unlink",id:r(),payload:{url:D,sessionId:U}})}}};var Go=(e)=>{if(!e||Object(e)!==e)return!1;let r=e;if(r.kind==="image"){let s=String(r.mime),i=String(r.dataUrl),a=r.background===null?null:String(r.background);return s===r.mime&&s.length>0&&i===r.dataUrl&&i.startsWith("data:")&&(a===null||a===r.background)}if(r.kind==="symbol"){let s=String(r.symbol),i=r.color===null?null:String(r.color);return s===r.symbol&&s.length>0&&(i===null||i===r.color)}return!1};var Mo=(e,r,s,i)=>{let a={channel:_,v:T},m=async(d)=>{if(d.kind!=="projects")s(d.projectId);let c=await e({...a,type:"workspace-read",id:r(),payload:d});if(!c||!("kind"in c)||!("state"in c)||c.kind!==d.kind)return i("Host did not return workspace data.");return c};return{listProjects:async()=>{let d=await m({kind:"projects"});if(d.kind!=="projects")return i("Expected projects.");return d},getProjectIcon:async(d)=>{s(d);let c=await e({...a,type:"project-icon",id:r(),payload:{projectId:d}});if(!Go(c))return i("Host did not return a project icon.");return c},listWorktrees:async(d)=>{let c=await m({kind:"worktrees",projectId:d});if(c.kind!=="worktrees")return i("Expected worktrees.");return c},listSessions:async(d)=>{let c=await m({kind:"sessions",projectId:d});if(c.kind!=="sessions")return i("Expected sessions.");return c}}};var Uo=(e)=>("key"in e)&&("metaKey"in e)&&("ctrlKey"in e),dr=(e)=>(e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s";class p extends Error{code;constructor(e,r){super(r);this.name="HostRequestError",this.code=e}}var wo=()=>Promise.reject(new p("BAD_PATH",'Request path must start with "/" and stay on the declared origin.')),Le=()=>Promise.reject(new p("BAD_PATH",`File path must be 1 to ${Pe} characters without NUL or backslash.`)),De=(e)=>{if(e===void 0)return;if(Object(e)!==e||Array.isArray(e)||e.scope!==void 0&&e.scope!=="instance"&&e.scope!=="device")throw new p("HOST_REJECTED",'Storage scope must be "instance" or "device".');return e.scope==="device"?"device":void 0},g=(e)=>(e.value+=1,`oc-${e.value}`),Ot=(e={})=>{let r=e.target??("window"in globalThis?window:null);if(!r)throw new p("HOST_UNAVAILABLE","No window. connectHost runs in a browser frame.");let s=e.acceptSource??((t)=>t===r.parent),i=e.requestTimeoutMs??dt,a=new Set,m=new Set,d=new Set,c=new Set,U=new Set,D=new Set,ie=new Set,ge=new Set,_e=new Set,Te=new Set,me=new Set,J=new Set,$e=[],ae=null,ue=null,Re=new Set,fe=new Set,ce=null,le=null,qe=!1,Q=new Map,Y=new Map,Z=new Map,H=!1,E={value:0},S=null,V=null,pe=!1,de=!1,Bt=null,w=null,Ft=(t)=>{if(!t)return null;return{sessionId:t.id,phase:t.busy?"started":"completed"}},G=(t)=>{r.parent.postMessage(t,"*")},Vt=()=>{if(H||r.parent===r||J.size===0||S?.features?.lateGenerateResults!==!0)return;G({channel:_,v:T,type:"generate-late-listen"})},y=(t,o)=>{for(let l of t)try{l(o)}catch(u){console.error(u)}},Wt=(t)=>{if(!(t instanceof MessageEvent))return;if(!s(t.source))return;let o=At(t.data);if(!o)return;if(o.type==="workspace"){let u=Y.get(o.payload.subscriptionId);if(u)y([u],o.payload.snapshot);return}if(o.type==="shells"){let u=Z.get(o.payload.subscriptionId);if(u)y([u],o.payload.snapshot);return}if(o.type==="microphone-audio"){w?.queue.push(o.payload.samples);return}if(o.type==="microphone-ended"){let u=w;if(!u)return;w=null,u.release(),y(u.endedListeners,o.payload.reason);return}if(o.type==="ready"){if(S=o.payload,V=Ft(o.payload.session),y(a,o.payload),y(m,o.payload.directory),y(d,o.payload.session),V)y(c,V);if(y(U,o.payload.connection),y(D,o.payload.settings),y(ie,o.payload.item),o.payload.block)y(ge,o.payload.block);Vt();return}if(o.type==="service-event"){y(_e,o.payload);return}if(o.type==="generate-late"){if(J.size===0)$e.push(o.payload);else y(J,o.payload);return}if(o.type==="directory"){if(S)S={...S,directory:o.payload.directory};y(m,o.payload.directory);return}if(o.type==="session"){if(S)S={...S,session:o.payload.session};if(!o.payload.session)V=null;else if(V?.sessionId!==o.payload.session.id)V=Ft(o.payload.session);y(d,o.payload.session);return}if(o.type==="session-lifecycle"){V=o.payload,y(c,o.payload);return}if(o.type==="connection"){if(S)S={...S,connection:o.payload.connection};y(U,o.payload.connection);return}if(o.type==="settings"){if(S)S={...S,settings:o.payload.settings};y(D,o.payload.settings);return}if(o.type==="item"){if(S)S={...S,item:o.payload.item};y(ie,o.payload.item);let u=t.ports[0];u?.postMessage(null),u?.close();return}if(o.type==="status-control-event"){y(Te,o.payload);return}if(o.type==="popover-closed"){y(me,o.payload);return}if(o.type==="action"){let u=(f)=>{if(!H)G({channel:_,v:T,type:"action-result",id:o.id,payload:f})},R=ue;if(!R){u({ok:!1,error:"This extension does not handle background actions."});return}Promise.resolve().then(()=>R(o.payload)).then(()=>u({ok:!0}),(f)=>{let h=(f instanceof Error?f.message:String(f)).trim();u({ok:!1,error:(h||"Action failed.").slice(0,Se)})});return}if(o.type==="file-open"){let u=o.payload;if(le&&io(le,u))return;le=u,y(Re,o.payload);return}if(o.type==="file-saved"){y(fe,o.payload.version);return}if(o.type==="file-snapshot"){let u=(h)=>{if(!H)G({channel:_,v:T,type:"file-snapshot-result",id:o.id,payload:h})},R=(h)=>u({error:(h.trim()||"Could not read the edited file.").slice(0,Se)}),f=ce;if(!f){R("This extension does not edit files.");return}Promise.resolve().then(()=>f(o.payload.purpose)).then((h)=>{if(st(h)>Oe){R(`The file is over ${Oe} ${"bytes"in h?"bytes":"characters"}.`);return}if(h.version.length>xe){R(`The snapshot version is over ${xe} characters.`);return}u({snapshot:"bytes"in h?{bytes:h.bytes,version:h.version}:{content:h.content,version:h.version}})},(h)=>R(h instanceof Error?h.message:String(h)));return}if(o.type==="resolve"){let u=(f)=>{G({channel:_,v:T,type:"resolve-result",id:o.id,payload:f})},R=ae;if(!R){u({error:"This extension does not resolve commands."});return}Promise.resolve().then(()=>R(o.payload)).then((f)=>u({item:f?K(f):null}),(f)=>{let h=(f instanceof Error?f.message:String(f)).trim();u({error:(h||"Command failed.").slice(0,Se)})});return}let l=Q.get(o.id);if(!l)return;if(clearTimeout(l.timer),Q.delete(o.id),o.ok){l.resolve(o.payload);return}l.reject(new p(o.code,o.error))};r.addEventListener("message",Wt),G({channel:_,v:T,type:"hello"});let P=(t,o=i)=>{if(H||r.parent===r)return Promise.reject(new p("HOST_UNAVAILABLE","No host frame. This page is not in an iframe."));return new Promise((l,u)=>{let R=setTimeout(()=>{Q.delete(t.id),u(new p("HOST_TIMEOUT","Host did not answer in time."))},o);Q.set(t.id,{resolve:l,reject:u,timer:R}),G(t)})},x=(t)=>P(t).then(()=>{return}),O={channel:_,v:T},Ke=(t)=>{if(!H&&r.parent!==r)G(t)},Xt=()=>Ke({...O,type:"file-save"}),je=()=>{if(!H&&r.parent!==r)G({...O,type:"microphone-close",id:g(E)})},jo=async()=>{if(w)throw new p("HOST_REJECTED","The microphone is already open in this frame.");if(S?.features?.microphone!==!0)throw new p("UNSUPPORTED","This OpenChamber cannot share the microphone with extensions.");let t=globalThis.AudioContext;if(typeof t!=="function")throw new p("UNSUPPORTED","This frame has no Web Audio.");let o=new t;if(o.sampleRate<et||o.sampleRate>tt)throw o.close().catch(()=>{return}),new p("UNSUPPORTED",`Audio at ${o.sampleRate} Hz is not supported.`);let l=o.state==="suspended"?o.resume().catch(()=>{return}):void 0,u=Yt(Math.round(o.sampleRate/4)),R=o.createScriptProcessor(1024,1,1);R.onaudioprocess=(L)=>u.pull(L.outputBuffer.getChannelData(0));let f=o.createMediaStreamDestination();R.connect(f);let h=new Set,ee={queue:u,endedListeners:h,release:()=>{R.onaudioprocess=null,R.disconnect(),u.clear();for(let L of f.stream.getTracks())L.stop();o.close().catch(()=>{return})}};w=ee;try{let L=await P({...O,type:"microphone-open",id:g(E),payload:{sampleRate:o.sampleRate}},ot);if(!L||!("opened"in L)||L.opened!==!0)throw new p("HOST_REJECTED","Host did not open the microphone.");if(await l,w!==ee)throw new p("DISCONNECTED","The microphone closed while it was opening.")}catch(L){if(w===ee)w=null;throw ee.release(),je(),L}return{stream:f.stream,close:()=>{if(w!==ee)return;w=null,ee.release(),je()},onEnded:(L)=>(h.add(L),()=>{h.delete(L)})}},$t=(t)=>{if(!Uo(t)||!dr(t))return;t.preventDefault(),Xt()},qt=(t)=>{if(!Uo(t)||t.key!=="Escape"||S?.surface!=="popover"||!S.popover)return;t.preventDefault(),Jt(S.popover.id,"escape").catch(()=>{return})},ye=()=>{let t=S?.surface==="popover"?S.popover:void 0;if(!t)return;let o=pe||de;if(Bt===o)return;Bt=o,Qt(t.id,o).catch(()=>{return})},he=()=>{if(S?.surface!=="popover"||pe)return;pe=!0,ye()},Kt=(t)=>{if(S?.surface!=="popover"||t.relatedTarget!==null||!pe)return;pe=!1,ye()},jt=()=>{if(S?.surface!=="popover"||de)return;de=!0,ye()},zt=()=>{if(S?.surface!=="popover"||!de)return;de=!1,ye()},B=(t,o=1024)=>{if(!t.trim()||t.length>o)throw new p("HOST_REJECTED",`Identity must contain 1 to ${o} characters.`)},ze=async(t,o)=>{if(t.kind!=="projects")B(t.projectId);let l=g(E);Y.set(l,o);try{await x({...O,type:"workspace-subscribe",id:g(E),payload:{subscriptionId:l,query:t}})}catch(u){if(Y.delete(l),!H)G({...O,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:l}});throw u}return()=>{if(!Y.delete(l)||H)return;G({...O,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:l}})}},zo=async(t,o)=>{if(t.kind==="session")B(t.sessionId);if(t.kind==="project")B(t.projectId);let l=g(E);Z.set(l,o);try{await x({...O,type:"shells-subscribe",id:g(E),payload:{subscriptionId:l,scope:t}})}catch(u){if(Z.delete(l),!H)G({...O,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:l}});throw u}return()=>{if(!Z.delete(l)||H)return;G({...O,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:l}})}},ve=async(t)=>{if("key"in t&&(t.key.length===0||t.key.length>Ye))throw new p("HOST_REJECTED","Storage key must contain 1 to 128 characters.");if(t.op==="set"&&!te(t.value))throw new p("HOST_REJECTED","Storage values must be JSON.");if(t.op==="set"&&new TextEncoder().encode(JSON.stringify(t.value)).length>Ze)throw new p("HOST_REJECTED","Storage value exceeds 64 KiB.");if(t.scope==="device"&&S?.features?.deviceStorage!==!0)throw new p("UNSUPPORTED","This host does not support device storage.");let o=await P({...O,type:"storage",id:g(E),payload:t});if(!o||!("storage"in o)||o.op!==t.op)throw new p("HOST_REJECTED","Host did not return storage data.");return o},Jt=(t,o)=>S?.features?.popovers!==!0&&!(S?.surface==="popover"&&S.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):x({...O,type:"popover-close",id:g(E),payload:o?{id:t,reason:o}:{id:t}}),Qt=(t,o)=>S?.features?.popovers!==!0&&!(S?.surface==="popover"&&S.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):x({...O,type:"popover-anchor",id:g(E),payload:{id:t,active:o}});return r.addEventListener("keydown",qt,!0),r.addEventListener("pointerover",he),r.addEventListener("pointermove",he),r.addEventListener("pointerout",Kt),r.addEventListener("focus",jt),r.addEventListener("blur",zt),{onAction:(t)=>(ue=t,()=>{if(ue===t)ue=null}),...Mo(P,()=>g(E),B,(t)=>Promise.reject(new p("HOST_REJECTED",t))),onProjects:(t)=>ze({kind:"projects"},(o)=>{if(o.kind==="projects")t(o)}),onWorktrees:(t,o)=>ze({kind:"worktrees",projectId:t},(l)=>{if(l.kind==="worktrees")o(l)}),onSessions:(t,o)=>ze({kind:"sessions",projectId:t},(l)=>{if(l.kind==="sessions")o(l)}),onRunningShells:(t,o)=>zo(t,o),readShellOutput:async(t,o)=>{B(t,be);let l=o?.cursor;if(l!==void 0&&(!Number.isInteger(l)||l<0))throw new p("HOST_REJECTED","Shell output cursor must be a non-negative integer.");let u=o?.tailBytes;if(u!==void 0&&(!Number.isInteger(u)||u<1||u>Ae))throw new p("HOST_REJECTED",`Shell output tailBytes must be an integer between 1 and ${Ae}.`);let f=await P({...O,type:"shell-output",id:g(E),payload:{shellId:t,cursor:l,tailBytes:u}});if(!f||typeof f.output!=="string"||!Number.isFinite(f.cursor))throw new p("HOST_REJECTED","Host did not return shell output.");return f},stopShell:async(t)=>{if(B(t,be),(await P({...O,type:"shell-stop",id:g(E),payload:{shellId:t}}))?.stopped!==!0)throw new p("HOST_REJECTED","Host did not stop the shell.");return{stopped:!0}},openSession:async(t,o)=>{B(t),await x({...O,type:"open-session",id:g(E),payload:{sessionId:t,messageId:o?.messageId}})},storage:{get:async(t,o)=>{let l=De(o),u={op:"get",key:t};if(l)u.scope=l;let R=await ve(u);return R.op==="get"&&R.found?R.value:void 0},set:async(t,o,l)=>{let u=De(l),R={op:"set",key:t,value:o};if(u)R.scope=u;await ve(R)},delete:async(t,o)=>{let l=De(o),u={op:"delete",key:t};if(l)u.scope=l;await ve(u)},keys:async(t)=>{let o=De(t),l={op:"keys"};if(o)l.scope=o;let u=await ve(l);if(u.op!=="keys")throw new p("HOST_REJECTED","Expected storage keys.");return u.keys}},onReady:(t)=>{if(a.add(t),S)t(S);return()=>{a.delete(t)}},onDirectory:(t)=>{if(m.add(t),S)t(S.directory);return()=>{m.delete(t)}},onSession:(t)=>{if(d.add(t),S)t(S.session);return()=>{d.delete(t)}},onSessionLifecycle:(t)=>{if(c.add(t),V)t(V);return()=>{c.delete(t)}},onConnection:(t)=>{if(U.add(t),S)t(S.connection);return()=>{U.delete(t)}},onSettings:(t)=>{if(D.add(t),S)t(S.settings);return()=>{D.delete(t)}},onItem:(t)=>{if(ie.add(t),S)t(S.item);return()=>{ie.delete(t)}},onBlock:(t)=>{if(ge.add(t),S?.block)t(S.block);return()=>{ge.delete(t)}},onServiceEvent:(t)=>(_e.add(t),()=>{_e.delete(t)}),onStatusControl:(t)=>(Te.add(t),()=>{Te.delete(t)}),onPopoverClosed:(t)=>(me.add(t),()=>{me.delete(t)}),setStatusControls:(t)=>{if(S?.features?.statusControls!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support status controls."));if(!ro(t))return Promise.reject(new p("HOST_REJECTED","Status controls must have unique bounded ids and valid selected options."));return x({...O,type:"status-controls",id:g(E),payload:{controls:t}})},openPopover:(t)=>{if(S?.features?.popovers!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support popovers."));if(!it(t))return Promise.reject(new p("HOST_REJECTED","Popover requests need bounded geometry and JSON data."));return x({...O,type:"popover-open",id:g(E),payload:t})},closePopover:Jt,setPopoverAnchorActive:Qt,onResolve:(t)=>(ae=t,()=>{if(ae===t)ae=null}),toast:(t)=>{let o=t.message.trim();if(!o||o.length>Ce)return Promise.reject(new p("HOST_REJECTED",`Toast message must contain 1 to ${Ce} characters.`));if(t.copy&&t.copy!==!0&&(!t.copy.text.length||t.copy.text.length>ke))return Promise.reject(new p("HOST_REJECTED",`Toast copy text must contain 1 to ${ke} characters.`));return x({channel:_,v:T,type:"toast",id:g(E),payload:{...t,message:o}})},openUrl:(t)=>x({channel:_,v:T,type:"open-url",id:g(E),payload:{url:t}}),...So(x,()=>g(E),(t)=>Promise.reject(new p("HOST_REJECTED",t))),answerBlock:(t)=>x({channel:_,v:T,type:"block-answer",id:g(E),payload:{text:t.trim().slice(0,ct)}}),writeClipboard:(t)=>x({channel:_,v:T,type:"clipboard-write",id:g(E),payload:{text:t}}),compose:(t)=>x({channel:_,v:T,type:"compose",id:g(E),payload:t}),attach:(t)=>x({channel:_,v:T,type:"attach",id:g(E),payload:K(t)}),startSession:async(t)=>{if(t.projectId!==void 0)B(t.projectId);let o=t.worktree;if(o&&o!==!0)if(o.kind==="existing")B(o.directory);else{if(o.name!==void 0)B(o.name,200);if(o.baseBranch!==void 0)B(o.baseBranch,200)}let l=await P({channel:_,v:T,type:"start-session",id:g(E),payload:gt(t)},e.requestTimeoutMs??180000);if(!lt(l))throw new p("HOST_REJECTED","Host did not return a session.");return l},prompt:(t)=>P({channel:_,v:T,type:"prompt",id:g(E),payload:_t(t)}).then((o)=>{if(!pt(o))throw new p("HOST_REJECTED","Host did not return a prompt result.");return o}),...Po(x,()=>g(E),(t,o)=>Promise.reject(new p(t,o)),()=>S?.features?.sessionLinks===!0),close:()=>x({channel:_,v:T,type:"close",id:g(E)}),oauthStart:()=>x({channel:_,v:T,type:"oauth-start",id:g(E)}),oauthDisconnect:()=>x({channel:_,v:T,type:"oauth-disconnect",id:g(E)}),request:(t)=>(we(t.path)?P({channel:_,v:T,type:"request",id:g(E),payload:t}):wo()).then((o)=>{if(!Ne(o))throw new p("HOST_REJECTED","Host request result was empty.");return o}),serviceRequest:(t)=>(we(t.path)?P({channel:_,v:T,type:"service-request",id:g(E),payload:t}):wo()).then((o)=>{if(!Ne(o))throw new p("HOST_REJECTED","Host service request result was empty.");return o}),serviceStatus:()=>P({channel:_,v:T,type:"service-status",id:g(E)}).then((t)=>{if(!Rt(t))throw new p("HOST_REJECTED","Host did not return service status.");return t}),readFile:(t)=>(oe(t)?P({channel:_,v:T,type:"file-read",id:g(E),payload:{path:t}}):Le()).then((o)=>{if(!ft(o))throw new p("HOST_REJECTED","Host did not return file content.");return o}),writeFile:(t,o)=>{if(!oe(t))return Le();if(o.length>Ge)return Promise.reject(new p("FILE_TOO_LARGE",`Content is over ${Ge} characters.`));return P({channel:_,v:T,type:"file-write",id:g(E),payload:{path:t,content:o}}).then((l)=>{if(!yt(l))throw new p("HOST_REJECTED","Host did not confirm the write.");return l})},listDir:(t)=>(oe(t)?P({channel:_,v:T,type:"file-list",id:g(E),payload:{path:t}}):Le()).then((o)=>{if(!ht(o))throw new p("HOST_REJECTED","Host did not return directory entries.");return o}),stat:(t)=>(oe(t)?P({channel:_,v:T,type:"file-stat",id:g(E),payload:{path:t}}):Le()).then((o)=>{if(!vt(o))throw new p("HOST_REJECTED","Host did not return file status.");return o}),generate:(t)=>{let o=t.prompt.trim(),l=t.system?.trim();if(o.length===0||o.length>Me)return Promise.reject(new p("HOST_REJECTED",`Prompt must be 1 to ${Me} characters.`));if(l!==void 0&&(l.length===0||l.length>Ue))return Promise.reject(new p("HOST_REJECTED",`System prompt must be 1 to ${Ue} characters.`));let u=t.maxOutputTokens===void 0?void 0:Math.min(St,Math.max(1,Math.floor(t.maxOutputTokens)));if(u!==void 0&&!Number.isFinite(u))return Promise.reject(new p("HOST_REJECTED","maxOutputTokens must be a number."));let R={prompt:o};if(l!==void 0)R.system=l;if(u!==void 0)R.maxOutputTokens=u;return P({channel:_,v:T,type:"generate",id:g(E),payload:R},e.requestTimeoutMs??Et).then((f)=>{if(!bt(f))throw new p("HOST_REJECTED","Host did not return generated text.");return f})},onLateGenerateResult:(t)=>{J.add(t);for(let o of $e.splice(0))y([t],o);return Vt(),()=>{J.delete(t)}},openMicrophone:jo,setBadge:(t)=>x({channel:_,v:T,type:"badge",id:g(E),payload:{count:Tt(t)}}),setHeight:(t)=>x({channel:_,v:T,type:"resize",id:g(E),payload:{height:mt(t)}}),onFileOpen:(t)=>{if(Re.add(t),!qe)qe=!0,r.addEventListener("keydown",$t,!0);if(le)t(le);return()=>{Re.delete(t)}},onFileSnapshot:(t)=>(ce=t,()=>{if(ce===t)ce=null}),onFileSaved:(t)=>(fe.add(t),()=>{fe.delete(t)}),reportFileChange:(t)=>Ke({...O,type:"file-change",payload:{dirty:t.dirty,edited:t.edited}}),requestFileSave:Xt,reportFileUnsupported:()=>Ke({...O,type:"file-unsupported"}),dispose:()=>{for(let t of Y.keys())G({...O,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:t}});Y.clear();for(let t of Z.keys())G({...O,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:t}});if(Z.clear(),w)je(),w.release(),w=null;if(H=!0,ae=null,ue=null,ce=null,Re.clear(),fe.clear(),qe)r.removeEventListener("keydown",$t,!0);r.removeEventListener("message",Wt),r.removeEventListener("keydown",qt,!0),r.removeEventListener("pointerover",he),r.removeEventListener("pointermove",he),r.removeEventListener("pointerout",Kt),r.removeEventListener("focus",jt),r.removeEventListener("blur",zt);for(let t of Q.values())clearTimeout(t.timer),t.reject(new p("HOST_UNAVAILABLE","Host client was disposed."));Q.clear(),a.clear(),m.clear(),d.clear(),c.clear(),U.clear(),D.clear(),ie.clear(),ge.clear(),_e.clear(),Te.clear(),me.clear(),J.clear(),$e.length=0}}};var No=["browser.open","browser.snapshot","browser.click","browser.type","browser.select","browser.scroll","browser.back","browser.forward","browser.inspect","browser.capture","browser.resize","browser.close"];var ms=new Set(No);var Lo=["none","agent","user"];var fs=new Set(Lo);var Sr=[["--oc-bg","background"],["--oc-elevated","elevated"],["--oc-fg","foreground"],["--oc-muted","muted"],["--oc-subtle","subtle"],["--oc-border","border"],["--oc-hover","hover"],["--oc-selection","selection"],["--oc-focus","focus"],["--oc-primary","primary"],["--oc-muted-surface","mutedSurface"],["--oc-elevated-fg","elevatedForeground"],["--oc-active","active"],["--oc-selection-fg","selectionForeground"],["--oc-primary-fg","primaryForeground"],["--oc-primary-text","primaryText"],["--oc-success-text","successText"],["--oc-warning-text","warningText"],["--oc-error-text","errorText"],["--oc-info-text","infoText"],["--oc-success","success"],["--oc-warning","warning"],["--oc-error","error"],["--oc-info","info"],["--oc-font","font"],["--oc-mono","mono"],["--oc-radius","radius"],["--surface-background","background"],["--surface-elevated","elevated"],["--surface-foreground","foreground"],["--surface-muted-foreground","muted"],["--surface-subtle","subtle"],["--interactive-border","border"],["--interactive-hover","hover"],["--interactive-selection","selection"],["--interactive-focus-ring","focus"],["--primary","primary"],["--surface-muted","mutedSurface"],["--surface-elevated-foreground","elevatedForeground"],["--interactive-active","active"],["--interactive-selection-foreground","selectionForeground"],["--primary-foreground","primaryForeground"],["--primary-text","primaryText"],["--success-text","successText"],["--warning-text","warningText"],["--error-text","errorText"],["--info-text","infoText"],["--status-success","success"],["--status-warning","warning"],["--status-error","error"],["--status-info","info"],["--font-sans","font"],["--font-mono","mono"],["--radius","radius"]],Er=[["--oc-syntax-keyword","--syntax-keyword","syntaxKeyword"],["--oc-syntax-string","--syntax-string","syntaxString"],["--oc-syntax-number","--syntax-number","syntaxNumber"],["--oc-syntax-function","--syntax-function","syntaxFunction"],["--oc-syntax-type","--syntax-type","syntaxType"],["--oc-syntax-comment","--syntax-comment","syntaxComment"],["--oc-syntax-variable","--syntax-variable","syntaxVariable"],["--oc-syntax-operator","--syntax-operator","syntaxOperator"]],Do=(e,r)=>{r.style.colorScheme=e.mode;for(let[s,i]of Sr)r.style.setProperty(s,e.tokens[i]);for(let[s,i,a]of Er){let m=e.tokens[a]??"";r.style.setProperty(s,m),r.style.setProperty(i,m)}r.style.setProperty("font-family",e.tokens.font),r.style.setProperty("font-size",e.tokens.fontSize??"0.875rem"),r.style.setProperty("line-height","1.45"),r.style.setProperty("color",e.tokens.foreground)},xt=(e,r)=>{if(Do(e.theme,r),r.dataset)r.dataset.ocSurface=e.surface,r.dataset.ocTheme=e.theme.mode};var gr={"surface-background":"bg","surface-elevated":"elevated","surface-elevated-foreground":"elevated-fg","surface-foreground":"fg","surface-muted-foreground":"muted","surface-muted":"muted-surface","surface-subtle":"subtle","interactive-border":"border","interactive-hover":"hover","interactive-active":"active","interactive-selection":"selection","interactive-selection-foreground":"selection-fg","interactive-focus-ring":"focus",primary:"primary","primary-foreground":"primary-fg","primary-text":"primary-text","success-text":"success-text","warning-text":"warning-text","error-text":"error-text","info-text":"info-text","status-success":"success","status-warning":"warning","status-error":"error","status-info":"info","font-sans":"font","font-mono":"mono",radius:"radius"},v=(e,r)=>`var(--${e}, var(--oc-${gr[e]}, ${r}))`,X=v("surface-background","transparent"),Be=v("surface-elevated","transparent"),re=v("surface-elevated-foreground","inherit"),N=v("surface-foreground","inherit"),b=v("surface-muted-foreground","gray"),_r=v("surface-muted","transparent"),j=v("interactive-border","currentColor"),M=v("interactive-hover","transparent"),z=v("interactive-active","transparent"),Ct=v("interactive-selection","transparent"),kt=v("interactive-selection-foreground","inherit"),W=v("primary","currentColor"),It=v("primary-text","inherit"),Pt=v("error-text","inherit"),Tr=v("font-sans","inherit"),Gt=v("font-mono","monospace"),Vo=v("radius","9px"),Mt=`calc(${Vo} - 2px)`,Ho=`calc(${Vo} - 4px)`,A=(e,r,s="transparent")=>`color-mix(in srgb, ${e} ${r}%, ${s})`,Bo=`background-image: linear-gradient(${M}, ${M});`,Ut=(e,r="0.5px")=>`box-shadow: inset 0 0 0 ${r} ${e}, var(--oc-sdk-field-lift);`,wt="border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);",Fo="box-shadow: var(--oc-sdk-lit);",Nt=`inset 0 0.5px 0 0 ${A(N,8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`,mr=`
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
  --oc-sdk-field-lift: ${Nt};
  --oc-sdk-raised-lift: ${Nt};
  --oc-sdk-lit: ${Nt};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`,He=(e)=>{let r=v(`status-${e}`,"currentColor");return`
.oc-sdk[data-tone="${e}"], .oc-sdk [data-tone="${e}"] { --oc-sdk-tone: ${r}; --oc-sdk-tone-text: ${v(`${e}-text`,"inherit")}; }`},n=(e)=>`calc(${e}rem / 14)`,Rr=`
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
`,Wo=`${mr}
.oc-sdk { color: ${N}; font-family: ${Tr}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${Bo} }
.oc-sdk-mono { font-family: ${Gt}; }
.oc-sdk-muted { color: ${b}; }
${He("success")}${He("warning")}${He("error")}${He("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${W}; --oc-sdk-tone-text: ${It}; }

.oc-sdk-btn { border-radius: ${Mt}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${Ho}; }
.oc-sdk-btn[data-variant="default"] { color: ${It}; background: ${A(W,10,X)}; border-color: ${A(W,12)}; ${Fo} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${A(W,16,X)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${A(W,22,X)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${_r}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${M}, ${M}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${z}, ${z}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${re}; ${wt} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${M}, ${M}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${z}, ${z}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${M}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${z}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error","red")}; color: ${Pt}; background: ${A("var(--oc-sdk-tone)",7,X)}; border-color: ${A("var(--oc-sdk-tone)",12)}; ${Fo} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${A("var(--oc-sdk-tone)",9,X)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${A("var(--oc-sdk-tone)",11,X)}; box-shadow: none; }

.oc-sdk-field-note { color: ${b}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${Pt}; }
.oc-sdk-input { border-radius: ${Mt}; background: var(--oc-sdk-field-bg); color: ${re}; ${Ut("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${b}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${M}, ${M}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${Ut(A(N,26),"1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${Ut(v("status-error","red"),"1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${Gt}; }

.oc-sdk-search-icon { color: ${b}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${W}; }
.oc-sdk-search-clear { border-radius: ${Ho}; color: ${b}; }
.oc-sdk-search-clear:hover { background: ${M}; color: ${N}; }

.oc-sdk-trigger { border-radius: ${Mt}; background: var(--oc-sdk-raised-bg); color: ${re}; ${wt} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${M}, ${M}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${z}, ${z}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${b}; }
.oc-sdk-trigger-chevron { color: ${b}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${re}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${Be}; background-clip: padding-box; color: ${re}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${M}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${Ct}; color: ${kt}; }
.oc-sdk-option-check { color: ${N}; }
.oc-sdk-option[data-destructive="true"] { color: ${Pt}; }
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
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${Bo} }
.oc-sdk-check-desc { color: ${b}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${A(N,4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${b}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${N}; }
.oc-sdk-tab[aria-selected="true"] { color: ${kt}; background: ${Ct}; border-color: ${j}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${re}; background: var(--oc-sdk-raised-bg); ${wt} }
.oc-sdk-tab-count { color: ${b}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${A(N,6)}; color: ${b}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${A("var(--oc-sdk-tone)",15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${M}; }
.oc-sdk-row[aria-selected="true"] { background: ${Ct}; color: ${kt}; }
.oc-sdk-row-lead { font-family: ${Gt}; color: ${b}; }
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

.oc-sdk-text a { color: ${It}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${A(j,60)}; }
`,k=`
${Je}
${Rr}
${Wo}`;var Xo="oc-sdk-ui-style",se=(e)=>{while(e.firstChild)e.removeChild(e.firstChild)},I=(e)=>{let r=document.getElementById(Xo);if(r instanceof HTMLStyleElement){if(r.textContent!==e)r.textContent=e;return}Qe(document);let s=document.createElement("style");s.id=Xo,s.textContent=e,document.head.appendChild(s)},C=(e,r)=>{let s=document.createElement(e);if(r)s.className=r;return s},q=(e)=>{let r=C("button",e);return r.type="button",r},F=(e,r)=>{let s=r??"";if(e.textContent!==s)e.textContent=s};var fr=()=>{let e=document.createElement("span");return e.className="oc-sdk-spinner-ring",e.setAttribute("aria-hidden","true"),e},ne=(e,r)=>{I(k);let s=r,i=q("oc-sdk oc-sdk-btn"),a=fr(),m=document.createElement("span");i.append(m),e.append(i);let d=()=>{if(i.dataset.variant=s.variant??"default",i.dataset.size=s.size??"default",i.disabled=Boolean(s.disabled)||Boolean(s.loading),i.dataset.loading=s.loading?"true":"false",i.setAttribute("aria-busy",s.loading?"true":"false"),s.loading&&a.parentNode!==i)i.prepend(a);else if(!s.loading&&a.parentNode===i)a.remove();F(m,s.label)},c=()=>{if(s.disabled||s.loading)return;s.onClick()};return i.addEventListener("click",c),d(),{update:(U)=>{s={...s,...U},d()},dispose:()=>{i.removeEventListener("click",c),i.remove()}}};var Ar=/(!?)\[([^[\]]*)\]\((https?:\/\/[^()\s]+)\)/g,Or=(e)=>{try{let r=new URL(e);return r.protocol==="http:"||r.protocol==="https:"}catch{return!1}},$o=(e)=>{let r=[],s=0;for(let i of e.matchAll(Ar)){let a=i.index??0;if(a>s)r.push({kind:"text",text:e.slice(s,a)});let m=i[1]??"",d=(i[2]??"").trim(),c=i[3]??"";if(!Or(c))r.push({kind:"text",text:i[0]});else if(m==="!")r.push({kind:"image",src:c,alt:d});else r.push({kind:"link",href:c,label:d||c});s=a+i[0].length}if(s<e.length)r.push({kind:"text",text:e.slice(s)});return r},Lt=(e,r)=>{I(k);let s=r,i=C("div","oc-sdk oc-sdk-text");e.append(i);let a=(d)=>{if(!(d.target instanceof HTMLAnchorElement)||!s.onOpenUrl)return;d.preventDefault(),s.onOpenUrl(d.target.href)},m=()=>{se(i);for(let d of $o(s.text))if(d.kind==="text")i.append(document.createTextNode(d.text));else if(d.kind==="link"){let c=C("a");c.href=d.href,c.rel="noopener noreferrer",c.target="_blank",c.textContent=d.label,i.append(c)}else{let c=C("img");c.src=d.src,c.alt=d.alt,c.loading="lazy",c.referrerPolicy="no-referrer",i.append(c)}};return i.addEventListener("click",a),m(),{update:(d)=>{s={...s,...d},m()},dispose:()=>{i.removeEventListener("click",a),i.remove()}}};var Dt=Ot(),Xe=document.querySelector("#root");if(!Xe)throw Error("Agent Desk: missing root");var Ko=document.createElement("div"),Ht=(e)=>{let r=document.createElement("div");r.textContent=e,Ko.prepend(r)},qo=!1;Dt.onReady((e)=>{if(xt(e,document.documentElement),qo)return;qo=!0,Lt(Xe,{text:"Agent Desk"}),ne(Xe,{label:"Start a session",onClick:()=>{Dt.serviceRequest({method:"POST",path:"/start",body:JSON.stringify({directory:e.directory})}).then((r)=>Ht(r.body)).catch(()=>Ht("The service did not answer."))}}),Xe.append(Ko)});Dt.onServiceEvent(({topic:e,data:r})=>Ht(`${e}: ${JSON.stringify(r)}`));})();
