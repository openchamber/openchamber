(()=>{var T="openchamber.sdk",m=1;var ot=`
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
`;function rt(e){let o=e.documentElement;if(o.hasAttribute("data-oc-scrollbar-activity"))return;o.setAttribute("data-oc-scrollbar-activity","");let s=new WeakMap;e.addEventListener("scroll",(i)=>{let a=i.target===e?o:i.target;if(!(a instanceof Element))return;if(!a.hasAttribute("data-oc-scrolling"))a.setAttribute("data-oc-scrolling","");let E=s.get(a);if(E!==void 0)clearTimeout(E);s.set(a,setTimeout(()=>{s.delete(a),a.removeAttribute("data-oc-scrolling")},1000))},{capture:!0,passive:!0})}var ur=`(${rt.toString()})(document);`;var st=128,nt=65536;var Ce=128;var ke=65536;var it=8000,at=192000,ut=120000;var io=(e)=>{let o=[],s=0,i=0;return{push:(a)=>{o.push(a),i+=a.length;while(i-s>e&&o.length>1){let E=o.shift();i-=E?.length??0,s=0}},pull:(a)=>{let E=0;while(E<a.length&&o.length>0){let p=o[0],c=Math.min(a.length-E,p.length-s);if(a.set(p.subarray(s,s+c),E),E+=c,s+=c,s>=p.length)o.shift(),i-=p.length,s=0}a.fill(0,E)},clear:()=>{o.length=0,s=0,i=0},get size(){return i-s}}};var lo=/^[a-z][a-z0-9-]{0,39}$/;var ao=(e)=>Object(e)===e&&!Array.isArray(e),ct=(e,o)=>Object.keys(e).every((s)=>o.includes(s)),uo=(e)=>String(e)===e&&e.length>=1&&e.length<=60,co=(e)=>String(e)===e&&e.length>=1&&e.length<=80,po=(e)=>{if(!Array.isArray(e)||e.length>4)return!1;let o=new Set;for(let s of e){if(!ao(s)||!lo.test(s.id)||!uo(s.label))return!1;if(s.disabled!==void 0&&s.disabled!==!0&&s.disabled!==!1)return!1;if(o.has(s.id))return!1;if(o.add(s.id),s.kind==="button"){if(!ct(s,["kind","id","label","disabled"]))return!1;continue}if(s.kind!=="select"||!ct(s,["kind","id","label","value","options","disabled"]))return!1;if(!co(s.value)||!Array.isArray(s.options)||s.options.length<1||s.options.length>16)return!1;let i=new Set;for(let a of s.options){if(!ao(a)||!ct(a,["value","label"])||!co(a.value)||!uo(a.label)||i.has(a.value))return!1;i.add(a.value)}if(!i.has(s.value))return!1}return!0};var So=["{id}","{segment}","{segments+}"];var zr=new Set(So);var Eo=["turn-finished","turn-failed","permission-asked","question-asked","turn-started","session-created","session-archived","session-deleted"];var es=new Set(Eo);var Ie=20000000,Pe=256;var lt=(e)=>("bytes"in e)?e.bytes.byteLength:e.content.length,go=(e,o)=>{if(e.path!==o.path||e.readOnly!==o.readOnly)return!1;if(e.encoding==="text"||o.encoding==="text")return e.encoding==="text"&&o.encoding==="text"&&e.content===o.content;if(e.bytes.byteLength!==o.bytes.byteLength)return!1;for(let s=0;s<e.bytes.byteLength;s+=1)if(e.bytes[s]!==o.bytes[s])return!1;return!0},Ge=(e)=>{let o=e,s=e;return{observe:(i)=>{let a=i!==s;return s=i,{edited:a,dirty:i!==o}},markSaved:(i)=>(o=i,s!==i)}};var _o=/^[A-Za-z0-9_-]{1,80}$/;var To=["left","right","top","bottom"];var mo=(e,o=0,s={remaining:16000})=>{if(--s.remaining<0||o>=32)return!1;if(e===null)return!0;let i=Array.isArray(e)?e:Object(e)===e?Object.values(e):[];for(let a of i)if(!mo(a,o+1,s))return!1;return!0},pt=(e)=>{if(e===null||e===!0||e===!1)return!0;if(Array.isArray(e))return Object.keys(e).every((o)=>/^(0|[1-9]\d*)$/.test(o)&&Number(o)<e.length)&&e.every(pt);if(Object(e)===e){let o=Object.getPrototypeOf(e);return(o===null||o===Object.prototype)&&Object.values(e).every(pt)}return String(e)===e||Number.isFinite(e)},dt=(e)=>{try{if(String(e.id)!==e.id||!_o.test(e.id)||!Number.isFinite(e.anchor.x)||Math.abs(e.anchor.x)>1e5||!Number.isFinite(e.anchor.y)||Math.abs(e.anchor.y)>1e5||!Number.isFinite(e.anchor.width)||!Number.isFinite(e.anchor.height)||e.anchor.width<=0||e.anchor.height<=0||e.anchor.width>1e5||e.anchor.height>1e5||!Number.isInteger(e.width)||e.width<160||e.width>640||!Number.isInteger(e.height)||e.height<48||e.height>480||e.side!==void 0&&!To.includes(e.side)||e.focus!==void 0&&e.focus!==!0&&e.focus!==!1||!mo(e.data)||!pt(e.data))return!1;return JSON.stringify(e.data).length<=16000}catch{return!1}};var Ro=/^[0-9a-f]{7,64}$/i,yo=(e)=>Ro.test(e),St=255,fo=(e,o,s)=>({openSurface:(i,a)=>e({channel:T,v:m,type:"open-surface",id:o(),payload:a===void 0?{surfaceId:i}:{surfaceId:i,options:a}}),openCommit:(i)=>yo(i)?e({channel:T,v:m,type:"open-commit",id:o(),payload:{sha:i}}):s("Commit id must be 7 to 64 hex characters."),openWalkthrough:({base:i})=>{let a=i.trim();if(!a||a.length>St)return s(`Base must contain 1 to ${St} characters.`);return e({channel:T,v:m,type:"open-walkthrough",id:o(),payload:{base:a}})}});var gt=2000;var vo=["file","directory","other","missing"],_t=(e)=>Boolean(e&&"sessionId"in e),Tt=(e)=>Boolean(e&&"sent"in e&&!("sessionId"in e));var Me=500,Ue=32000,bo=16000,Ao=128,Oo=200,we=2000,xo=16000,Co=80,ko=200,Io=16000;var Po=2000;var mt=20000,Ne=1024,Le=2000000;var De=64000,He=8000,Rt=4000;var yt=960000;var Go=999,Mo=1e4,_e=500,Uo=["HOST_UNAVAILABLE","HOST_TIMEOUT","HOST_REJECTED","DISCONNECTED","DISABLED","BAD_PATH","NO_INTEGRATION","NO_SERVICE","SERVICE_FAILED","REQUEST_FAILED","RESPONSE_TOO_LARGE","NO_SESSION","SESSION_BUSY","NOT_GRANTED","NO_DIRECTORY","NOT_FOUND","FILE_TOO_LARGE","DENIED","NO_MODEL","MODEL_FAILED","UNSUPPORTED"],wo=["stopped","starting","ready","failed"],mr=new Set(Uo),No=(e)=>mr.has(e),Lo=(e)=>e&&No(e)?e:"HOST_REJECTED",ie=(e)=>{if(e===void 0)return!1;if(e===null||e===!0||e===!1)return!0;if(String(e)===e)return!0;if(Number(e)===e)return Number.isFinite(e);if(Array.isArray(e))return e.every(ie);if(Object(e)===e)return Object.values(e).every(ie);return!1},Do=(e)=>ie(e)&&JSON.stringify(e).length<=Io,ho=(e)=>e?.trim().slice(0,ko)??"",J=(e)=>{let o=e.id.trim().slice(0,Ao),s=e.title.trim().slice(0,Oo),i=e.url.trim().slice(0,we),a=e.text?.trim().slice(0,xo),E=e.author?.trim().slice(0,Co),p=e.kind==="pull"?"pull":"issue",c={providerId:e.providerId.trim(),id:o,title:s||o,url:i,kind:p};if(a)c.text=a;if(E)c.author=E;if(p==="pull"){let b=ho(e.branches?.head),I=ho(e.branches?.base);if(b&&I)c.branches={head:b,base:I}}if(Do(e.data))c.data=e.data;return c},ft=(e)=>{let o=J(e);if(e.projectId)o.projectId=e.projectId;if(e.navigation)o.navigation=e.navigation;if(e.worktree)o.worktree=e.worktree;return o},ht=(e)=>{let o={text:e.text.trim().slice(0,bo)};if(e.send)o.send=!0;return o},vt=(e)=>{if(e===null||!Number.isFinite(e))return null;return Math.min(Go,Math.max(0,Math.round(e)))},bt=(e)=>{if(!Number.isFinite(e))return 0;return Math.min(Mo,Math.max(0,Math.ceil(e)))};var ae=(e)=>e.length>0&&e.length<=Ne&&!e.includes("\x00")&&!e.includes("\\");var Te=(e)=>{if(!e.startsWith("/")||e.includes("\x00")||e.includes("\\")||e.includes("://"))return!1;if(e.length>Po)return!1;return!e.split("/").some((s)=>s==="."||s==="..")},Rr=new Set(wo),At=(e)=>Boolean(e&&"status"in e&&Rr.has(String(e.status))&&!("body"in e)),Ot=(e)=>Boolean(e&&"content"in e&&String(e.content)===e.content),xt=(e)=>Boolean(e&&"written"in e&&e.written===!0),Ct=(e)=>Boolean(e&&"entries"in e&&Array.isArray(e.entries)),yr=new Set(vo),kt=(e)=>Boolean(e&&"kind"in e&&"size"in e&&yr.has(String(e.kind))&&Number.isFinite(e.size)),It=(e)=>Boolean(e&&"text"in e&&String(e.text)===e.text&&!("status"in e)),fr=new Set(["workspace","shells","ready","directory","session","connection","settings","session-lifecycle","item","resolve","action","service-event","status-control-event","popover-closed","file-open","file-snapshot","file-saved","generate-late","microphone-audio","microphone-ended"]),hr=(e)=>Object(e)===e?e:null,Et=(e)=>String(e)===e&&e.length>0,vr=(e)=>{if(!Et(e.id))return null;if(e.ok===!0){let o={channel:T,v:m,type:"result",id:e.id,ok:!0};if(Object(e.payload)===e.payload)o.payload=e.payload;return o}if(e.ok===!1&&Et(e.error))return{channel:T,v:m,type:"result",id:e.id,ok:!1,error:e.error,code:Lo(Et(e.code)?e.code:void 0)};return null},Pt=(e)=>{let o=hr(e);if(!o||o.channel!==T||o.v!==m)return null;if(o.type==="result")return vr(o);if(!fr.has(String(o.type))||Object(o.payload)!==o.payload)return null;return o};var Ho=(e,o,s,i)=>{let a={channel:T,v:m},E=(c)=>c!==void 0&&(!c.trim()||c.length>1024),p=()=>s("UNSUPPORTED","This OpenChamber cannot target a session or remove a link.");return{sessionLink:(c)=>{if(E(c.sessionId))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(c.sessionId!==void 0&&!i())return p();return e({...a,type:"session-link",id:o(),payload:{...J(c),sessionId:c.sessionId}})},sessionUnlink:({url:c,sessionId:b})=>{if(E(b))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(!i())return p();let I=c.trim().slice(0,we);if(!I)return s("BAD_PATH","A link URL is required.");return e({...a,type:"session-unlink",id:o(),payload:{url:I,sessionId:b}})}}};var Gt=67108864,Bo=300000,Be=(e)=>Boolean(e&&"status"in e&&"body"in e&&Number.isInteger(e.status)),Fo=(e)=>Boolean(e&&"status"in e&&"bytes"in e&&Number.isInteger(e.status)&&e.bytes instanceof Uint8Array),Vo=(e,o,s,i,a)=>{async function E(p){if(!Te(p.path))return i();let c=p.responseType==="bytes",b=p.bytes!==void 0||c;if(b&&!a())return s("UNSUPPORTED","This OpenChamber cannot move bytes between a panel and its service.");if(p.bytes!==void 0){if(!(p.bytes instanceof Uint8Array)||p.body!==void 0||p.method==="GET")return s("HOST_REJECTED","Send bytes as a Uint8Array, without a body, on a method other than GET.");if(p.bytes.byteLength>Gt)return s("FILE_TOO_LARGE",`Bytes are over ${Gt}.`)}let I={channel:T,v:m,type:"service-request",id:o(),payload:p},V=await(b?e(I,Bo):e(I));if(c){if(Fo(V))return V}else if(Be(V))return V;return s("HOST_REJECTED","Host service request result was empty.")}return E};var Wo=(e)=>{if(!e||Object(e)!==e)return!1;let o=e;if(o.kind==="image"){let s=String(o.mime),i=String(o.dataUrl),a=o.background===null?null:String(o.background);return s===o.mime&&s.length>0&&i===o.dataUrl&&i.startsWith("data:")&&(a===null||a===o.background)}if(o.kind==="symbol"){let s=String(o.symbol),i=o.color===null?null:String(o.color);return s===o.symbol&&s.length>0&&(i===null||i===o.color)}return!1};var Xo=(e,o,s,i)=>{let a={channel:T,v:m},E=async(p)=>{if(p.kind!=="projects")s(p.projectId);let c=await e({...a,type:"workspace-read",id:o(),payload:p});if(!c||!("kind"in c)||!("state"in c)||c.kind!==p.kind)return i("Host did not return workspace data.");return c};return{listProjects:async()=>{let p=await E({kind:"projects"});if(p.kind!=="projects")return i("Expected projects.");return p},getProjectIcon:async(p)=>{s(p);let c=await e({...a,type:"project-icon",id:o(),payload:{projectId:p}});if(!Wo(c))return i("Host did not return a project icon.");return c},listWorktrees:async(p)=>{let c=await E({kind:"worktrees",projectId:p});if(c.kind!=="worktrees")return i("Expected worktrees.");return c},listSessions:async(p)=>{let c=await E({kind:"sessions",projectId:p});if(c.kind!=="sessions")return i("Expected sessions.");return c}}};var qo=(e)=>("key"in e)&&("metaKey"in e)&&("ctrlKey"in e),br=(e)=>(e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s";class S extends Error{code;constructor(e,o){super(o);this.name="HostRequestError",this.code=e}}var $o=()=>Promise.reject(new S("BAD_PATH",'Request path must start with "/" and stay on the declared origin.')),Fe=()=>Promise.reject(new S("BAD_PATH",`File path must be 1 to ${Ne} characters without NUL or backslash.`)),Ve=(e)=>{if(e===void 0)return;if(Object(e)!==e||Array.isArray(e)||e.scope!==void 0&&e.scope!=="instance"&&e.scope!=="device")throw new S("HOST_REJECTED",'Storage scope must be "instance" or "device".');return e.scope==="device"?"device":void 0},_=(e)=>(e.value+=1,`oc-${e.value}`),Mt=(e={})=>{let o=e.target??("window"in globalThis?window:null);if(!o)throw new S("HOST_UNAVAILABLE","No window. connectHost runs in a browser frame.");let s=e.acceptSource??((t)=>t===o.parent),i=e.requestTimeoutMs??mt,a=new Set,E=new Set,p=new Set,c=new Set,b=new Set,I=new Set,V=new Set,Re=new Set,ye=new Set,fe=new Set,he=new Set,te=new Set,Qe=[],le=null,pe=null,ve=new Set,be=new Set,de=null,Se=null,Ye=!1,oe=new Map,re=new Map,se=new Map,B=!1,g={value:0},d=null,W=null,Ee=!1,ge=!1,jt=null,N=null,zt=(t)=>{if(!t)return null;return{sessionId:t.id,phase:t.busy?"started":"completed"}},U=(t)=>{o.parent.postMessage(t,"*")},Jt=()=>{if(B||o.parent===o||te.size===0||d?.features?.lateGenerateResults!==!0)return;U({channel:T,v:m,type:"generate-late-listen"})},f=(t,r)=>{for(let l of t)try{l(r)}catch(u){console.error(u)}},Qt=(t)=>{if(!(t instanceof MessageEvent))return;if(!s(t.source))return;let r=Pt(t.data);if(!r)return;if(r.type==="workspace"){let u=re.get(r.payload.subscriptionId);if(u)f([u],r.payload.snapshot);return}if(r.type==="shells"){let u=se.get(r.payload.subscriptionId);if(u)f([u],r.payload.snapshot);return}if(r.type==="microphone-audio"){N?.queue.push(r.payload.samples);return}if(r.type==="microphone-ended"){let u=N;if(!u)return;N=null,u.release(),f(u.endedListeners,r.payload.reason);return}if(r.type==="ready"){if(d=r.payload,W=zt(r.payload.session),f(a,r.payload),f(E,r.payload.directory),f(p,r.payload.session),W)f(c,W);if(f(b,r.payload.connection),f(I,r.payload.settings),f(V,r.payload.item),r.payload.block)f(Re,r.payload.block);Jt();return}if(r.type==="service-event"){f(ye,r.payload);return}if(r.type==="generate-late"){if(te.size===0)Qe.push(r.payload);else f(te,r.payload);return}if(r.type==="directory"){if(d)d={...d,directory:r.payload.directory};f(E,r.payload.directory);return}if(r.type==="session"){if(d)d={...d,session:r.payload.session};if(!r.payload.session)W=null;else if(W?.sessionId!==r.payload.session.id)W=zt(r.payload.session);f(p,r.payload.session);return}if(r.type==="session-lifecycle"){W=r.payload,f(c,r.payload);return}if(r.type==="connection"){if(d)d={...d,connection:r.payload.connection};f(b,r.payload.connection);return}if(r.type==="settings"){if(d)d={...d,settings:r.payload.settings};f(I,r.payload.settings);return}if(r.type==="item"){if(d)d={...d,item:r.payload.item};f(V,r.payload.item);let u=t.ports[0];u?.postMessage(null),u?.close();return}if(r.type==="status-control-event"){f(fe,r.payload);return}if(r.type==="popover-closed"){f(he,r.payload);return}if(r.type==="action"){let u=(y)=>{if(!B)U({channel:T,v:m,type:"action-result",id:r.id,payload:y})},R=pe;if(!R){u({ok:!1,error:"This extension does not handle background actions."});return}Promise.resolve().then(()=>R(r.payload)).then(()=>u({ok:!0}),(y)=>{let h=(y instanceof Error?y.message:String(y)).trim();u({ok:!1,error:(h||"Action failed.").slice(0,_e)})});return}if(r.type==="file-open"){let u=r.payload;if(Se&&go(Se,u))return;Se=u,f(ve,r.payload);return}if(r.type==="file-saved"){f(be,r.payload.version);return}if(r.type==="file-snapshot"){let u=(h)=>{if(!B)U({channel:T,v:m,type:"file-snapshot-result",id:r.id,payload:h})},R=(h)=>u({error:(h.trim()||"Could not read the edited file.").slice(0,_e)}),y=de;if(!y){R("This extension does not edit files.");return}Promise.resolve().then(()=>y(r.payload.purpose)).then((h)=>{if(lt(h)>Ie){R(`The file is over ${Ie} ${"bytes"in h?"bytes":"characters"}.`);return}if(h.version.length>Pe){R(`The snapshot version is over ${Pe} characters.`);return}u({snapshot:"bytes"in h?{bytes:h.bytes,version:h.version}:{content:h.content,version:h.version}})},(h)=>R(h instanceof Error?h.message:String(h)));return}if(r.type==="resolve"){let u=(y)=>{U({channel:T,v:m,type:"resolve-result",id:r.id,payload:y})},R=le;if(!R){u({error:"This extension does not resolve commands."});return}Promise.resolve().then(()=>R(r.payload)).then((y)=>u({item:y?J(y):null}),(y)=>{let h=(y instanceof Error?y.message:String(y)).trim();u({error:(h||"Command failed.").slice(0,_e)})});return}let l=oe.get(r.id);if(!l)return;if(clearTimeout(l.timer),oe.delete(r.id),r.ok){l.resolve(r.payload);return}l.reject(new S(r.code,r.error))};o.addEventListener("message",Qt),U({channel:T,v:m,type:"hello"});let M=(t,r=i)=>{if(B||o.parent===o)return Promise.reject(new S("HOST_UNAVAILABLE","No host frame. This page is not in an iframe."));return new Promise((l,u)=>{let R=setTimeout(()=>{oe.delete(t.id),u(new S("HOST_TIMEOUT","Host did not answer in time."))},r);oe.set(t.id,{resolve:l,reject:u,timer:R}),U(t)})},C=(t)=>M(t).then(()=>{return}),x={channel:T,v:m},Ze=(t)=>{if(!B&&o.parent!==o)U(t)},Yt=()=>Ze({...x,type:"file-save"}),et=()=>{if(!B&&o.parent!==o)U({...x,type:"microphone-close",id:_(g)})},ir=async()=>{if(N)throw new S("HOST_REJECTED","The microphone is already open in this frame.");if(d?.features?.microphone!==!0)throw new S("UNSUPPORTED","This OpenChamber cannot share the microphone with extensions.");let t=globalThis.AudioContext;if(typeof t!=="function")throw new S("UNSUPPORTED","This frame has no Web Audio.");let r=new t;if(r.sampleRate<it||r.sampleRate>at)throw r.close().catch(()=>{return}),new S("UNSUPPORTED",`Audio at ${r.sampleRate} Hz is not supported.`);let l=r.state==="suspended"?r.resume().catch(()=>{return}):void 0,u=io(Math.round(r.sampleRate/4)),R=r.createScriptProcessor(1024,1,1);R.onaudioprocess=(H)=>u.pull(H.outputBuffer.getChannelData(0));let y=r.createMediaStreamDestination();R.connect(y);let h=new Set,ne={queue:u,endedListeners:h,release:()=>{R.onaudioprocess=null,R.disconnect(),u.clear();for(let H of y.stream.getTracks())H.stop();r.close().catch(()=>{return})}};N=ne;try{let H=await M({...x,type:"microphone-open",id:_(g),payload:{sampleRate:r.sampleRate}},ut);if(!H||!("opened"in H)||H.opened!==!0)throw new S("HOST_REJECTED","Host did not open the microphone.");if(await l,N!==ne)throw new S("DISCONNECTED","The microphone closed while it was opening.")}catch(H){if(N===ne)N=null;throw ne.release(),et(),H}return{stream:y.stream,close:()=>{if(N!==ne)return;N=null,ne.release(),et()},onEnded:(H)=>(h.add(H),()=>{h.delete(H)})}},Zt=(t)=>{if(!qo(t)||!br(t))return;t.preventDefault(),Yt()},eo=(t)=>{if(!qo(t)||t.key!=="Escape"||d?.surface!=="popover"||!d.popover)return;t.preventDefault(),so(d.popover.id,"escape").catch(()=>{return})},Ae=()=>{let t=d?.surface==="popover"?d.popover:void 0;if(!t)return;let r=Ee||ge;if(jt===r)return;jt=r,no(t.id,r).catch(()=>{return})},Oe=()=>{if(d?.surface!=="popover"||Ee)return;Ee=!0,Ae()},to=(t)=>{if(d?.surface!=="popover"||t.relatedTarget!==null||!Ee)return;Ee=!1,Ae()},oo=()=>{if(d?.surface!=="popover"||ge)return;ge=!0,Ae()},ro=()=>{if(d?.surface!=="popover"||!ge)return;ge=!1,Ae()},F=(t,r=1024)=>{if(!t.trim()||t.length>r)throw new S("HOST_REJECTED",`Identity must contain 1 to ${r} characters.`)},tt=async(t,r)=>{if(t.kind!=="projects")F(t.projectId);let l=_(g);re.set(l,r);try{await C({...x,type:"workspace-subscribe",id:_(g),payload:{subscriptionId:l,query:t}})}catch(u){if(re.delete(l),!B)U({...x,type:"workspace-unsubscribe",id:_(g),payload:{subscriptionId:l}});throw u}return()=>{if(!re.delete(l)||B)return;U({...x,type:"workspace-unsubscribe",id:_(g),payload:{subscriptionId:l}})}},ar=async(t,r)=>{if(t.kind==="session")F(t.sessionId);if(t.kind==="project")F(t.projectId);let l=_(g);se.set(l,r);try{await C({...x,type:"shells-subscribe",id:_(g),payload:{subscriptionId:l,scope:t}})}catch(u){if(se.delete(l),!B)U({...x,type:"shells-unsubscribe",id:_(g),payload:{subscriptionId:l}});throw u}return()=>{if(!se.delete(l)||B)return;U({...x,type:"shells-unsubscribe",id:_(g),payload:{subscriptionId:l}})}},xe=async(t)=>{if("key"in t&&(t.key.length===0||t.key.length>st))throw new S("HOST_REJECTED","Storage key must contain 1 to 128 characters.");if(t.op==="set"&&!ie(t.value))throw new S("HOST_REJECTED","Storage values must be JSON.");if(t.op==="set"&&new TextEncoder().encode(JSON.stringify(t.value)).length>nt)throw new S("HOST_REJECTED","Storage value exceeds 64 KiB.");if(t.scope==="device"&&d?.features?.deviceStorage!==!0)throw new S("UNSUPPORTED","This host does not support device storage.");let r=await M({...x,type:"storage",id:_(g),payload:t});if(!r||!("storage"in r)||r.op!==t.op)throw new S("HOST_REJECTED","Host did not return storage data.");return r},so=(t,r)=>d?.features?.popovers!==!0&&!(d?.surface==="popover"&&d.popover?.id===t)?Promise.reject(new S("UNSUPPORTED","This host does not support popovers.")):C({...x,type:"popover-close",id:_(g),payload:r?{id:t,reason:r}:{id:t}}),no=(t,r)=>d?.features?.popovers!==!0&&!(d?.surface==="popover"&&d.popover?.id===t)?Promise.reject(new S("UNSUPPORTED","This host does not support popovers.")):C({...x,type:"popover-anchor",id:_(g),payload:{id:t,active:r}});return o.addEventListener("keydown",eo,!0),o.addEventListener("pointerover",Oe),o.addEventListener("pointermove",Oe),o.addEventListener("pointerout",to),o.addEventListener("focus",oo),o.addEventListener("blur",ro),{onAction:(t)=>(pe=t,()=>{if(pe===t)pe=null}),...Xo(M,()=>_(g),F,(t)=>Promise.reject(new S("HOST_REJECTED",t))),onProjects:(t)=>tt({kind:"projects"},(r)=>{if(r.kind==="projects")t(r)}),onWorktrees:(t,r)=>tt({kind:"worktrees",projectId:t},(l)=>{if(l.kind==="worktrees")r(l)}),onSessions:(t,r)=>tt({kind:"sessions",projectId:t},(l)=>{if(l.kind==="sessions")r(l)}),onRunningShells:(t,r)=>ar(t,r),readShellOutput:async(t,r)=>{F(t,Ce);let l=r?.cursor;if(l!==void 0&&(!Number.isInteger(l)||l<0))throw new S("HOST_REJECTED","Shell output cursor must be a non-negative integer.");let u=r?.tailBytes;if(u!==void 0&&(!Number.isInteger(u)||u<1||u>ke))throw new S("HOST_REJECTED",`Shell output tailBytes must be an integer between 1 and ${ke}.`);let y=await M({...x,type:"shell-output",id:_(g),payload:{shellId:t,cursor:l,tailBytes:u}});if(!y||typeof y.output!=="string"||!Number.isFinite(y.cursor))throw new S("HOST_REJECTED","Host did not return shell output.");return y},stopShell:async(t)=>{if(F(t,Ce),(await M({...x,type:"shell-stop",id:_(g),payload:{shellId:t}}))?.stopped!==!0)throw new S("HOST_REJECTED","Host did not stop the shell.");return{stopped:!0}},openSession:async(t,r)=>{F(t),await C({...x,type:"open-session",id:_(g),payload:{sessionId:t,messageId:r?.messageId}})},storage:{get:async(t,r)=>{let l=Ve(r),u={op:"get",key:t};if(l)u.scope=l;let R=await xe(u);return R.op==="get"&&R.found?R.value:void 0},set:async(t,r,l)=>{let u=Ve(l),R={op:"set",key:t,value:r};if(u)R.scope=u;await xe(R)},delete:async(t,r)=>{let l=Ve(r),u={op:"delete",key:t};if(l)u.scope=l;await xe(u)},keys:async(t)=>{let r=Ve(t),l={op:"keys"};if(r)l.scope=r;let u=await xe(l);if(u.op!=="keys")throw new S("HOST_REJECTED","Expected storage keys.");return u.keys}},onReady:(t)=>{if(a.add(t),d)t(d);return()=>{a.delete(t)}},onDirectory:(t)=>{if(E.add(t),d)t(d.directory);return()=>{E.delete(t)}},onSession:(t)=>{if(p.add(t),d)t(d.session);return()=>{p.delete(t)}},onSessionLifecycle:(t)=>{if(c.add(t),W)t(W);return()=>{c.delete(t)}},onConnection:(t)=>{if(b.add(t),d)t(d.connection);return()=>{b.delete(t)}},onSettings:(t)=>{if(I.add(t),d)t(d.settings);return()=>{I.delete(t)}},onItem:(t)=>{if(V.add(t),d)t(d.item);return()=>{V.delete(t)}},onBlock:(t)=>{if(Re.add(t),d?.block)t(d.block);return()=>{Re.delete(t)}},onServiceEvent:(t)=>(ye.add(t),()=>{ye.delete(t)}),onStatusControl:(t)=>(fe.add(t),()=>{fe.delete(t)}),onPopoverClosed:(t)=>(he.add(t),()=>{he.delete(t)}),setStatusControls:(t)=>{if(d?.features?.statusControls!==!0)return Promise.reject(new S("UNSUPPORTED","This host does not support status controls."));if(!po(t))return Promise.reject(new S("HOST_REJECTED","Status controls must have unique bounded ids and valid selected options."));return C({...x,type:"status-controls",id:_(g),payload:{controls:t}})},openPopover:(t)=>{if(d?.features?.popovers!==!0)return Promise.reject(new S("UNSUPPORTED","This host does not support popovers."));if(!dt(t))return Promise.reject(new S("HOST_REJECTED","Popover requests need bounded geometry and JSON data."));return C({...x,type:"popover-open",id:_(g),payload:t})},closePopover:so,setPopoverAnchorActive:no,onResolve:(t)=>(le=t,()=>{if(le===t)le=null}),toast:(t)=>{let r=t.message.trim();if(!r||r.length>Me)return Promise.reject(new S("HOST_REJECTED",`Toast message must contain 1 to ${Me} characters.`));if(t.copy&&t.copy!==!0&&(!t.copy.text.length||t.copy.text.length>Ue))return Promise.reject(new S("HOST_REJECTED",`Toast copy text must contain 1 to ${Ue} characters.`));return C({channel:T,v:m,type:"toast",id:_(g),payload:{...t,message:r}})},openUrl:(t)=>C({channel:T,v:m,type:"open-url",id:_(g),payload:{url:t}}),...fo(C,()=>_(g),(t)=>Promise.reject(new S("HOST_REJECTED",t))),answerBlock:(t)=>C({channel:T,v:m,type:"block-answer",id:_(g),payload:{text:t.trim().slice(0,gt)}}),writeClipboard:(t)=>C({channel:T,v:m,type:"clipboard-write",id:_(g),payload:{text:t}}),compose:(t)=>C({channel:T,v:m,type:"compose",id:_(g),payload:t}),attach:(t)=>C({channel:T,v:m,type:"attach",id:_(g),payload:J(t)}),startSession:async(t)=>{if(t.projectId!==void 0)F(t.projectId);let r=t.worktree;if(r&&r!==!0)if(r.kind==="existing")F(r.directory);else{if(r.name!==void 0)F(r.name,200);if(r.baseBranch!==void 0)F(r.baseBranch,200)}let l=await M({channel:T,v:m,type:"start-session",id:_(g),payload:ft(t)},e.requestTimeoutMs??180000);if(!_t(l))throw new S("HOST_REJECTED","Host did not return a session.");return l},prompt:(t)=>M({channel:T,v:m,type:"prompt",id:_(g),payload:ht(t)}).then((r)=>{if(!Tt(r))throw new S("HOST_REJECTED","Host did not return a prompt result.");return r}),...Ho(C,()=>_(g),(t,r)=>Promise.reject(new S(t,r)),()=>d?.features?.sessionLinks===!0),close:()=>C({channel:T,v:m,type:"close",id:_(g)}),oauthStart:()=>C({channel:T,v:m,type:"oauth-start",id:_(g)}),oauthDisconnect:()=>C({channel:T,v:m,type:"oauth-disconnect",id:_(g)}),request:(t)=>(Te(t.path)?M({channel:T,v:m,type:"request",id:_(g),payload:t}):$o()).then((r)=>{if(!Be(r))throw new S("HOST_REJECTED","Host request result was empty.");return r}),serviceRequest:Vo(M,()=>_(g),(t,r)=>Promise.reject(new S(t,r)),$o,()=>d?.features?.serviceBytes===!0),serviceStatus:()=>M({channel:T,v:m,type:"service-status",id:_(g)}).then((t)=>{if(!At(t))throw new S("HOST_REJECTED","Host did not return service status.");return t}),readFile:(t)=>(ae(t)?M({channel:T,v:m,type:"file-read",id:_(g),payload:{path:t}}):Fe()).then((r)=>{if(!Ot(r))throw new S("HOST_REJECTED","Host did not return file content.");return r}),writeFile:(t,r)=>{if(!ae(t))return Fe();if(r.length>Le)return Promise.reject(new S("FILE_TOO_LARGE",`Content is over ${Le} characters.`));return M({channel:T,v:m,type:"file-write",id:_(g),payload:{path:t,content:r}}).then((l)=>{if(!xt(l))throw new S("HOST_REJECTED","Host did not confirm the write.");return l})},listDir:(t)=>(ae(t)?M({channel:T,v:m,type:"file-list",id:_(g),payload:{path:t}}):Fe()).then((r)=>{if(!Ct(r))throw new S("HOST_REJECTED","Host did not return directory entries.");return r}),stat:(t)=>(ae(t)?M({channel:T,v:m,type:"file-stat",id:_(g),payload:{path:t}}):Fe()).then((r)=>{if(!kt(r))throw new S("HOST_REJECTED","Host did not return file status.");return r}),generate:(t)=>{let r=t.prompt.trim(),l=t.system?.trim();if(r.length===0||r.length>De)return Promise.reject(new S("HOST_REJECTED",`Prompt must be 1 to ${De} characters.`));if(l!==void 0&&(l.length===0||l.length>He))return Promise.reject(new S("HOST_REJECTED",`System prompt must be 1 to ${He} characters.`));let u=t.maxOutputTokens===void 0?void 0:Math.min(Rt,Math.max(1,Math.floor(t.maxOutputTokens)));if(u!==void 0&&!Number.isFinite(u))return Promise.reject(new S("HOST_REJECTED","maxOutputTokens must be a number."));let R={prompt:r};if(l!==void 0)R.system=l;if(u!==void 0)R.maxOutputTokens=u;return M({channel:T,v:m,type:"generate",id:_(g),payload:R},e.requestTimeoutMs??yt).then((y)=>{if(!It(y))throw new S("HOST_REJECTED","Host did not return generated text.");return y})},onLateGenerateResult:(t)=>{te.add(t);for(let r of Qe.splice(0))f([t],r);return Jt(),()=>{te.delete(t)}},openMicrophone:ir,setBadge:(t)=>C({channel:T,v:m,type:"badge",id:_(g),payload:{count:vt(t)}}),setHeight:(t)=>C({channel:T,v:m,type:"resize",id:_(g),payload:{height:bt(t)}}),onFileOpen:(t)=>{if(ve.add(t),!Ye)Ye=!0,o.addEventListener("keydown",Zt,!0);if(Se)t(Se);return()=>{ve.delete(t)}},onFileSnapshot:(t)=>(de=t,()=>{if(de===t)de=null}),onFileSaved:(t)=>(be.add(t),()=>{be.delete(t)}),reportFileChange:(t)=>Ze({...x,type:"file-change",payload:{dirty:t.dirty,edited:t.edited}}),requestFileSave:Yt,reportFileUnsupported:()=>Ze({...x,type:"file-unsupported"}),dispose:()=>{for(let t of re.keys())U({...x,type:"workspace-unsubscribe",id:_(g),payload:{subscriptionId:t}});re.clear();for(let t of se.keys())U({...x,type:"shells-unsubscribe",id:_(g),payload:{subscriptionId:t}});if(se.clear(),N)et(),N.release(),N=null;if(B=!0,le=null,pe=null,de=null,ve.clear(),be.clear(),Ye)o.removeEventListener("keydown",Zt,!0);o.removeEventListener("message",Qt),o.removeEventListener("keydown",eo,!0),o.removeEventListener("pointerover",Oe),o.removeEventListener("pointermove",Oe),o.removeEventListener("pointerout",to),o.removeEventListener("focus",oo),o.removeEventListener("blur",ro);for(let t of oe.values())clearTimeout(t.timer),t.reject(new S("HOST_UNAVAILABLE","Host client was disposed."));oe.clear(),a.clear(),E.clear(),p.clear(),c.clear(),b.clear(),I.clear(),V.clear(),Re.clear(),ye.clear(),fe.clear(),he.clear(),te.clear(),Qe.length=0}}};var Ko=["browser.open","browser.snapshot","browser.click","browser.type","browser.select","browser.scroll","browser.back","browser.forward","browser.inspect","browser.capture","browser.resize","browser.close"];var Ms=new Set(Ko);var jo=["none","agent","user"];var ws=new Set(jo);var Ar=[["--oc-bg","background"],["--oc-elevated","elevated"],["--oc-fg","foreground"],["--oc-muted","muted"],["--oc-subtle","subtle"],["--oc-border","border"],["--oc-hover","hover"],["--oc-selection","selection"],["--oc-focus","focus"],["--oc-primary","primary"],["--oc-muted-surface","mutedSurface"],["--oc-elevated-fg","elevatedForeground"],["--oc-active","active"],["--oc-selection-fg","selectionForeground"],["--oc-primary-fg","primaryForeground"],["--oc-primary-text","primaryText"],["--oc-success-text","successText"],["--oc-warning-text","warningText"],["--oc-error-text","errorText"],["--oc-info-text","infoText"],["--oc-success","success"],["--oc-warning","warning"],["--oc-error","error"],["--oc-info","info"],["--oc-font","font"],["--oc-mono","mono"],["--oc-radius","radius"],["--surface-background","background"],["--surface-elevated","elevated"],["--surface-foreground","foreground"],["--surface-muted-foreground","muted"],["--surface-subtle","subtle"],["--interactive-border","border"],["--interactive-hover","hover"],["--interactive-selection","selection"],["--interactive-focus-ring","focus"],["--primary","primary"],["--surface-muted","mutedSurface"],["--surface-elevated-foreground","elevatedForeground"],["--interactive-active","active"],["--interactive-selection-foreground","selectionForeground"],["--primary-foreground","primaryForeground"],["--primary-text","primaryText"],["--success-text","successText"],["--warning-text","warningText"],["--error-text","errorText"],["--info-text","infoText"],["--status-success","success"],["--status-warning","warning"],["--status-error","error"],["--status-info","info"],["--font-sans","font"],["--font-mono","mono"],["--radius","radius"]],Or=[["--oc-syntax-keyword","--syntax-keyword","syntaxKeyword"],["--oc-syntax-string","--syntax-string","syntaxString"],["--oc-syntax-number","--syntax-number","syntaxNumber"],["--oc-syntax-function","--syntax-function","syntaxFunction"],["--oc-syntax-type","--syntax-type","syntaxType"],["--oc-syntax-comment","--syntax-comment","syntaxComment"],["--oc-syntax-variable","--syntax-variable","syntaxVariable"],["--oc-syntax-operator","--syntax-operator","syntaxOperator"]],zo=(e,o)=>{o.style.colorScheme=e.mode;for(let[s,i]of Ar)o.style.setProperty(s,e.tokens[i]);for(let[s,i,a]of Or){let E=e.tokens[a]??"";o.style.setProperty(s,E),o.style.setProperty(i,E)}o.style.setProperty("font-family",e.tokens.font),o.style.setProperty("font-size",e.tokens.fontSize??"0.875rem"),o.style.setProperty("line-height","1.45"),o.style.setProperty("color",e.tokens.foreground)},Ut=(e,o)=>{if(zo(e.theme,o),o.dataset)o.dataset.ocSurface=e.surface,o.dataset.ocTheme=e.theme.mode};var xr={"surface-background":"bg","surface-elevated":"elevated","surface-elevated-foreground":"elevated-fg","surface-foreground":"fg","surface-muted-foreground":"muted","surface-muted":"muted-surface","surface-subtle":"subtle","interactive-border":"border","interactive-hover":"hover","interactive-active":"active","interactive-selection":"selection","interactive-selection-foreground":"selection-fg","interactive-focus-ring":"focus",primary:"primary","primary-foreground":"primary-fg","primary-text":"primary-text","success-text":"success-text","warning-text":"warning-text","error-text":"error-text","info-text":"info-text","status-success":"success","status-warning":"warning","status-error":"error","status-info":"info","font-sans":"font","font-mono":"mono",radius:"radius"},v=(e,o)=>`var(--${e}, var(--oc-${xr[e]}, ${o}))`,q=v("surface-background","transparent"),Xe=v("surface-elevated","transparent"),ue=v("surface-elevated-foreground","inherit"),L=v("surface-foreground","inherit"),A=v("surface-muted-foreground","gray"),Cr=v("surface-muted","transparent"),Q=v("interactive-border","currentColor"),w=v("interactive-hover","transparent"),Y=v("interactive-active","transparent"),wt=v("interactive-selection","transparent"),Nt=v("interactive-selection-foreground","inherit"),X=v("primary","currentColor"),Lt=v("primary-text","inherit"),Dt=v("error-text","inherit"),kr=v("font-sans","inherit"),Ht=v("font-mono","monospace"),Zo=v("radius","9px"),Bt=`calc(${Zo} - 2px)`,Jo=`calc(${Zo} - 4px)`,O=(e,o,s="transparent")=>`color-mix(in srgb, ${e} ${o}%, ${s})`,Qo=`background-image: linear-gradient(${w}, ${w});`,Ft=(e,o="0.5px")=>`box-shadow: inset 0 0 0 ${o} ${e}, var(--oc-sdk-field-lift);`,Vt="border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);",Yo="box-shadow: var(--oc-sdk-lit);",Wt=`inset 0 0.5px 0 0 ${O(L,8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`,Ir=`
:root {
  --oc-sdk-edge: ${O(L,16)};
  --oc-sdk-field-bg: ${Xe};
  --oc-sdk-raised-bg: ${q};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${O(L,14)};
  --oc-sdk-field-bg: ${O(q,50,Xe)};
  --oc-sdk-raised-bg: ${Xe};
  --oc-sdk-field-lift: ${Wt};
  --oc-sdk-raised-lift: ${Wt};
  --oc-sdk-lit: ${Wt};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`,We=(e)=>{let o=v(`status-${e}`,"currentColor");return`
.oc-sdk[data-tone="${e}"], .oc-sdk [data-tone="${e}"] { --oc-sdk-tone: ${o}; --oc-sdk-tone-text: ${v(`${e}-text`,"inherit")}; }`},n=(e)=>`calc(${e}rem / 14)`,Pr=`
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
`,er=`${Ir}
.oc-sdk { color: ${L}; font-family: ${kr}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${Qo} }
.oc-sdk-mono { font-family: ${Ht}; }
.oc-sdk-muted { color: ${A}; }
${We("success")}${We("warning")}${We("error")}${We("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${X}; --oc-sdk-tone-text: ${Lt}; }

.oc-sdk-btn { border-radius: ${Bt}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${Jo}; }
.oc-sdk-btn[data-variant="default"] { color: ${Lt}; background: ${O(X,10,q)}; border-color: ${O(X,12)}; ${Yo} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${O(X,16,q)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${O(X,22,q)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${Cr}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${Y}, ${Y}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${ue}; ${Vt} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${Y}, ${Y}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${w}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${Y}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error","red")}; color: ${Dt}; background: ${O("var(--oc-sdk-tone)",7,q)}; border-color: ${O("var(--oc-sdk-tone)",12)}; ${Yo} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${O("var(--oc-sdk-tone)",9,q)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${O("var(--oc-sdk-tone)",11,q)}; box-shadow: none; }

.oc-sdk-field-note { color: ${A}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${Dt}; }
.oc-sdk-input { border-radius: ${Bt}; background: var(--oc-sdk-field-bg); color: ${ue}; ${Ft("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${A}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${Ft(O(L,26),"1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${Ft(v("status-error","red"),"1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${Ht}; }

.oc-sdk-search-icon { color: ${A}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${X}; }
.oc-sdk-search-clear { border-radius: ${Jo}; color: ${A}; }
.oc-sdk-search-clear:hover { background: ${w}; color: ${L}; }

.oc-sdk-trigger { border-radius: ${Bt}; background: var(--oc-sdk-raised-bg); color: ${ue}; ${Vt} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${Y}, ${Y}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${A}; }
.oc-sdk-trigger-chevron { color: ${A}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${ue}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${Xe}; background-clip: padding-box; color: ${ue}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${w}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${wt}; color: ${Nt}; }
.oc-sdk-option-check { color: ${L}; }
.oc-sdk-option[data-destructive="true"] { color: ${Dt}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${O(v("status-error","red"),10)}; }
.oc-sdk-option-hint { color: ${A}; }
.oc-sdk-popup-empty { color: ${A}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${Q}; border-radius: 4px; color: ${L}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${O(L,60,Q)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${Q}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${q}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${X}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${Qo} }
.oc-sdk-check-desc { color: ${A}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${O(L,4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${A}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${L}; }
.oc-sdk-tab[aria-selected="true"] { color: ${Nt}; background: ${wt}; border-color: ${Q}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${ue}; background: var(--oc-sdk-raised-bg); ${Vt} }
.oc-sdk-tab-count { color: ${A}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${O(L,6)}; color: ${A}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${O("var(--oc-sdk-tone)",15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${w}; }
.oc-sdk-row[aria-selected="true"] { background: ${wt}; color: ${Nt}; }
.oc-sdk-row-lead { font-family: ${Ht}; color: ${A}; }
.oc-sdk-row-sub { color: ${A}; }
.oc-sdk-row-meta { color: ${A}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${A}; }

.oc-sdk-empty-body { color: ${A}; }

.oc-sdk-spinner { color: ${A}; }
.oc-sdk-spinner-ring { border-color: ${Q}; border-top-color: ${X}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${O("var(--oc-sdk-tone)",10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${A}; }

.oc-sdk-separator { color: ${A}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${O(Q,40)}; }

.oc-sdk-progress-label { color: ${A}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${O(L,6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${X}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success","currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text","inherit")}; }

.oc-sdk-text a { color: ${Lt}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${O(Q,60)}; }
`,P=`
${ot}
${Pr}
${er}`;var tr="oc-sdk-ui-style";var G=(e)=>{let o=document.getElementById(tr);if(o instanceof HTMLStyleElement){if(o.textContent!==e)o.textContent=e;return}rt(document);let s=document.createElement("style");s.id=tr,s.textContent=e,document.head.appendChild(s)},k=(e,o)=>{let s=document.createElement(e);if(o)s.className=o;return s},K=(e)=>{let o=k("button",e);return o.type="button",o},D=(e,o)=>{let s=o??"";if(e.textContent!==s)e.textContent=s};var Gr=()=>{let e=document.createElement("span");return e.className="oc-sdk-spinner-ring",e.setAttribute("aria-hidden","true"),e},j=(e,o)=>{G(P);let s=o,i=K("oc-sdk oc-sdk-btn"),a=Gr(),E=document.createElement("span");i.append(E),e.append(i);let p=()=>{if(i.dataset.variant=s.variant??"default",i.dataset.size=s.size??"default",i.disabled=Boolean(s.disabled)||Boolean(s.loading),i.dataset.loading=s.loading?"true":"false",i.setAttribute("aria-busy",s.loading?"true":"false"),s.loading&&a.parentNode!==i)i.prepend(a);else if(!s.loading&&a.parentNode===i)a.remove();D(E,s.label)},c=()=>{if(s.disabled||s.loading)return;s.onClick()};return i.addEventListener("click",c),p(),{update:(b)=>{s={...s,...b},p()},dispose:()=>{i.removeEventListener("click",c),i.remove()}}};var Xt=(e,o)=>{G(P);let s=o,i=k("div","oc-sdk oc-sdk-empty"),a=k("h2","oc-sdk-empty-title"),E=k("p","oc-sdk-empty-body"),p=k("div","oc-sdk-empty-action");i.append(a,E,p),e.append(i);let c=null,b=()=>{if(D(a,s.title),D(E,s.body),E.hidden=!s.body,p.hidden=!s.action,!s.action){c?.dispose(),c=null;return}let I={label:s.action.label,onClick:s.action.onClick};if(c)c.update(I);else c=j(p,{...I,variant:"outline",size:"sm"})};return b(),{update:(I)=>{s={...s,...I},b()},dispose:()=>{c?.dispose(),c=null,i.remove()}}};var Lr=/^(\s*[-*+] )\[( |x|X)\] ?(.*)$/,or=(e)=>e.split(`
`).map((o)=>{let s=Lr.exec(o);return s?{kind:"item",prefix:s[1]??"- ",done:s[2]!==" ",text:s[3]??""}:{kind:"text",text:o}}),rr=(e)=>e.map((o)=>o.kind==="text"?o.text:`${o.prefix}[${o.done?"x":" "}] ${o.text}`).join(`
`),ze=(e)=>{let o=2166136261;for(let s=0;s<e.length;s+=1)o^=e.charCodeAt(s),o=Math.imul(o,16777619);return`${e.length}:${(o>>>0).toString(16)}`},sr=(e,o)=>{let s=-1,i="- ";e.forEach((c,b)=>{if(c.kind!=="item")return;s=b,i=c.prefix});let a={kind:"item",prefix:i,done:!1,text:o};if(s>=0)return[...e.slice(0,s+1),a,...e.slice(s+1)];return[...e.at(-1)?.kind==="text"&&e.at(-1)?.text===""?e.slice(0,-1):[...e],a,{kind:"text",text:""}]};var ee=Mt(),Z=document.querySelector("#root");if(!Z)throw Error("Missing root");var nr=document.createElement("style");nr.textContent=`
  html, body { margin: 0; height: 100%; background: var(--oc-bg); color: var(--oc-fg); font-family: var(--oc-font); font-size: 13px; }
  #root { box-sizing: border-box; height: 100%; overflow: auto; padding: 16px 20px; }
  .note { margin: 2px 0; color: var(--oc-muted); white-space: pre-wrap; min-height: 1em; }
  .item { display: flex; align-items: center; gap: 8px; margin: 2px 0; }
  .item input[type="checkbox"] { width: 16px; height: 16px; margin: 0; accent-color: var(--oc-primary); }
  .item input[type="text"] { flex: 1; min-width: 0; border: 1px solid transparent; border-radius: var(--oc-radius); padding: 4px 6px;
    background: transparent; color: inherit; font: inherit; }
  .item input[type="text"]:hover { border-color: var(--oc-border); }
  .item input[type="text"]:focus { outline: none; border-color: var(--oc-focus); background: var(--oc-elevated); }
  .item.done input[type="text"] { color: var(--oc-muted); text-decoration: line-through; }
  .item .remove { visibility: hidden; }
  .item:hover .remove, .item:focus-within .remove { visibility: visible; }
  .actions { margin-top: 12px; }
`;document.head.append(nr);ee.onReady((e)=>Ut(e,document.documentElement));var z=[],ce=!1,$t=Ge(null),Kt=()=>rr(z),Je=()=>{ee.reportFileChange($t.observe(ze(Kt())))},qt=()=>{if(Z.replaceChildren(),!z.some((o)=>o.kind==="item")&&ce){Xt(Z,{title:"No items",body:"This checklist is empty."});return}if(z.forEach((o,s)=>{if(o.kind==="text"){let p=document.createElement("p");p.className="note",p.textContent=o.text,Z.append(p);return}let i=document.createElement("div");i.className=o.done?"item done":"item";let a=document.createElement("input");a.type="checkbox",a.checked=o.done,a.disabled=ce,a.addEventListener("change",()=>{o.done=a.checked,i.className=o.done?"item done":"item",Je()});let E=document.createElement("input");if(E.type="text",E.value=o.text,E.readOnly=ce,E.setAttribute("aria-label","Item"),E.addEventListener("input",()=>{o.text=E.value,Je()}),i.append(a,E),!ce){let p=document.createElement("span");p.className="remove",j(p,{label:"Remove",variant:"ghost",size:"xs",onClick:()=>{z=z.filter((c,b)=>b!==s),Je(),qt()}}),i.append(p)}Z.append(i)}),ce)return;let e=document.createElement("div");e.className="actions",j(e,{label:"Add item",variant:"secondary",size:"sm",onClick:()=>{z=sr(z,""),Je(),qt();let o=Z.querySelectorAll('.item input[type="text"]');o.item(o.length-1)?.focus()}}),Z.append(e)};ee.onFileOpen((e)=>{if(e.encoding!=="text"){ee.reportFileUnsupported();return}z=or(e.content),ce=e.readOnly,$t=Ge(ze(Kt())),qt()});ee.onFileSnapshot(()=>{let e=Kt();return{content:e,version:ze(e)}});ee.onFileSaved((e)=>{ee.reportFileChange({dirty:$t.markSaved(e),edited:!1})});})();
