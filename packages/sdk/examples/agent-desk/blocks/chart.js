(()=>{var _="openchamber.sdk",T=1;var Qe=`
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
`;function Ye(e){let r=e.documentElement;if(r.hasAttribute("data-oc-scrollbar-activity"))return;r.setAttribute("data-oc-scrollbar-activity","");let s=new WeakMap;e.addEventListener("scroll",(i)=>{let u=i.target===e?r:i.target;if(!(u instanceof Element))return;if(!u.hasAttribute("data-oc-scrolling"))u.setAttribute("data-oc-scrolling","");let m=s.get(u);if(m!==void 0)clearTimeout(m);s.set(u,setTimeout(()=>{s.delete(u),u.removeAttribute("data-oc-scrolling")},1000))},{capture:!0,passive:!0})}var zo=`(${Ye.toString()})(document);`;var Ze=128,et=65536;var Ae=128;var Oe=65536;var tt=8000,ot=192000,rt=120000;var Qt=(e)=>{let r=[],s=0,i=0;return{push:(u)=>{r.push(u),i+=u.length;while(i-s>e&&r.length>1){let m=r.shift();i-=m?.length??0,s=0}},pull:(u)=>{let m=0;while(m<u.length&&r.length>0){let S=r[0],d=Math.min(u.length-m,S.length-s);if(u.set(S.subarray(s,s+d),m),m+=d,s+=d,s>=S.length)r.shift(),i-=S.length,s=0}u.fill(0,m)},clear:()=>{r.length=0,s=0,i=0},get size(){return i-s}}};var to=/^[a-z][a-z0-9-]{0,39}$/;var Yt=(e)=>Object(e)===e&&!Array.isArray(e),st=(e,r)=>Object.keys(e).every((s)=>r.includes(s)),Zt=(e)=>String(e)===e&&e.length>=1&&e.length<=60,eo=(e)=>String(e)===e&&e.length>=1&&e.length<=80,oo=(e)=>{if(!Array.isArray(e)||e.length>4)return!1;let r=new Set;for(let s of e){if(!Yt(s)||!to.test(s.id)||!Zt(s.label))return!1;if(s.disabled!==void 0&&s.disabled!==!0&&s.disabled!==!1)return!1;if(r.has(s.id))return!1;if(r.add(s.id),s.kind==="button"){if(!st(s,["kind","id","label","disabled"]))return!1;continue}if(s.kind!=="select"||!st(s,["kind","id","label","value","options","disabled"]))return!1;if(!eo(s.value)||!Array.isArray(s.options)||s.options.length<1||s.options.length>16)return!1;let i=new Set;for(let u of s.options){if(!Yt(u)||!st(u,["value","label"])||!eo(u.value)||!Zt(u.label)||i.has(u.value))return!1;i.add(u.value)}if(!i.has(s.value))return!1}return!0};var ro=["{id}","{segment}","{segments+}"];var wr=new Set(ro);var so=["turn-finished","turn-failed","permission-asked","question-asked","turn-started","session-created","session-archived","session-deleted"];var Br=new Set(so);var xe=20000000,Ce=256;var nt=(e)=>("bytes"in e)?e.bytes.byteLength:e.content.length,no=(e,r)=>{if(e.path!==r.path||e.readOnly!==r.readOnly)return!1;if(e.encoding==="text"||r.encoding==="text")return e.encoding==="text"&&r.encoding==="text"&&e.content===r.content;if(e.bytes.byteLength!==r.bytes.byteLength)return!1;for(let s=0;s<e.bytes.byteLength;s+=1)if(e.bytes[s]!==r.bytes[s])return!1;return!0};var io=/^[A-Za-z0-9_-]{1,80}$/;var ao=["left","right","top","bottom"];var uo=(e,r=0,s={remaining:16000})=>{if(--s.remaining<0||r>=32)return!1;if(e===null)return!0;let i=Array.isArray(e)?e:Object(e)===e?Object.values(e):[];for(let u of i)if(!uo(u,r+1,s))return!1;return!0},it=(e)=>{if(e===null||e===!0||e===!1)return!0;if(Array.isArray(e))return Object.keys(e).every((r)=>/^(0|[1-9]\d*)$/.test(r)&&Number(r)<e.length)&&e.every(it);if(Object(e)===e){let r=Object.getPrototypeOf(e);return(r===null||r===Object.prototype)&&Object.values(e).every(it)}return String(e)===e||Number.isFinite(e)},at=(e)=>{try{if(String(e.id)!==e.id||!io.test(e.id)||!Number.isFinite(e.anchor.x)||Math.abs(e.anchor.x)>1e5||!Number.isFinite(e.anchor.y)||Math.abs(e.anchor.y)>1e5||!Number.isFinite(e.anchor.width)||!Number.isFinite(e.anchor.height)||e.anchor.width<=0||e.anchor.height<=0||e.anchor.width>1e5||e.anchor.height>1e5||!Number.isInteger(e.width)||e.width<160||e.width>640||!Number.isInteger(e.height)||e.height<48||e.height>480||e.side!==void 0&&!ao.includes(e.side)||e.focus!==void 0&&e.focus!==!0&&e.focus!==!1||!uo(e.data)||!it(e.data))return!1;return JSON.stringify(e.data).length<=16000}catch{return!1}};var co=/^[0-9a-f]{7,64}$/i,lo=(e)=>co.test(e),ut=255,po=(e,r,s)=>({openSurface:(i,u)=>e({channel:_,v:T,type:"open-surface",id:r(),payload:u===void 0?{surfaceId:i}:{surfaceId:i,options:u}}),openCommit:(i)=>lo(i)?e({channel:_,v:T,type:"open-commit",id:r(),payload:{sha:i}}):s("Commit id must be 7 to 64 hex characters."),openWalkthrough:({base:i})=>{let u=i.trim();if(!u||u.length>ut)return s(`Base must contain 1 to ${ut} characters.`);return e({channel:_,v:T,type:"open-walkthrough",id:r(),payload:{base:u}})}});var lt=2000;var Eo=["file","directory","other","missing"],pt=(e)=>Boolean(e&&"sessionId"in e),dt=(e)=>Boolean(e&&"sent"in e&&!("sessionId"in e));var ke=500,Ie=32000,go=16000,_o=128,To=200,Pe=2000,mo=16000,Ro=80,yo=200,fo=16000;var ho=2000;var St=20000,Ge=1024,Me=2000000;var Ue=64000,we=8000,Et=4000;var gt=960000;var vo=999,bo=1e4,Se=500,Ao=["HOST_UNAVAILABLE","HOST_TIMEOUT","HOST_REJECTED","DISCONNECTED","DISABLED","BAD_PATH","NO_INTEGRATION","NO_SERVICE","SERVICE_FAILED","REQUEST_FAILED","RESPONSE_TOO_LARGE","NO_SESSION","SESSION_BUSY","NOT_GRANTED","NO_DIRECTORY","NOT_FOUND","FILE_TOO_LARGE","DENIED","NO_MODEL","MODEL_FAILED","UNSUPPORTED"],Oo=["stopped","starting","ready","failed"],nr=new Set(Ao),xo=(e)=>nr.has(e),Co=(e)=>e&&xo(e)?e:"HOST_REJECTED",re=(e)=>{if(e===void 0)return!1;if(e===null||e===!0||e===!1)return!0;if(String(e)===e)return!0;if(Number(e)===e)return Number.isFinite(e);if(Array.isArray(e))return e.every(re);if(Object(e)===e)return Object.values(e).every(re);return!1},ko=(e)=>re(e)&&JSON.stringify(e).length<=fo,So=(e)=>e?.trim().slice(0,yo)??"",j=(e)=>{let r=e.id.trim().slice(0,_o),s=e.title.trim().slice(0,To),i=e.url.trim().slice(0,Pe),u=e.text?.trim().slice(0,mo),m=e.author?.trim().slice(0,Ro),S=e.kind==="pull"?"pull":"issue",d={providerId:e.providerId.trim(),id:r,title:s||r,url:i,kind:S};if(u)d.text=u;if(m)d.author=m;if(S==="pull"){let x=So(e.branches?.head),M=So(e.branches?.base);if(x&&M)d.branches={head:x,base:M}}if(ko(e.data))d.data=e.data;return d},_t=(e)=>{let r=j(e);if(e.projectId)r.projectId=e.projectId;if(e.navigation)r.navigation=e.navigation;if(e.worktree)r.worktree=e.worktree;return r},Tt=(e)=>{let r={text:e.text.trim().slice(0,go)};if(e.send)r.send=!0;return r},mt=(e)=>{if(e===null||!Number.isFinite(e))return null;return Math.min(vo,Math.max(0,Math.round(e)))},Rt=(e)=>{if(!Number.isFinite(e))return 0;return Math.min(bo,Math.max(0,Math.ceil(e)))};var se=(e)=>e.length>0&&e.length<=Ge&&!e.includes("\x00")&&!e.includes("\\");var Ee=(e)=>{if(!e.startsWith("/")||e.includes("\x00")||e.includes("\\")||e.includes("://"))return!1;if(e.length>ho)return!1;return!e.split("/").some((s)=>s==="."||s==="..")},ir=new Set(Oo),yt=(e)=>Boolean(e&&"status"in e&&ir.has(String(e.status))&&!("body"in e)),ft=(e)=>Boolean(e&&"content"in e&&String(e.content)===e.content),ht=(e)=>Boolean(e&&"written"in e&&e.written===!0),vt=(e)=>Boolean(e&&"entries"in e&&Array.isArray(e.entries)),ar=new Set(Eo),bt=(e)=>Boolean(e&&"kind"in e&&"size"in e&&ar.has(String(e.kind))&&Number.isFinite(e.size)),At=(e)=>Boolean(e&&"text"in e&&String(e.text)===e.text&&!("status"in e)),ur=new Set(["workspace","shells","ready","directory","session","connection","settings","session-lifecycle","item","resolve","action","service-event","status-control-event","popover-closed","file-open","file-snapshot","file-saved","generate-late","microphone-audio","microphone-ended"]),cr=(e)=>Object(e)===e?e:null,ct=(e)=>String(e)===e&&e.length>0,lr=(e)=>{if(!ct(e.id))return null;if(e.ok===!0){let r={channel:_,v:T,type:"result",id:e.id,ok:!0};if(Object(e.payload)===e.payload)r.payload=e.payload;return r}if(e.ok===!1&&ct(e.error))return{channel:_,v:T,type:"result",id:e.id,ok:!1,error:e.error,code:Co(ct(e.code)?e.code:void 0)};return null},Ot=(e)=>{let r=cr(e);if(!r||r.channel!==_||r.v!==T)return null;if(r.type==="result")return lr(r);if(!ur.has(String(r.type))||Object(r.payload)!==r.payload)return null;return r};var Io=(e,r,s,i)=>{let u={channel:_,v:T},m=(d)=>d!==void 0&&(!d.trim()||d.length>1024),S=()=>s("UNSUPPORTED","This OpenChamber cannot target a session or remove a link.");return{sessionLink:(d)=>{if(m(d.sessionId))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(d.sessionId!==void 0&&!i())return S();return e({...u,type:"session-link",id:r(),payload:{...j(d),sessionId:d.sessionId}})},sessionUnlink:({url:d,sessionId:x})=>{if(m(x))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(!i())return S();let M=d.trim().slice(0,Pe);if(!M)return s("BAD_PATH","A link URL is required.");return e({...u,type:"session-unlink",id:r(),payload:{url:M,sessionId:x}})}}};var xt=67108864,Po=300000,Ne=(e)=>Boolean(e&&"status"in e&&"body"in e&&Number.isInteger(e.status)),Go=(e)=>Boolean(e&&"status"in e&&"bytes"in e&&Number.isInteger(e.status)&&e.bytes instanceof Uint8Array),Mo=(e,r,s,i,u)=>{async function m(S){if(!Ee(S.path))return i();let d=S.responseType==="bytes",x=S.bytes!==void 0||d;if(x&&!u())return s("UNSUPPORTED","This OpenChamber cannot move bytes between a panel and its service.");if(S.bytes!==void 0){if(!(S.bytes instanceof Uint8Array)||S.body!==void 0||S.method==="GET")return s("HOST_REJECTED","Send bytes as a Uint8Array, without a body, on a method other than GET.");if(S.bytes.byteLength>xt)return s("FILE_TOO_LARGE",`Bytes are over ${xt}.`)}let M={channel:_,v:T,type:"service-request",id:r(),payload:S},V=await(x?e(M,Po):e(M));if(d){if(Go(V))return V}else if(Ne(V))return V;return s("HOST_REJECTED","Host service request result was empty.")}return m};var Uo=(e)=>{if(!e||Object(e)!==e)return!1;let r=e;if(r.kind==="image"){let s=String(r.mime),i=String(r.dataUrl),u=r.background===null?null:String(r.background);return s===r.mime&&s.length>0&&i===r.dataUrl&&i.startsWith("data:")&&(u===null||u===r.background)}if(r.kind==="symbol"){let s=String(r.symbol),i=r.color===null?null:String(r.color);return s===r.symbol&&s.length>0&&(i===null||i===r.color)}return!1};var wo=(e,r,s,i)=>{let u={channel:_,v:T},m=async(S)=>{if(S.kind!=="projects")s(S.projectId);let d=await e({...u,type:"workspace-read",id:r(),payload:S});if(!d||!("kind"in d)||!("state"in d)||d.kind!==S.kind)return i("Host did not return workspace data.");return d};return{listProjects:async()=>{let S=await m({kind:"projects"});if(S.kind!=="projects")return i("Expected projects.");return S},getProjectIcon:async(S)=>{s(S);let d=await e({...u,type:"project-icon",id:r(),payload:{projectId:S}});if(!Uo(d))return i("Host did not return a project icon.");return d},listWorktrees:async(S)=>{let d=await m({kind:"worktrees",projectId:S});if(d.kind!=="worktrees")return i("Expected worktrees.");return d},listSessions:async(S)=>{let d=await m({kind:"sessions",projectId:S});if(d.kind!=="sessions")return i("Expected sessions.");return d}}};var No=(e)=>("key"in e)&&("metaKey"in e)&&("ctrlKey"in e),pr=(e)=>(e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s";class p extends Error{code;constructor(e,r){super(r);this.name="HostRequestError",this.code=e}}var Lo=()=>Promise.reject(new p("BAD_PATH",'Request path must start with "/" and stay on the declared origin.')),Le=()=>Promise.reject(new p("BAD_PATH",`File path must be 1 to ${Ge} characters without NUL or backslash.`)),De=(e)=>{if(e===void 0)return;if(Object(e)!==e||Array.isArray(e)||e.scope!==void 0&&e.scope!=="instance"&&e.scope!=="device")throw new p("HOST_REJECTED",'Storage scope must be "instance" or "device".');return e.scope==="device"?"device":void 0},g=(e)=>(e.value+=1,`oc-${e.value}`),Ct=(e={})=>{let r=e.target??("window"in globalThis?window:null);if(!r)throw new p("HOST_UNAVAILABLE","No window. connectHost runs in a browser frame.");let s=e.acceptSource??((t)=>t===r.parent),i=e.requestTimeoutMs??St,u=new Set,m=new Set,S=new Set,d=new Set,x=new Set,M=new Set,V=new Set,_e=new Set,Te=new Set,me=new Set,Re=new Set,Y=new Set,$e=[],ae=null,ue=null,ye=new Set,fe=new Set,ce=null,le=null,Ke=!1,Z=new Map,ee=new Map,te=new Map,H=!1,E={value:0},l=null,W=null,pe=!1,de=!1,Ht=null,N=null,Bt=(t)=>{if(!t)return null;return{sessionId:t.id,phase:t.busy?"started":"completed"}},U=(t)=>{r.parent.postMessage(t,"*")},Ft=()=>{if(H||r.parent===r||Y.size===0||l?.features?.lateGenerateResults!==!0)return;U({channel:_,v:T,type:"generate-late-listen"})},f=(t,o)=>{for(let c of t)try{c(o)}catch(a){console.error(a)}},Vt=(t)=>{if(!(t instanceof MessageEvent))return;if(!s(t.source))return;let o=Ot(t.data);if(!o)return;if(o.type==="workspace"){let a=ee.get(o.payload.subscriptionId);if(a)f([a],o.payload.snapshot);return}if(o.type==="shells"){let a=te.get(o.payload.subscriptionId);if(a)f([a],o.payload.snapshot);return}if(o.type==="microphone-audio"){N?.queue.push(o.payload.samples);return}if(o.type==="microphone-ended"){let a=N;if(!a)return;N=null,a.release(),f(a.endedListeners,o.payload.reason);return}if(o.type==="ready"){if(l=o.payload,W=Bt(o.payload.session),f(u,o.payload),f(m,o.payload.directory),f(S,o.payload.session),W)f(d,W);if(f(x,o.payload.connection),f(M,o.payload.settings),f(V,o.payload.item),o.payload.block)f(_e,o.payload.block);Ft();return}if(o.type==="service-event"){f(Te,o.payload);return}if(o.type==="generate-late"){if(Y.size===0)$e.push(o.payload);else f(Y,o.payload);return}if(o.type==="directory"){if(l)l={...l,directory:o.payload.directory};f(m,o.payload.directory);return}if(o.type==="session"){if(l)l={...l,session:o.payload.session};if(!o.payload.session)W=null;else if(W?.sessionId!==o.payload.session.id)W=Bt(o.payload.session);f(S,o.payload.session);return}if(o.type==="session-lifecycle"){W=o.payload,f(d,o.payload);return}if(o.type==="connection"){if(l)l={...l,connection:o.payload.connection};f(x,o.payload.connection);return}if(o.type==="settings"){if(l)l={...l,settings:o.payload.settings};f(M,o.payload.settings);return}if(o.type==="item"){if(l)l={...l,item:o.payload.item};f(V,o.payload.item);let a=t.ports[0];a?.postMessage(null),a?.close();return}if(o.type==="status-control-event"){f(me,o.payload);return}if(o.type==="popover-closed"){f(Re,o.payload);return}if(o.type==="action"){let a=(y)=>{if(!H)U({channel:_,v:T,type:"action-result",id:o.id,payload:y})},R=ue;if(!R){a({ok:!1,error:"This extension does not handle background actions."});return}Promise.resolve().then(()=>R(o.payload)).then(()=>a({ok:!0}),(y)=>{let h=(y instanceof Error?y.message:String(y)).trim();a({ok:!1,error:(h||"Action failed.").slice(0,Se)})});return}if(o.type==="file-open"){let a=o.payload;if(le&&no(le,a))return;le=a,f(ye,o.payload);return}if(o.type==="file-saved"){f(fe,o.payload.version);return}if(o.type==="file-snapshot"){let a=(h)=>{if(!H)U({channel:_,v:T,type:"file-snapshot-result",id:o.id,payload:h})},R=(h)=>a({error:(h.trim()||"Could not read the edited file.").slice(0,Se)}),y=ce;if(!y){R("This extension does not edit files.");return}Promise.resolve().then(()=>y(o.payload.purpose)).then((h)=>{if(nt(h)>xe){R(`The file is over ${xe} ${"bytes"in h?"bytes":"characters"}.`);return}if(h.version.length>Ce){R(`The snapshot version is over ${Ce} characters.`);return}a({snapshot:"bytes"in h?{bytes:h.bytes,version:h.version}:{content:h.content,version:h.version}})},(h)=>R(h instanceof Error?h.message:String(h)));return}if(o.type==="resolve"){let a=(y)=>{U({channel:_,v:T,type:"resolve-result",id:o.id,payload:y})},R=ae;if(!R){a({error:"This extension does not resolve commands."});return}Promise.resolve().then(()=>R(o.payload)).then((y)=>a({item:y?j(y):null}),(y)=>{let h=(y instanceof Error?y.message:String(y)).trim();a({error:(h||"Command failed.").slice(0,Se)})});return}let c=Z.get(o.id);if(!c)return;if(clearTimeout(c.timer),Z.delete(o.id),o.ok){c.resolve(o.payload);return}c.reject(new p(o.code,o.error))};r.addEventListener("message",Vt),U({channel:_,v:T,type:"hello"});let k=(t,o=i)=>{if(H||r.parent===r)return Promise.reject(new p("HOST_UNAVAILABLE","No host frame. This page is not in an iframe."));return new Promise((c,a)=>{let R=setTimeout(()=>{Z.delete(t.id),a(new p("HOST_TIMEOUT","Host did not answer in time."))},o);Z.set(t.id,{resolve:c,reject:a,timer:R}),U(t)})},C=(t)=>k(t).then(()=>{return}),O={channel:_,v:T},je=(t)=>{if(!H&&r.parent!==r)U(t)},Wt=()=>je({...O,type:"file-save"}),ze=()=>{if(!H&&r.parent!==r)U({...O,type:"microphone-close",id:g(E)})},Ko=async()=>{if(N)throw new p("HOST_REJECTED","The microphone is already open in this frame.");if(l?.features?.microphone!==!0)throw new p("UNSUPPORTED","This OpenChamber cannot share the microphone with extensions.");let t=globalThis.AudioContext;if(typeof t!=="function")throw new p("UNSUPPORTED","This frame has no Web Audio.");let o=new t;if(o.sampleRate<tt||o.sampleRate>ot)throw o.close().catch(()=>{return}),new p("UNSUPPORTED",`Audio at ${o.sampleRate} Hz is not supported.`);let c=o.state==="suspended"?o.resume().catch(()=>{return}):void 0,a=Qt(Math.round(o.sampleRate/4)),R=o.createScriptProcessor(1024,1,1);R.onaudioprocess=(D)=>a.pull(D.outputBuffer.getChannelData(0));let y=o.createMediaStreamDestination();R.connect(y);let h=new Set,oe={queue:a,endedListeners:h,release:()=>{R.onaudioprocess=null,R.disconnect(),a.clear();for(let D of y.stream.getTracks())D.stop();o.close().catch(()=>{return})}};N=oe;try{let D=await k({...O,type:"microphone-open",id:g(E),payload:{sampleRate:o.sampleRate}},rt);if(!D||!("opened"in D)||D.opened!==!0)throw new p("HOST_REJECTED","Host did not open the microphone.");if(await c,N!==oe)throw new p("DISCONNECTED","The microphone closed while it was opening.")}catch(D){if(N===oe)N=null;throw oe.release(),ze(),D}return{stream:y.stream,close:()=>{if(N!==oe)return;N=null,oe.release(),ze()},onEnded:(D)=>(h.add(D),()=>{h.delete(D)})}},Xt=(t)=>{if(!No(t)||!pr(t))return;t.preventDefault(),Wt()},qt=(t)=>{if(!No(t)||t.key!=="Escape"||l?.surface!=="popover"||!l.popover)return;t.preventDefault(),zt(l.popover.id,"escape").catch(()=>{return})},he=()=>{let t=l?.surface==="popover"?l.popover:void 0;if(!t)return;let o=pe||de;if(Ht===o)return;Ht=o,Jt(t.id,o).catch(()=>{return})},ve=()=>{if(l?.surface!=="popover"||pe)return;pe=!0,he()},$t=(t)=>{if(l?.surface!=="popover"||t.relatedTarget!==null||!pe)return;pe=!1,he()},Kt=()=>{if(l?.surface!=="popover"||de)return;de=!0,he()},jt=()=>{if(l?.surface!=="popover"||!de)return;de=!1,he()},B=(t,o=1024)=>{if(!t.trim()||t.length>o)throw new p("HOST_REJECTED",`Identity must contain 1 to ${o} characters.`)},Je=async(t,o)=>{if(t.kind!=="projects")B(t.projectId);let c=g(E);ee.set(c,o);try{await C({...O,type:"workspace-subscribe",id:g(E),payload:{subscriptionId:c,query:t}})}catch(a){if(ee.delete(c),!H)U({...O,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:c}});throw a}return()=>{if(!ee.delete(c)||H)return;U({...O,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:c}})}},jo=async(t,o)=>{if(t.kind==="session")B(t.sessionId);if(t.kind==="project")B(t.projectId);let c=g(E);te.set(c,o);try{await C({...O,type:"shells-subscribe",id:g(E),payload:{subscriptionId:c,scope:t}})}catch(a){if(te.delete(c),!H)U({...O,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:c}});throw a}return()=>{if(!te.delete(c)||H)return;U({...O,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:c}})}},be=async(t)=>{if("key"in t&&(t.key.length===0||t.key.length>Ze))throw new p("HOST_REJECTED","Storage key must contain 1 to 128 characters.");if(t.op==="set"&&!re(t.value))throw new p("HOST_REJECTED","Storage values must be JSON.");if(t.op==="set"&&new TextEncoder().encode(JSON.stringify(t.value)).length>et)throw new p("HOST_REJECTED","Storage value exceeds 64 KiB.");if(t.scope==="device"&&l?.features?.deviceStorage!==!0)throw new p("UNSUPPORTED","This host does not support device storage.");let o=await k({...O,type:"storage",id:g(E),payload:t});if(!o||!("storage"in o)||o.op!==t.op)throw new p("HOST_REJECTED","Host did not return storage data.");return o},zt=(t,o)=>l?.features?.popovers!==!0&&!(l?.surface==="popover"&&l.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):C({...O,type:"popover-close",id:g(E),payload:o?{id:t,reason:o}:{id:t}}),Jt=(t,o)=>l?.features?.popovers!==!0&&!(l?.surface==="popover"&&l.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):C({...O,type:"popover-anchor",id:g(E),payload:{id:t,active:o}});return r.addEventListener("keydown",qt,!0),r.addEventListener("pointerover",ve),r.addEventListener("pointermove",ve),r.addEventListener("pointerout",$t),r.addEventListener("focus",Kt),r.addEventListener("blur",jt),{onAction:(t)=>(ue=t,()=>{if(ue===t)ue=null}),...wo(k,()=>g(E),B,(t)=>Promise.reject(new p("HOST_REJECTED",t))),onProjects:(t)=>Je({kind:"projects"},(o)=>{if(o.kind==="projects")t(o)}),onWorktrees:(t,o)=>Je({kind:"worktrees",projectId:t},(c)=>{if(c.kind==="worktrees")o(c)}),onSessions:(t,o)=>Je({kind:"sessions",projectId:t},(c)=>{if(c.kind==="sessions")o(c)}),onRunningShells:(t,o)=>jo(t,o),readShellOutput:async(t,o)=>{B(t,Ae);let c=o?.cursor;if(c!==void 0&&(!Number.isInteger(c)||c<0))throw new p("HOST_REJECTED","Shell output cursor must be a non-negative integer.");let a=o?.tailBytes;if(a!==void 0&&(!Number.isInteger(a)||a<1||a>Oe))throw new p("HOST_REJECTED",`Shell output tailBytes must be an integer between 1 and ${Oe}.`);let y=await k({...O,type:"shell-output",id:g(E),payload:{shellId:t,cursor:c,tailBytes:a}});if(!y||typeof y.output!=="string"||!Number.isFinite(y.cursor))throw new p("HOST_REJECTED","Host did not return shell output.");return y},stopShell:async(t)=>{if(B(t,Ae),(await k({...O,type:"shell-stop",id:g(E),payload:{shellId:t}}))?.stopped!==!0)throw new p("HOST_REJECTED","Host did not stop the shell.");return{stopped:!0}},openSession:async(t,o)=>{B(t),await C({...O,type:"open-session",id:g(E),payload:{sessionId:t,messageId:o?.messageId}})},storage:{get:async(t,o)=>{let c=De(o),a={op:"get",key:t};if(c)a.scope=c;let R=await be(a);return R.op==="get"&&R.found?R.value:void 0},set:async(t,o,c)=>{let a=De(c),R={op:"set",key:t,value:o};if(a)R.scope=a;await be(R)},delete:async(t,o)=>{let c=De(o),a={op:"delete",key:t};if(c)a.scope=c;await be(a)},keys:async(t)=>{let o=De(t),c={op:"keys"};if(o)c.scope=o;let a=await be(c);if(a.op!=="keys")throw new p("HOST_REJECTED","Expected storage keys.");return a.keys}},onReady:(t)=>{if(u.add(t),l)t(l);return()=>{u.delete(t)}},onDirectory:(t)=>{if(m.add(t),l)t(l.directory);return()=>{m.delete(t)}},onSession:(t)=>{if(S.add(t),l)t(l.session);return()=>{S.delete(t)}},onSessionLifecycle:(t)=>{if(d.add(t),W)t(W);return()=>{d.delete(t)}},onConnection:(t)=>{if(x.add(t),l)t(l.connection);return()=>{x.delete(t)}},onSettings:(t)=>{if(M.add(t),l)t(l.settings);return()=>{M.delete(t)}},onItem:(t)=>{if(V.add(t),l)t(l.item);return()=>{V.delete(t)}},onBlock:(t)=>{if(_e.add(t),l?.block)t(l.block);return()=>{_e.delete(t)}},onServiceEvent:(t)=>(Te.add(t),()=>{Te.delete(t)}),onStatusControl:(t)=>(me.add(t),()=>{me.delete(t)}),onPopoverClosed:(t)=>(Re.add(t),()=>{Re.delete(t)}),setStatusControls:(t)=>{if(l?.features?.statusControls!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support status controls."));if(!oo(t))return Promise.reject(new p("HOST_REJECTED","Status controls must have unique bounded ids and valid selected options."));return C({...O,type:"status-controls",id:g(E),payload:{controls:t}})},openPopover:(t)=>{if(l?.features?.popovers!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support popovers."));if(!at(t))return Promise.reject(new p("HOST_REJECTED","Popover requests need bounded geometry and JSON data."));return C({...O,type:"popover-open",id:g(E),payload:t})},closePopover:zt,setPopoverAnchorActive:Jt,onResolve:(t)=>(ae=t,()=>{if(ae===t)ae=null}),toast:(t)=>{let o=t.message.trim();if(!o||o.length>ke)return Promise.reject(new p("HOST_REJECTED",`Toast message must contain 1 to ${ke} characters.`));if(t.copy&&t.copy!==!0&&(!t.copy.text.length||t.copy.text.length>Ie))return Promise.reject(new p("HOST_REJECTED",`Toast copy text must contain 1 to ${Ie} characters.`));return C({channel:_,v:T,type:"toast",id:g(E),payload:{...t,message:o}})},openUrl:(t)=>C({channel:_,v:T,type:"open-url",id:g(E),payload:{url:t}}),...po(C,()=>g(E),(t)=>Promise.reject(new p("HOST_REJECTED",t))),answerBlock:(t)=>C({channel:_,v:T,type:"block-answer",id:g(E),payload:{text:t.trim().slice(0,lt)}}),writeClipboard:(t)=>C({channel:_,v:T,type:"clipboard-write",id:g(E),payload:{text:t}}),compose:(t)=>C({channel:_,v:T,type:"compose",id:g(E),payload:t}),attach:(t)=>C({channel:_,v:T,type:"attach",id:g(E),payload:j(t)}),startSession:async(t)=>{if(t.projectId!==void 0)B(t.projectId);let o=t.worktree;if(o&&o!==!0)if(o.kind==="existing")B(o.directory);else{if(o.name!==void 0)B(o.name,200);if(o.baseBranch!==void 0)B(o.baseBranch,200)}let c=await k({channel:_,v:T,type:"start-session",id:g(E),payload:_t(t)},e.requestTimeoutMs??180000);if(!pt(c))throw new p("HOST_REJECTED","Host did not return a session.");return c},prompt:(t)=>k({channel:_,v:T,type:"prompt",id:g(E),payload:Tt(t)}).then((o)=>{if(!dt(o))throw new p("HOST_REJECTED","Host did not return a prompt result.");return o}),...Io(C,()=>g(E),(t,o)=>Promise.reject(new p(t,o)),()=>l?.features?.sessionLinks===!0),close:()=>C({channel:_,v:T,type:"close",id:g(E)}),oauthStart:()=>C({channel:_,v:T,type:"oauth-start",id:g(E)}),oauthDisconnect:()=>C({channel:_,v:T,type:"oauth-disconnect",id:g(E)}),request:(t)=>(Ee(t.path)?k({channel:_,v:T,type:"request",id:g(E),payload:t}):Lo()).then((o)=>{if(!Ne(o))throw new p("HOST_REJECTED","Host request result was empty.");return o}),serviceRequest:Mo(k,()=>g(E),(t,o)=>Promise.reject(new p(t,o)),Lo,()=>l?.features?.serviceBytes===!0),serviceStatus:()=>k({channel:_,v:T,type:"service-status",id:g(E)}).then((t)=>{if(!yt(t))throw new p("HOST_REJECTED","Host did not return service status.");return t}),readFile:(t)=>(se(t)?k({channel:_,v:T,type:"file-read",id:g(E),payload:{path:t}}):Le()).then((o)=>{if(!ft(o))throw new p("HOST_REJECTED","Host did not return file content.");return o}),writeFile:(t,o)=>{if(!se(t))return Le();if(o.length>Me)return Promise.reject(new p("FILE_TOO_LARGE",`Content is over ${Me} characters.`));return k({channel:_,v:T,type:"file-write",id:g(E),payload:{path:t,content:o}}).then((c)=>{if(!ht(c))throw new p("HOST_REJECTED","Host did not confirm the write.");return c})},listDir:(t)=>(se(t)?k({channel:_,v:T,type:"file-list",id:g(E),payload:{path:t}}):Le()).then((o)=>{if(!vt(o))throw new p("HOST_REJECTED","Host did not return directory entries.");return o}),stat:(t)=>(se(t)?k({channel:_,v:T,type:"file-stat",id:g(E),payload:{path:t}}):Le()).then((o)=>{if(!bt(o))throw new p("HOST_REJECTED","Host did not return file status.");return o}),generate:(t)=>{let o=t.prompt.trim(),c=t.system?.trim();if(o.length===0||o.length>Ue)return Promise.reject(new p("HOST_REJECTED",`Prompt must be 1 to ${Ue} characters.`));if(c!==void 0&&(c.length===0||c.length>we))return Promise.reject(new p("HOST_REJECTED",`System prompt must be 1 to ${we} characters.`));let a=t.maxOutputTokens===void 0?void 0:Math.min(Et,Math.max(1,Math.floor(t.maxOutputTokens)));if(a!==void 0&&!Number.isFinite(a))return Promise.reject(new p("HOST_REJECTED","maxOutputTokens must be a number."));let R={prompt:o};if(c!==void 0)R.system=c;if(a!==void 0)R.maxOutputTokens=a;return k({channel:_,v:T,type:"generate",id:g(E),payload:R},e.requestTimeoutMs??gt).then((y)=>{if(!At(y))throw new p("HOST_REJECTED","Host did not return generated text.");return y})},onLateGenerateResult:(t)=>{Y.add(t);for(let o of $e.splice(0))f([t],o);return Ft(),()=>{Y.delete(t)}},openMicrophone:Ko,setBadge:(t)=>C({channel:_,v:T,type:"badge",id:g(E),payload:{count:mt(t)}}),setHeight:(t)=>C({channel:_,v:T,type:"resize",id:g(E),payload:{height:Rt(t)}}),onFileOpen:(t)=>{if(ye.add(t),!Ke)Ke=!0,r.addEventListener("keydown",Xt,!0);if(le)t(le);return()=>{ye.delete(t)}},onFileSnapshot:(t)=>(ce=t,()=>{if(ce===t)ce=null}),onFileSaved:(t)=>(fe.add(t),()=>{fe.delete(t)}),reportFileChange:(t)=>je({...O,type:"file-change",payload:{dirty:t.dirty,edited:t.edited}}),requestFileSave:Wt,reportFileUnsupported:()=>je({...O,type:"file-unsupported"}),dispose:()=>{for(let t of ee.keys())U({...O,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:t}});ee.clear();for(let t of te.keys())U({...O,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:t}});if(te.clear(),N)ze(),N.release(),N=null;if(H=!0,ae=null,ue=null,ce=null,ye.clear(),fe.clear(),Ke)r.removeEventListener("keydown",Xt,!0);r.removeEventListener("message",Vt),r.removeEventListener("keydown",qt,!0),r.removeEventListener("pointerover",ve),r.removeEventListener("pointermove",ve),r.removeEventListener("pointerout",$t),r.removeEventListener("focus",Kt),r.removeEventListener("blur",jt);for(let t of Z.values())clearTimeout(t.timer),t.reject(new p("HOST_UNAVAILABLE","Host client was disposed."));Z.clear(),u.clear(),m.clear(),S.clear(),d.clear(),x.clear(),M.clear(),V.clear(),_e.clear(),Te.clear(),me.clear(),Re.clear(),Y.clear(),$e.length=0}}};var Do=["browser.open","browser.snapshot","browser.click","browser.type","browser.select","browser.scroll","browser.back","browser.forward","browser.inspect","browser.capture","browser.resize","browser.close"];var Rs=new Set(Do);var Ho=["none","agent","user"];var fs=new Set(Ho);var dr=[["--oc-bg","background"],["--oc-elevated","elevated"],["--oc-fg","foreground"],["--oc-muted","muted"],["--oc-subtle","subtle"],["--oc-border","border"],["--oc-hover","hover"],["--oc-selection","selection"],["--oc-focus","focus"],["--oc-primary","primary"],["--oc-muted-surface","mutedSurface"],["--oc-elevated-fg","elevatedForeground"],["--oc-active","active"],["--oc-selection-fg","selectionForeground"],["--oc-primary-fg","primaryForeground"],["--oc-primary-text","primaryText"],["--oc-success-text","successText"],["--oc-warning-text","warningText"],["--oc-error-text","errorText"],["--oc-info-text","infoText"],["--oc-success","success"],["--oc-warning","warning"],["--oc-error","error"],["--oc-info","info"],["--oc-font","font"],["--oc-mono","mono"],["--oc-radius","radius"],["--surface-background","background"],["--surface-elevated","elevated"],["--surface-foreground","foreground"],["--surface-muted-foreground","muted"],["--surface-subtle","subtle"],["--interactive-border","border"],["--interactive-hover","hover"],["--interactive-selection","selection"],["--interactive-focus-ring","focus"],["--primary","primary"],["--surface-muted","mutedSurface"],["--surface-elevated-foreground","elevatedForeground"],["--interactive-active","active"],["--interactive-selection-foreground","selectionForeground"],["--primary-foreground","primaryForeground"],["--primary-text","primaryText"],["--success-text","successText"],["--warning-text","warningText"],["--error-text","errorText"],["--info-text","infoText"],["--status-success","success"],["--status-warning","warning"],["--status-error","error"],["--status-info","info"],["--font-sans","font"],["--font-mono","mono"],["--radius","radius"]],Sr=[["--oc-syntax-keyword","--syntax-keyword","syntaxKeyword"],["--oc-syntax-string","--syntax-string","syntaxString"],["--oc-syntax-number","--syntax-number","syntaxNumber"],["--oc-syntax-function","--syntax-function","syntaxFunction"],["--oc-syntax-type","--syntax-type","syntaxType"],["--oc-syntax-comment","--syntax-comment","syntaxComment"],["--oc-syntax-variable","--syntax-variable","syntaxVariable"],["--oc-syntax-operator","--syntax-operator","syntaxOperator"]],Bo=(e,r)=>{r.style.colorScheme=e.mode;for(let[s,i]of dr)r.style.setProperty(s,e.tokens[i]);for(let[s,i,u]of Sr){let m=e.tokens[u]??"";r.style.setProperty(s,m),r.style.setProperty(i,m)}r.style.setProperty("font-family",e.tokens.font),r.style.setProperty("font-size",e.tokens.fontSize??"0.875rem"),r.style.setProperty("line-height","1.45"),r.style.setProperty("color",e.tokens.foreground)},kt=(e,r)=>{if(Bo(e.theme,r),r.dataset)r.dataset.ocSurface=e.surface,r.dataset.ocTheme=e.theme.mode};var Er={"surface-background":"bg","surface-elevated":"elevated","surface-elevated-foreground":"elevated-fg","surface-foreground":"fg","surface-muted-foreground":"muted","surface-muted":"muted-surface","surface-subtle":"subtle","interactive-border":"border","interactive-hover":"hover","interactive-active":"active","interactive-selection":"selection","interactive-selection-foreground":"selection-fg","interactive-focus-ring":"focus",primary:"primary","primary-foreground":"primary-fg","primary-text":"primary-text","success-text":"success-text","warning-text":"warning-text","error-text":"error-text","info-text":"info-text","status-success":"success","status-warning":"warning","status-error":"error","status-info":"info","font-sans":"font","font-mono":"mono",radius:"radius"},v=(e,r)=>`var(--${e}, var(--oc-${Er[e]}, ${r}))`,q=v("surface-background","transparent"),Be=v("surface-elevated","transparent"),ne=v("surface-elevated-foreground","inherit"),L=v("surface-foreground","inherit"),b=v("surface-muted-foreground","gray"),gr=v("surface-muted","transparent"),z=v("interactive-border","currentColor"),w=v("interactive-hover","transparent"),J=v("interactive-active","transparent"),It=v("interactive-selection","transparent"),Pt=v("interactive-selection-foreground","inherit"),X=v("primary","currentColor"),Gt=v("primary-text","inherit"),Mt=v("error-text","inherit"),_r=v("font-sans","inherit"),Ut=v("font-mono","monospace"),Xo=v("radius","9px"),wt=`calc(${Xo} - 2px)`,Fo=`calc(${Xo} - 4px)`,A=(e,r,s="transparent")=>`color-mix(in srgb, ${e} ${r}%, ${s})`,Vo=`background-image: linear-gradient(${w}, ${w});`,Nt=(e,r="0.5px")=>`box-shadow: inset 0 0 0 ${r} ${e}, var(--oc-sdk-field-lift);`,Lt="border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);",Wo="box-shadow: var(--oc-sdk-lit);",Dt=`inset 0 0.5px 0 0 ${A(L,8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`,Tr=`
:root {
  --oc-sdk-edge: ${A(L,16)};
  --oc-sdk-field-bg: ${Be};
  --oc-sdk-raised-bg: ${q};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${A(L,14)};
  --oc-sdk-field-bg: ${A(q,50,Be)};
  --oc-sdk-raised-bg: ${Be};
  --oc-sdk-field-lift: ${Dt};
  --oc-sdk-raised-lift: ${Dt};
  --oc-sdk-lit: ${Dt};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`,He=(e)=>{let r=v(`status-${e}`,"currentColor");return`
.oc-sdk[data-tone="${e}"], .oc-sdk [data-tone="${e}"] { --oc-sdk-tone: ${r}; --oc-sdk-tone-text: ${v(`${e}-text`,"inherit")}; }`},n=(e)=>`calc(${e}rem / 14)`,mr=`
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
`,qo=`${Tr}
.oc-sdk { color: ${L}; font-family: ${_r}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${Vo} }
.oc-sdk-mono { font-family: ${Ut}; }
.oc-sdk-muted { color: ${b}; }
${He("success")}${He("warning")}${He("error")}${He("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${X}; --oc-sdk-tone-text: ${Gt}; }

.oc-sdk-btn { border-radius: ${wt}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${Fo}; }
.oc-sdk-btn[data-variant="default"] { color: ${Gt}; background: ${A(X,10,q)}; border-color: ${A(X,12)}; ${Wo} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${A(X,16,q)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${A(X,22,q)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${gr}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${J}, ${J}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${ne}; ${Lt} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${J}, ${J}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${w}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${J}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error","red")}; color: ${Mt}; background: ${A("var(--oc-sdk-tone)",7,q)}; border-color: ${A("var(--oc-sdk-tone)",12)}; ${Wo} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${A("var(--oc-sdk-tone)",9,q)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${A("var(--oc-sdk-tone)",11,q)}; box-shadow: none; }

.oc-sdk-field-note { color: ${b}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${Mt}; }
.oc-sdk-input { border-radius: ${wt}; background: var(--oc-sdk-field-bg); color: ${ne}; ${Nt("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${b}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${Nt(A(L,26),"1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${Nt(v("status-error","red"),"1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${Ut}; }

.oc-sdk-search-icon { color: ${b}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${X}; }
.oc-sdk-search-clear { border-radius: ${Fo}; color: ${b}; }
.oc-sdk-search-clear:hover { background: ${w}; color: ${L}; }

.oc-sdk-trigger { border-radius: ${wt}; background: var(--oc-sdk-raised-bg); color: ${ne}; ${Lt} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${J}, ${J}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${b}; }
.oc-sdk-trigger-chevron { color: ${b}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${ne}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${Be}; background-clip: padding-box; color: ${ne}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${w}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${It}; color: ${Pt}; }
.oc-sdk-option-check { color: ${L}; }
.oc-sdk-option[data-destructive="true"] { color: ${Mt}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${A(v("status-error","red"),10)}; }
.oc-sdk-option-hint { color: ${b}; }
.oc-sdk-popup-empty { color: ${b}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${z}; border-radius: 4px; color: ${L}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${A(L,60,z)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${z}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${q}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${X}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${Vo} }
.oc-sdk-check-desc { color: ${b}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${A(L,4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${b}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${L}; }
.oc-sdk-tab[aria-selected="true"] { color: ${Pt}; background: ${It}; border-color: ${z}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${ne}; background: var(--oc-sdk-raised-bg); ${Lt} }
.oc-sdk-tab-count { color: ${b}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${A(L,6)}; color: ${b}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${A("var(--oc-sdk-tone)",15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${w}; }
.oc-sdk-row[aria-selected="true"] { background: ${It}; color: ${Pt}; }
.oc-sdk-row-lead { font-family: ${Ut}; color: ${b}; }
.oc-sdk-row-sub { color: ${b}; }
.oc-sdk-row-meta { color: ${b}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${b}; }

.oc-sdk-empty-body { color: ${b}; }

.oc-sdk-spinner { color: ${b}; }
.oc-sdk-spinner-ring { border-color: ${z}; border-top-color: ${X}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${A("var(--oc-sdk-tone)",10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${b}; }

.oc-sdk-separator { color: ${b}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${A(z,40)}; }

.oc-sdk-progress-label { color: ${b}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${A(L,6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${X}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success","currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text","inherit")}; }

.oc-sdk-text a { color: ${Gt}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${A(z,60)}; }
`,I=`
${Qe}
${mr}
${qo}`;var $o="oc-sdk-ui-style";var P=(e)=>{let r=document.getElementById($o);if(r instanceof HTMLStyleElement){if(r.textContent!==e)r.textContent=e;return}Ye(document);let s=document.createElement("style");s.id=$o,s.textContent=e,document.head.appendChild(s)},G=(e,r)=>{let s=document.createElement(e);if(r)s.className=r;return s},K=(e)=>{let r=G("button",e);return r.type="button",r},F=(e,r)=>{let s=r??"";if(e.textContent!==s)e.textContent=s};var Rr=()=>{let e=document.createElement("span");return e.className="oc-sdk-spinner-ring",e.setAttribute("aria-hidden","true"),e},ie=(e,r)=>{P(I);let s=r,i=K("oc-sdk oc-sdk-btn"),u=Rr(),m=document.createElement("span");i.append(m),e.append(i);let S=()=>{if(i.dataset.variant=s.variant??"default",i.dataset.size=s.size??"default",i.disabled=Boolean(s.disabled)||Boolean(s.loading),i.dataset.loading=s.loading?"true":"false",i.setAttribute("aria-busy",s.loading?"true":"false"),s.loading&&u.parentNode!==i)i.prepend(u);else if(!s.loading&&u.parentNode===i)u.remove();F(m,s.label)},d=()=>{if(s.disabled||s.loading)return;s.onClick()};return i.addEventListener("click",d),S(),{update:(x)=>{s={...s,...x},S()},dispose:()=>{i.removeEventListener("click",d),i.remove()}}};var qe=Ct(),Q=document.querySelector("#root");if(!Q)throw Error("DeskChart: missing root");Q.style.padding="12px";qe.onReady((e)=>kt(e,document.documentElement));qe.onBlock(({args:e,answered:r})=>{let s=(e.values??"").split(",").map(Number).filter(Number.isFinite),i=Math.max(1,...s);Q.replaceChildren();let u=document.createElement("div");u.textContent=e.title??"",u.style.font="600 13px var(--oc-font, system-ui)";let m=document.createElement("div");m.style.cssText="display:flex;align-items:flex-end;gap:6px;height:96px;margin-top:8px";for(let d of s){let x=document.createElement("div");x.style.cssText=`flex:1;height:${d/i*100}%;background:currentColor;opacity:.6;border-radius:3px 3px 0 0`,x.title=String(d),m.append(x)}Q.append(u,m);let S=document.createElement("div");S.style.marginTop="10px",Q.append(S),ie(S,{label:r??"Explain this",variant:"outline",size:"sm",disabled:r!==null,onClick:()=>{qe.answerBlock("Explain this chart")}})});new ResizeObserver(()=>{qe.setHeight(Math.ceil(Q.getBoundingClientRect().height))}).observe(Q);})();
