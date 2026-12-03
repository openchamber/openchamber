(()=>{var T="openchamber.sdk",m=1;var ze=`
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
`;function Je(e){let r=e.documentElement;if(r.hasAttribute("data-oc-scrollbar-activity"))return;r.setAttribute("data-oc-scrollbar-activity","");let s=new WeakMap;e.addEventListener("scroll",(i)=>{let a=i.target===e?r:i.target;if(!(a instanceof Element))return;if(!a.hasAttribute("data-oc-scrolling"))a.setAttribute("data-oc-scrolling","");let S=s.get(a);if(S!==void 0)clearTimeout(S);s.set(a,setTimeout(()=>{s.delete(a),a.removeAttribute("data-oc-scrolling")},1000))},{capture:!0,passive:!0})}var Ko=`(${Je.toString()})(document);`;var Qe=128,Ye=65536;var ve=128;var be=65536;var Ze=8000,et=192000,tt=120000;var Jt=(e)=>{let r=[],s=0,i=0;return{push:(a)=>{r.push(a),i+=a.length;while(i-s>e&&r.length>1){let S=r.shift();i-=S?.length??0,s=0}},pull:(a)=>{let S=0;while(S<a.length&&r.length>0){let _=r[0],l=Math.min(a.length-S,_.length-s);if(a.set(_.subarray(s,s+l),S),S+=l,s+=l,s>=_.length)r.shift(),i-=_.length,s=0}a.fill(0,S)},clear:()=>{r.length=0,s=0,i=0},get size(){return i-s}}};var eo=/^[a-z][a-z0-9-]{0,39}$/;var Qt=(e)=>Object(e)===e&&!Array.isArray(e),ot=(e,r)=>Object.keys(e).every((s)=>r.includes(s)),Yt=(e)=>String(e)===e&&e.length>=1&&e.length<=60,Zt=(e)=>String(e)===e&&e.length>=1&&e.length<=80,to=(e)=>{if(!Array.isArray(e)||e.length>4)return!1;let r=new Set;for(let s of e){if(!Qt(s)||!eo.test(s.id)||!Yt(s.label))return!1;if(s.disabled!==void 0&&s.disabled!==!0&&s.disabled!==!1)return!1;if(r.has(s.id))return!1;if(r.add(s.id),s.kind==="button"){if(!ot(s,["kind","id","label","disabled"]))return!1;continue}if(s.kind!=="select"||!ot(s,["kind","id","label","value","options","disabled"]))return!1;if(!Zt(s.value)||!Array.isArray(s.options)||s.options.length<1||s.options.length>16)return!1;let i=new Set;for(let a of s.options){if(!Qt(a)||!ot(a,["value","label"])||!Zt(a.value)||!Yt(a.label)||i.has(a.value))return!1;i.add(a.value)}if(!i.has(s.value))return!1}return!0};var oo=["{id}","{segment}","{segments+}"];var Mr=new Set(oo);var ro=["turn-finished","turn-failed","permission-asked","question-asked","turn-started","session-created","session-archived","session-deleted"];var Dr=new Set(ro);var Ae=20000000,Oe=256;var rt=(e)=>("bytes"in e)?e.bytes.byteLength:e.content.length,so=(e,r)=>{if(e.path!==r.path||e.readOnly!==r.readOnly)return!1;if(e.encoding==="text"||r.encoding==="text")return e.encoding==="text"&&r.encoding==="text"&&e.content===r.content;if(e.bytes.byteLength!==r.bytes.byteLength)return!1;for(let s=0;s<e.bytes.byteLength;s+=1)if(e.bytes[s]!==r.bytes[s])return!1;return!0};var no=/^[A-Za-z0-9_-]{1,80}$/;var io=["left","right","top","bottom"];var ao=(e,r=0,s={remaining:16000})=>{if(--s.remaining<0||r>=32)return!1;if(e===null)return!0;let i=Array.isArray(e)?e:Object(e)===e?Object.values(e):[];for(let a of i)if(!ao(a,r+1,s))return!1;return!0},st=(e)=>{if(e===null||e===!0||e===!1)return!0;if(Array.isArray(e))return Object.keys(e).every((r)=>/^(0|[1-9]\d*)$/.test(r)&&Number(r)<e.length)&&e.every(st);if(Object(e)===e){let r=Object.getPrototypeOf(e);return(r===null||r===Object.prototype)&&Object.values(e).every(st)}return String(e)===e||Number.isFinite(e)},nt=(e)=>{try{if(String(e.id)!==e.id||!no.test(e.id)||!Number.isFinite(e.anchor.x)||Math.abs(e.anchor.x)>1e5||!Number.isFinite(e.anchor.y)||Math.abs(e.anchor.y)>1e5||!Number.isFinite(e.anchor.width)||!Number.isFinite(e.anchor.height)||e.anchor.width<=0||e.anchor.height<=0||e.anchor.width>1e5||e.anchor.height>1e5||!Number.isInteger(e.width)||e.width<160||e.width>640||!Number.isInteger(e.height)||e.height<48||e.height>480||e.side!==void 0&&!io.includes(e.side)||e.focus!==void 0&&e.focus!==!0&&e.focus!==!1||!ao(e.data)||!st(e.data))return!1;return JSON.stringify(e.data).length<=16000}catch{return!1}};var uo=/^[0-9a-f]{7,64}$/i,co=(e)=>uo.test(e),it=255,lo=(e,r,s)=>({openSurface:(i,a)=>e({channel:T,v:m,type:"open-surface",id:r(),payload:a===void 0?{surfaceId:i}:{surfaceId:i,options:a}}),openCommit:(i)=>co(i)?e({channel:T,v:m,type:"open-commit",id:r(),payload:{sha:i}}):s("Commit id must be 7 to 64 hex characters."),openWalkthrough:({base:i})=>{let a=i.trim();if(!a||a.length>it)return s(`Base must contain 1 to ${it} characters.`);return e({channel:T,v:m,type:"open-walkthrough",id:r(),payload:{base:a}})}});var ut=2000;var So=["file","directory","other","missing"],ct=(e)=>Boolean(e&&"sessionId"in e),lt=(e)=>Boolean(e&&"sent"in e&&!("sessionId"in e));var xe=500,Ce=32000,Eo=16000,go=128,_o=200,ke=2000,To=16000,mo=80,Ro=200,fo=16000;var yo=2000;var pt=20000,Ie=1024,Pe=2000000;var Ge=64000,Me=8000,dt=4000;var St=960000;var ho=999,vo=1e4,Se=500,bo=["HOST_UNAVAILABLE","HOST_TIMEOUT","HOST_REJECTED","DISCONNECTED","DISABLED","BAD_PATH","NO_INTEGRATION","NO_SERVICE","SERVICE_FAILED","REQUEST_FAILED","RESPONSE_TOO_LARGE","NO_SESSION","SESSION_BUSY","NOT_GRANTED","NO_DIRECTORY","NOT_FOUND","FILE_TOO_LARGE","DENIED","NO_MODEL","MODEL_FAILED","UNSUPPORTED"],Ao=["stopped","starting","ready","failed"],rr=new Set(bo),Oo=(e)=>rr.has(e),xo=(e)=>e&&Oo(e)?e:"HOST_REJECTED",re=(e)=>{if(e===void 0)return!1;if(e===null||e===!0||e===!1)return!0;if(String(e)===e)return!0;if(Number(e)===e)return Number.isFinite(e);if(Array.isArray(e))return e.every(re);if(Object(e)===e)return Object.values(e).every(re);return!1},Co=(e)=>re(e)&&JSON.stringify(e).length<=fo,po=(e)=>e?.trim().slice(0,Ro)??"",j=(e)=>{let r=e.id.trim().slice(0,go),s=e.title.trim().slice(0,_o),i=e.url.trim().slice(0,ke),a=e.text?.trim().slice(0,To),S=e.author?.trim().slice(0,mo),_=e.kind==="pull"?"pull":"issue",l={providerId:e.providerId.trim(),id:r,title:s||r,url:i,kind:_};if(a)l.text=a;if(S)l.author=S;if(_==="pull"){let b=po(e.branches?.head),G=po(e.branches?.base);if(b&&G)l.branches={head:b,base:G}}if(Co(e.data))l.data=e.data;return l},Et=(e)=>{let r=j(e);if(e.projectId)r.projectId=e.projectId;if(e.navigation)r.navigation=e.navigation;if(e.worktree)r.worktree=e.worktree;return r},gt=(e)=>{let r={text:e.text.trim().slice(0,Eo)};if(e.send)r.send=!0;return r},_t=(e)=>{if(e===null||!Number.isFinite(e))return null;return Math.min(ho,Math.max(0,Math.round(e)))},Tt=(e)=>{if(!Number.isFinite(e))return 0;return Math.min(vo,Math.max(0,Math.ceil(e)))};var se=(e)=>e.length>0&&e.length<=Ie&&!e.includes("\x00")&&!e.includes("\\");var Ue=(e)=>{if(!e.startsWith("/")||e.includes("\x00")||e.includes("\\")||e.includes("://"))return!1;if(e.length>yo)return!1;return!e.split("/").some((s)=>s==="."||s==="..")},sr=new Set(Ao),mt=(e)=>Boolean(e&&"status"in e&&sr.has(String(e.status))&&!("body"in e)),we=(e)=>Boolean(e&&"status"in e&&"body"in e&&Number.isInteger(e.status)),Rt=(e)=>Boolean(e&&"content"in e&&String(e.content)===e.content),ft=(e)=>Boolean(e&&"written"in e&&e.written===!0),yt=(e)=>Boolean(e&&"entries"in e&&Array.isArray(e.entries)),nr=new Set(So),ht=(e)=>Boolean(e&&"kind"in e&&"size"in e&&nr.has(String(e.kind))&&Number.isFinite(e.size)),vt=(e)=>Boolean(e&&"text"in e&&String(e.text)===e.text&&!("status"in e)),ir=new Set(["workspace","shells","ready","directory","session","connection","settings","session-lifecycle","item","resolve","action","service-event","status-control-event","popover-closed","file-open","file-snapshot","file-saved","generate-late","microphone-audio","microphone-ended"]),ar=(e)=>Object(e)===e?e:null,at=(e)=>String(e)===e&&e.length>0,ur=(e)=>{if(!at(e.id))return null;if(e.ok===!0){let r={channel:T,v:m,type:"result",id:e.id,ok:!0};if(Object(e.payload)===e.payload)r.payload=e.payload;return r}if(e.ok===!1&&at(e.error))return{channel:T,v:m,type:"result",id:e.id,ok:!1,error:e.error,code:xo(at(e.code)?e.code:void 0)};return null},bt=(e)=>{let r=ar(e);if(!r||r.channel!==T||r.v!==m)return null;if(r.type==="result")return ur(r);if(!ir.has(String(r.type))||Object(r.payload)!==r.payload)return null;return r};var ko=(e,r,s,i)=>{let a={channel:T,v:m},S=(l)=>l!==void 0&&(!l.trim()||l.length>1024),_=()=>s("UNSUPPORTED","This OpenChamber cannot target a session or remove a link.");return{sessionLink:(l)=>{if(S(l.sessionId))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(l.sessionId!==void 0&&!i())return _();return e({...a,type:"session-link",id:r(),payload:{...j(l),sessionId:l.sessionId}})},sessionUnlink:({url:l,sessionId:b})=>{if(S(b))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(!i())return _();let G=l.trim().slice(0,ke);if(!G)return s("BAD_PATH","A link URL is required.");return e({...a,type:"session-unlink",id:r(),payload:{url:G,sessionId:b}})}}};var Io=(e)=>{if(!e||Object(e)!==e)return!1;let r=e;if(r.kind==="image"){let s=String(r.mime),i=String(r.dataUrl),a=r.background===null?null:String(r.background);return s===r.mime&&s.length>0&&i===r.dataUrl&&i.startsWith("data:")&&(a===null||a===r.background)}if(r.kind==="symbol"){let s=String(r.symbol),i=r.color===null?null:String(r.color);return s===r.symbol&&s.length>0&&(i===null||i===r.color)}return!1};var Po=(e,r,s,i)=>{let a={channel:T,v:m},S=async(_)=>{if(_.kind!=="projects")s(_.projectId);let l=await e({...a,type:"workspace-read",id:r(),payload:_});if(!l||!("kind"in l)||!("state"in l)||l.kind!==_.kind)return i("Host did not return workspace data.");return l};return{listProjects:async()=>{let _=await S({kind:"projects"});if(_.kind!=="projects")return i("Expected projects.");return _},getProjectIcon:async(_)=>{s(_);let l=await e({...a,type:"project-icon",id:r(),payload:{projectId:_}});if(!Io(l))return i("Host did not return a project icon.");return l},listWorktrees:async(_)=>{let l=await S({kind:"worktrees",projectId:_});if(l.kind!=="worktrees")return i("Expected worktrees.");return l},listSessions:async(_)=>{let l=await S({kind:"sessions",projectId:_});if(l.kind!=="sessions")return i("Expected sessions.");return l}}};var Go=(e)=>("key"in e)&&("metaKey"in e)&&("ctrlKey"in e),cr=(e)=>(e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s";class p extends Error{code;constructor(e,r){super(r);this.name="HostRequestError",this.code=e}}var Mo=()=>Promise.reject(new p("BAD_PATH",'Request path must start with "/" and stay on the declared origin.')),Ne=()=>Promise.reject(new p("BAD_PATH",`File path must be 1 to ${Ie} characters without NUL or backslash.`)),Le=(e)=>{if(e===void 0)return;if(Object(e)!==e||Array.isArray(e)||e.scope!==void 0&&e.scope!=="instance"&&e.scope!=="device")throw new p("HOST_REJECTED",'Storage scope must be "instance" or "device".');return e.scope==="device"?"device":void 0},g=(e)=>(e.value+=1,`oc-${e.value}`),At=(e={})=>{let r=e.target??("window"in globalThis?window:null);if(!r)throw new p("HOST_UNAVAILABLE","No window. connectHost runs in a browser frame.");let s=e.acceptSource??((t)=>t===r.parent),i=e.requestTimeoutMs??pt,a=new Set,S=new Set,_=new Set,l=new Set,b=new Set,G=new Set,q=new Set,Ee=new Set,ge=new Set,_e=new Set,Te=new Set,Y=new Set,Xe=[],ae=null,ue=null,me=new Set,Re=new Set,ce=null,le=null,$e=!1,Z=new Map,ee=new Map,te=new Map,B=!1,E={value:0},d=null,V=null,pe=!1,de=!1,Dt=null,N=null,Ht=(t)=>{if(!t)return null;return{sessionId:t.id,phase:t.busy?"started":"completed"}},U=(t)=>{r.parent.postMessage(t,"*")},Bt=()=>{if(B||r.parent===r||Y.size===0||d?.features?.lateGenerateResults!==!0)return;U({channel:T,v:m,type:"generate-late-listen"})},y=(t,o)=>{for(let c of t)try{c(o)}catch(u){console.error(u)}},Ft=(t)=>{if(!(t instanceof MessageEvent))return;if(!s(t.source))return;let o=bt(t.data);if(!o)return;if(o.type==="workspace"){let u=ee.get(o.payload.subscriptionId);if(u)y([u],o.payload.snapshot);return}if(o.type==="shells"){let u=te.get(o.payload.subscriptionId);if(u)y([u],o.payload.snapshot);return}if(o.type==="microphone-audio"){N?.queue.push(o.payload.samples);return}if(o.type==="microphone-ended"){let u=N;if(!u)return;N=null,u.release(),y(u.endedListeners,o.payload.reason);return}if(o.type==="ready"){if(d=o.payload,V=Ht(o.payload.session),y(a,o.payload),y(S,o.payload.directory),y(_,o.payload.session),V)y(l,V);if(y(b,o.payload.connection),y(G,o.payload.settings),y(q,o.payload.item),o.payload.block)y(Ee,o.payload.block);Bt();return}if(o.type==="service-event"){y(ge,o.payload);return}if(o.type==="generate-late"){if(Y.size===0)Xe.push(o.payload);else y(Y,o.payload);return}if(o.type==="directory"){if(d)d={...d,directory:o.payload.directory};y(S,o.payload.directory);return}if(o.type==="session"){if(d)d={...d,session:o.payload.session};if(!o.payload.session)V=null;else if(V?.sessionId!==o.payload.session.id)V=Ht(o.payload.session);y(_,o.payload.session);return}if(o.type==="session-lifecycle"){V=o.payload,y(l,o.payload);return}if(o.type==="connection"){if(d)d={...d,connection:o.payload.connection};y(b,o.payload.connection);return}if(o.type==="settings"){if(d)d={...d,settings:o.payload.settings};y(G,o.payload.settings);return}if(o.type==="item"){if(d)d={...d,item:o.payload.item};y(q,o.payload.item);let u=t.ports[0];u?.postMessage(null),u?.close();return}if(o.type==="status-control-event"){y(_e,o.payload);return}if(o.type==="popover-closed"){y(Te,o.payload);return}if(o.type==="action"){let u=(f)=>{if(!B)U({channel:T,v:m,type:"action-result",id:o.id,payload:f})},R=ue;if(!R){u({ok:!1,error:"This extension does not handle background actions."});return}Promise.resolve().then(()=>R(o.payload)).then(()=>u({ok:!0}),(f)=>{let h=(f instanceof Error?f.message:String(f)).trim();u({ok:!1,error:(h||"Action failed.").slice(0,Se)})});return}if(o.type==="file-open"){let u=o.payload;if(le&&so(le,u))return;le=u,y(me,o.payload);return}if(o.type==="file-saved"){y(Re,o.payload.version);return}if(o.type==="file-snapshot"){let u=(h)=>{if(!B)U({channel:T,v:m,type:"file-snapshot-result",id:o.id,payload:h})},R=(h)=>u({error:(h.trim()||"Could not read the edited file.").slice(0,Se)}),f=ce;if(!f){R("This extension does not edit files.");return}Promise.resolve().then(()=>f(o.payload.purpose)).then((h)=>{if(rt(h)>Ae){R(`The file is over ${Ae} ${"bytes"in h?"bytes":"characters"}.`);return}if(h.version.length>Oe){R(`The snapshot version is over ${Oe} characters.`);return}u({snapshot:"bytes"in h?{bytes:h.bytes,version:h.version}:{content:h.content,version:h.version}})},(h)=>R(h instanceof Error?h.message:String(h)));return}if(o.type==="resolve"){let u=(f)=>{U({channel:T,v:m,type:"resolve-result",id:o.id,payload:f})},R=ae;if(!R){u({error:"This extension does not resolve commands."});return}Promise.resolve().then(()=>R(o.payload)).then((f)=>u({item:f?j(f):null}),(f)=>{let h=(f instanceof Error?f.message:String(f)).trim();u({error:(h||"Command failed.").slice(0,Se)})});return}let c=Z.get(o.id);if(!c)return;if(clearTimeout(c.timer),Z.delete(o.id),o.ok){c.resolve(o.payload);return}c.reject(new p(o.code,o.error))};r.addEventListener("message",Ft),U({channel:T,v:m,type:"hello"});let M=(t,o=i)=>{if(B||r.parent===r)return Promise.reject(new p("HOST_UNAVAILABLE","No host frame. This page is not in an iframe."));return new Promise((c,u)=>{let R=setTimeout(()=>{Z.delete(t.id),u(new p("HOST_TIMEOUT","Host did not answer in time."))},o);Z.set(t.id,{resolve:c,reject:u,timer:R}),U(t)})},k=(t)=>M(t).then(()=>{return}),x={channel:T,v:m},qe=(t)=>{if(!B&&r.parent!==r)U(t)},Vt=()=>qe({...x,type:"file-save"}),Ke=()=>{if(!B&&r.parent!==r)U({...x,type:"microphone-close",id:g(E)})},$o=async()=>{if(N)throw new p("HOST_REJECTED","The microphone is already open in this frame.");if(d?.features?.microphone!==!0)throw new p("UNSUPPORTED","This OpenChamber cannot share the microphone with extensions.");let t=globalThis.AudioContext;if(typeof t!=="function")throw new p("UNSUPPORTED","This frame has no Web Audio.");let o=new t;if(o.sampleRate<Ze||o.sampleRate>et)throw o.close().catch(()=>{return}),new p("UNSUPPORTED",`Audio at ${o.sampleRate} Hz is not supported.`);let c=o.state==="suspended"?o.resume().catch(()=>{return}):void 0,u=Jt(Math.round(o.sampleRate/4)),R=o.createScriptProcessor(1024,1,1);R.onaudioprocess=(H)=>u.pull(H.outputBuffer.getChannelData(0));let f=o.createMediaStreamDestination();R.connect(f);let h=new Set,oe={queue:u,endedListeners:h,release:()=>{R.onaudioprocess=null,R.disconnect(),u.clear();for(let H of f.stream.getTracks())H.stop();o.close().catch(()=>{return})}};N=oe;try{let H=await M({...x,type:"microphone-open",id:g(E),payload:{sampleRate:o.sampleRate}},tt);if(!H||!("opened"in H)||H.opened!==!0)throw new p("HOST_REJECTED","Host did not open the microphone.");if(await c,N!==oe)throw new p("DISCONNECTED","The microphone closed while it was opening.")}catch(H){if(N===oe)N=null;throw oe.release(),Ke(),H}return{stream:f.stream,close:()=>{if(N!==oe)return;N=null,oe.release(),Ke()},onEnded:(H)=>(h.add(H),()=>{h.delete(H)})}},Wt=(t)=>{if(!Go(t)||!cr(t))return;t.preventDefault(),Vt()},Xt=(t)=>{if(!Go(t)||t.key!=="Escape"||d?.surface!=="popover"||!d.popover)return;t.preventDefault(),jt(d.popover.id,"escape").catch(()=>{return})},fe=()=>{let t=d?.surface==="popover"?d.popover:void 0;if(!t)return;let o=pe||de;if(Dt===o)return;Dt=o,zt(t.id,o).catch(()=>{return})},ye=()=>{if(d?.surface!=="popover"||pe)return;pe=!0,fe()},$t=(t)=>{if(d?.surface!=="popover"||t.relatedTarget!==null||!pe)return;pe=!1,fe()},qt=()=>{if(d?.surface!=="popover"||de)return;de=!0,fe()},Kt=()=>{if(d?.surface!=="popover"||!de)return;de=!1,fe()},F=(t,o=1024)=>{if(!t.trim()||t.length>o)throw new p("HOST_REJECTED",`Identity must contain 1 to ${o} characters.`)},je=async(t,o)=>{if(t.kind!=="projects")F(t.projectId);let c=g(E);ee.set(c,o);try{await k({...x,type:"workspace-subscribe",id:g(E),payload:{subscriptionId:c,query:t}})}catch(u){if(ee.delete(c),!B)U({...x,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:c}});throw u}return()=>{if(!ee.delete(c)||B)return;U({...x,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:c}})}},qo=async(t,o)=>{if(t.kind==="session")F(t.sessionId);if(t.kind==="project")F(t.projectId);let c=g(E);te.set(c,o);try{await k({...x,type:"shells-subscribe",id:g(E),payload:{subscriptionId:c,scope:t}})}catch(u){if(te.delete(c),!B)U({...x,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:c}});throw u}return()=>{if(!te.delete(c)||B)return;U({...x,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:c}})}},he=async(t)=>{if("key"in t&&(t.key.length===0||t.key.length>Qe))throw new p("HOST_REJECTED","Storage key must contain 1 to 128 characters.");if(t.op==="set"&&!re(t.value))throw new p("HOST_REJECTED","Storage values must be JSON.");if(t.op==="set"&&new TextEncoder().encode(JSON.stringify(t.value)).length>Ye)throw new p("HOST_REJECTED","Storage value exceeds 64 KiB.");if(t.scope==="device"&&d?.features?.deviceStorage!==!0)throw new p("UNSUPPORTED","This host does not support device storage.");let o=await M({...x,type:"storage",id:g(E),payload:t});if(!o||!("storage"in o)||o.op!==t.op)throw new p("HOST_REJECTED","Host did not return storage data.");return o},jt=(t,o)=>d?.features?.popovers!==!0&&!(d?.surface==="popover"&&d.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):k({...x,type:"popover-close",id:g(E),payload:o?{id:t,reason:o}:{id:t}}),zt=(t,o)=>d?.features?.popovers!==!0&&!(d?.surface==="popover"&&d.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):k({...x,type:"popover-anchor",id:g(E),payload:{id:t,active:o}});return r.addEventListener("keydown",Xt,!0),r.addEventListener("pointerover",ye),r.addEventListener("pointermove",ye),r.addEventListener("pointerout",$t),r.addEventListener("focus",qt),r.addEventListener("blur",Kt),{onAction:(t)=>(ue=t,()=>{if(ue===t)ue=null}),...Po(M,()=>g(E),F,(t)=>Promise.reject(new p("HOST_REJECTED",t))),onProjects:(t)=>je({kind:"projects"},(o)=>{if(o.kind==="projects")t(o)}),onWorktrees:(t,o)=>je({kind:"worktrees",projectId:t},(c)=>{if(c.kind==="worktrees")o(c)}),onSessions:(t,o)=>je({kind:"sessions",projectId:t},(c)=>{if(c.kind==="sessions")o(c)}),onRunningShells:(t,o)=>qo(t,o),readShellOutput:async(t,o)=>{F(t,ve);let c=o?.cursor;if(c!==void 0&&(!Number.isInteger(c)||c<0))throw new p("HOST_REJECTED","Shell output cursor must be a non-negative integer.");let u=o?.tailBytes;if(u!==void 0&&(!Number.isInteger(u)||u<1||u>be))throw new p("HOST_REJECTED",`Shell output tailBytes must be an integer between 1 and ${be}.`);let f=await M({...x,type:"shell-output",id:g(E),payload:{shellId:t,cursor:c,tailBytes:u}});if(!f||typeof f.output!=="string"||!Number.isFinite(f.cursor))throw new p("HOST_REJECTED","Host did not return shell output.");return f},stopShell:async(t)=>{if(F(t,ve),(await M({...x,type:"shell-stop",id:g(E),payload:{shellId:t}}))?.stopped!==!0)throw new p("HOST_REJECTED","Host did not stop the shell.");return{stopped:!0}},openSession:async(t,o)=>{F(t),await k({...x,type:"open-session",id:g(E),payload:{sessionId:t,messageId:o?.messageId}})},storage:{get:async(t,o)=>{let c=Le(o),u={op:"get",key:t};if(c)u.scope=c;let R=await he(u);return R.op==="get"&&R.found?R.value:void 0},set:async(t,o,c)=>{let u=Le(c),R={op:"set",key:t,value:o};if(u)R.scope=u;await he(R)},delete:async(t,o)=>{let c=Le(o),u={op:"delete",key:t};if(c)u.scope=c;await he(u)},keys:async(t)=>{let o=Le(t),c={op:"keys"};if(o)c.scope=o;let u=await he(c);if(u.op!=="keys")throw new p("HOST_REJECTED","Expected storage keys.");return u.keys}},onReady:(t)=>{if(a.add(t),d)t(d);return()=>{a.delete(t)}},onDirectory:(t)=>{if(S.add(t),d)t(d.directory);return()=>{S.delete(t)}},onSession:(t)=>{if(_.add(t),d)t(d.session);return()=>{_.delete(t)}},onSessionLifecycle:(t)=>{if(l.add(t),V)t(V);return()=>{l.delete(t)}},onConnection:(t)=>{if(b.add(t),d)t(d.connection);return()=>{b.delete(t)}},onSettings:(t)=>{if(G.add(t),d)t(d.settings);return()=>{G.delete(t)}},onItem:(t)=>{if(q.add(t),d)t(d.item);return()=>{q.delete(t)}},onBlock:(t)=>{if(Ee.add(t),d?.block)t(d.block);return()=>{Ee.delete(t)}},onServiceEvent:(t)=>(ge.add(t),()=>{ge.delete(t)}),onStatusControl:(t)=>(_e.add(t),()=>{_e.delete(t)}),onPopoverClosed:(t)=>(Te.add(t),()=>{Te.delete(t)}),setStatusControls:(t)=>{if(d?.features?.statusControls!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support status controls."));if(!to(t))return Promise.reject(new p("HOST_REJECTED","Status controls must have unique bounded ids and valid selected options."));return k({...x,type:"status-controls",id:g(E),payload:{controls:t}})},openPopover:(t)=>{if(d?.features?.popovers!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support popovers."));if(!nt(t))return Promise.reject(new p("HOST_REJECTED","Popover requests need bounded geometry and JSON data."));return k({...x,type:"popover-open",id:g(E),payload:t})},closePopover:jt,setPopoverAnchorActive:zt,onResolve:(t)=>(ae=t,()=>{if(ae===t)ae=null}),toast:(t)=>{let o=t.message.trim();if(!o||o.length>xe)return Promise.reject(new p("HOST_REJECTED",`Toast message must contain 1 to ${xe} characters.`));if(t.copy&&t.copy!==!0&&(!t.copy.text.length||t.copy.text.length>Ce))return Promise.reject(new p("HOST_REJECTED",`Toast copy text must contain 1 to ${Ce} characters.`));return k({channel:T,v:m,type:"toast",id:g(E),payload:{...t,message:o}})},openUrl:(t)=>k({channel:T,v:m,type:"open-url",id:g(E),payload:{url:t}}),...lo(k,()=>g(E),(t)=>Promise.reject(new p("HOST_REJECTED",t))),answerBlock:(t)=>k({channel:T,v:m,type:"block-answer",id:g(E),payload:{text:t.trim().slice(0,ut)}}),writeClipboard:(t)=>k({channel:T,v:m,type:"clipboard-write",id:g(E),payload:{text:t}}),compose:(t)=>k({channel:T,v:m,type:"compose",id:g(E),payload:t}),attach:(t)=>k({channel:T,v:m,type:"attach",id:g(E),payload:j(t)}),startSession:async(t)=>{if(t.projectId!==void 0)F(t.projectId);let o=t.worktree;if(o&&o!==!0)if(o.kind==="existing")F(o.directory);else{if(o.name!==void 0)F(o.name,200);if(o.baseBranch!==void 0)F(o.baseBranch,200)}let c=await M({channel:T,v:m,type:"start-session",id:g(E),payload:Et(t)},e.requestTimeoutMs??180000);if(!ct(c))throw new p("HOST_REJECTED","Host did not return a session.");return c},prompt:(t)=>M({channel:T,v:m,type:"prompt",id:g(E),payload:gt(t)}).then((o)=>{if(!lt(o))throw new p("HOST_REJECTED","Host did not return a prompt result.");return o}),...ko(k,()=>g(E),(t,o)=>Promise.reject(new p(t,o)),()=>d?.features?.sessionLinks===!0),close:()=>k({channel:T,v:m,type:"close",id:g(E)}),oauthStart:()=>k({channel:T,v:m,type:"oauth-start",id:g(E)}),oauthDisconnect:()=>k({channel:T,v:m,type:"oauth-disconnect",id:g(E)}),request:(t)=>(Ue(t.path)?M({channel:T,v:m,type:"request",id:g(E),payload:t}):Mo()).then((o)=>{if(!we(o))throw new p("HOST_REJECTED","Host request result was empty.");return o}),serviceRequest:(t)=>(Ue(t.path)?M({channel:T,v:m,type:"service-request",id:g(E),payload:t}):Mo()).then((o)=>{if(!we(o))throw new p("HOST_REJECTED","Host service request result was empty.");return o}),serviceStatus:()=>M({channel:T,v:m,type:"service-status",id:g(E)}).then((t)=>{if(!mt(t))throw new p("HOST_REJECTED","Host did not return service status.");return t}),readFile:(t)=>(se(t)?M({channel:T,v:m,type:"file-read",id:g(E),payload:{path:t}}):Ne()).then((o)=>{if(!Rt(o))throw new p("HOST_REJECTED","Host did not return file content.");return o}),writeFile:(t,o)=>{if(!se(t))return Ne();if(o.length>Pe)return Promise.reject(new p("FILE_TOO_LARGE",`Content is over ${Pe} characters.`));return M({channel:T,v:m,type:"file-write",id:g(E),payload:{path:t,content:o}}).then((c)=>{if(!ft(c))throw new p("HOST_REJECTED","Host did not confirm the write.");return c})},listDir:(t)=>(se(t)?M({channel:T,v:m,type:"file-list",id:g(E),payload:{path:t}}):Ne()).then((o)=>{if(!yt(o))throw new p("HOST_REJECTED","Host did not return directory entries.");return o}),stat:(t)=>(se(t)?M({channel:T,v:m,type:"file-stat",id:g(E),payload:{path:t}}):Ne()).then((o)=>{if(!ht(o))throw new p("HOST_REJECTED","Host did not return file status.");return o}),generate:(t)=>{let o=t.prompt.trim(),c=t.system?.trim();if(o.length===0||o.length>Ge)return Promise.reject(new p("HOST_REJECTED",`Prompt must be 1 to ${Ge} characters.`));if(c!==void 0&&(c.length===0||c.length>Me))return Promise.reject(new p("HOST_REJECTED",`System prompt must be 1 to ${Me} characters.`));let u=t.maxOutputTokens===void 0?void 0:Math.min(dt,Math.max(1,Math.floor(t.maxOutputTokens)));if(u!==void 0&&!Number.isFinite(u))return Promise.reject(new p("HOST_REJECTED","maxOutputTokens must be a number."));let R={prompt:o};if(c!==void 0)R.system=c;if(u!==void 0)R.maxOutputTokens=u;return M({channel:T,v:m,type:"generate",id:g(E),payload:R},e.requestTimeoutMs??St).then((f)=>{if(!vt(f))throw new p("HOST_REJECTED","Host did not return generated text.");return f})},onLateGenerateResult:(t)=>{Y.add(t);for(let o of Xe.splice(0))y([t],o);return Bt(),()=>{Y.delete(t)}},openMicrophone:$o,setBadge:(t)=>k({channel:T,v:m,type:"badge",id:g(E),payload:{count:_t(t)}}),setHeight:(t)=>k({channel:T,v:m,type:"resize",id:g(E),payload:{height:Tt(t)}}),onFileOpen:(t)=>{if(me.add(t),!$e)$e=!0,r.addEventListener("keydown",Wt,!0);if(le)t(le);return()=>{me.delete(t)}},onFileSnapshot:(t)=>(ce=t,()=>{if(ce===t)ce=null}),onFileSaved:(t)=>(Re.add(t),()=>{Re.delete(t)}),reportFileChange:(t)=>qe({...x,type:"file-change",payload:{dirty:t.dirty,edited:t.edited}}),requestFileSave:Vt,reportFileUnsupported:()=>qe({...x,type:"file-unsupported"}),dispose:()=>{for(let t of ee.keys())U({...x,type:"workspace-unsubscribe",id:g(E),payload:{subscriptionId:t}});ee.clear();for(let t of te.keys())U({...x,type:"shells-unsubscribe",id:g(E),payload:{subscriptionId:t}});if(te.clear(),N)Ke(),N.release(),N=null;if(B=!0,ae=null,ue=null,ce=null,me.clear(),Re.clear(),$e)r.removeEventListener("keydown",Wt,!0);r.removeEventListener("message",Ft),r.removeEventListener("keydown",Xt,!0),r.removeEventListener("pointerover",ye),r.removeEventListener("pointermove",ye),r.removeEventListener("pointerout",$t),r.removeEventListener("focus",qt),r.removeEventListener("blur",Kt);for(let t of Z.values())clearTimeout(t.timer),t.reject(new p("HOST_UNAVAILABLE","Host client was disposed."));Z.clear(),a.clear(),S.clear(),_.clear(),l.clear(),b.clear(),G.clear(),q.clear(),Ee.clear(),ge.clear(),_e.clear(),Te.clear(),Y.clear(),Xe.length=0}}};var Uo=["browser.open","browser.snapshot","browser.click","browser.type","browser.select","browser.scroll","browser.back","browser.forward","browser.inspect","browser.capture","browser.resize","browser.close"];var Ss=new Set(Uo);var wo=["none","agent","user"];var gs=new Set(wo);var lr=[["--oc-bg","background"],["--oc-elevated","elevated"],["--oc-fg","foreground"],["--oc-muted","muted"],["--oc-subtle","subtle"],["--oc-border","border"],["--oc-hover","hover"],["--oc-selection","selection"],["--oc-focus","focus"],["--oc-primary","primary"],["--oc-muted-surface","mutedSurface"],["--oc-elevated-fg","elevatedForeground"],["--oc-active","active"],["--oc-selection-fg","selectionForeground"],["--oc-primary-fg","primaryForeground"],["--oc-primary-text","primaryText"],["--oc-success-text","successText"],["--oc-warning-text","warningText"],["--oc-error-text","errorText"],["--oc-info-text","infoText"],["--oc-success","success"],["--oc-warning","warning"],["--oc-error","error"],["--oc-info","info"],["--oc-font","font"],["--oc-mono","mono"],["--oc-radius","radius"],["--surface-background","background"],["--surface-elevated","elevated"],["--surface-foreground","foreground"],["--surface-muted-foreground","muted"],["--surface-subtle","subtle"],["--interactive-border","border"],["--interactive-hover","hover"],["--interactive-selection","selection"],["--interactive-focus-ring","focus"],["--primary","primary"],["--surface-muted","mutedSurface"],["--surface-elevated-foreground","elevatedForeground"],["--interactive-active","active"],["--interactive-selection-foreground","selectionForeground"],["--primary-foreground","primaryForeground"],["--primary-text","primaryText"],["--success-text","successText"],["--warning-text","warningText"],["--error-text","errorText"],["--info-text","infoText"],["--status-success","success"],["--status-warning","warning"],["--status-error","error"],["--status-info","info"],["--font-sans","font"],["--font-mono","mono"],["--radius","radius"]],pr=[["--oc-syntax-keyword","--syntax-keyword","syntaxKeyword"],["--oc-syntax-string","--syntax-string","syntaxString"],["--oc-syntax-number","--syntax-number","syntaxNumber"],["--oc-syntax-function","--syntax-function","syntaxFunction"],["--oc-syntax-type","--syntax-type","syntaxType"],["--oc-syntax-comment","--syntax-comment","syntaxComment"],["--oc-syntax-variable","--syntax-variable","syntaxVariable"],["--oc-syntax-operator","--syntax-operator","syntaxOperator"]],No=(e,r)=>{r.style.colorScheme=e.mode;for(let[s,i]of lr)r.style.setProperty(s,e.tokens[i]);for(let[s,i,a]of pr){let S=e.tokens[a]??"";r.style.setProperty(s,S),r.style.setProperty(i,S)}r.style.setProperty("font-family",e.tokens.font),r.style.setProperty("font-size",e.tokens.fontSize??"0.875rem"),r.style.setProperty("line-height","1.45"),r.style.setProperty("color",e.tokens.foreground)},Ot=(e,r)=>{if(No(e.theme,r),r.dataset)r.dataset.ocSurface=e.surface,r.dataset.ocTheme=e.theme.mode};var dr={"surface-background":"bg","surface-elevated":"elevated","surface-elevated-foreground":"elevated-fg","surface-foreground":"fg","surface-muted-foreground":"muted","surface-muted":"muted-surface","surface-subtle":"subtle","interactive-border":"border","interactive-hover":"hover","interactive-active":"active","interactive-selection":"selection","interactive-selection-foreground":"selection-fg","interactive-focus-ring":"focus",primary:"primary","primary-foreground":"primary-fg","primary-text":"primary-text","success-text":"success-text","warning-text":"warning-text","error-text":"error-text","info-text":"info-text","status-success":"success","status-warning":"warning","status-error":"error","status-info":"info","font-sans":"font","font-mono":"mono",radius:"radius"},v=(e,r)=>`var(--${e}, var(--oc-${dr[e]}, ${r}))`,X=v("surface-background","transparent"),He=v("surface-elevated","transparent"),ne=v("surface-elevated-foreground","inherit"),L=v("surface-foreground","inherit"),A=v("surface-muted-foreground","gray"),Sr=v("surface-muted","transparent"),z=v("interactive-border","currentColor"),w=v("interactive-hover","transparent"),J=v("interactive-active","transparent"),xt=v("interactive-selection","transparent"),Ct=v("interactive-selection-foreground","inherit"),W=v("primary","currentColor"),kt=v("primary-text","inherit"),It=v("error-text","inherit"),Er=v("font-sans","inherit"),Pt=v("font-mono","monospace"),Bo=v("radius","9px"),Gt=`calc(${Bo} - 2px)`,Lo=`calc(${Bo} - 4px)`,O=(e,r,s="transparent")=>`color-mix(in srgb, ${e} ${r}%, ${s})`,Do=`background-image: linear-gradient(${w}, ${w});`,Mt=(e,r="0.5px")=>`box-shadow: inset 0 0 0 ${r} ${e}, var(--oc-sdk-field-lift);`,Ut="border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);",Ho="box-shadow: var(--oc-sdk-lit);",wt=`inset 0 0.5px 0 0 ${O(L,8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`,gr=`
:root {
  --oc-sdk-edge: ${O(L,16)};
  --oc-sdk-field-bg: ${He};
  --oc-sdk-raised-bg: ${X};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${O(L,14)};
  --oc-sdk-field-bg: ${O(X,50,He)};
  --oc-sdk-raised-bg: ${He};
  --oc-sdk-field-lift: ${wt};
  --oc-sdk-raised-lift: ${wt};
  --oc-sdk-lit: ${wt};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`,De=(e)=>{let r=v(`status-${e}`,"currentColor");return`
.oc-sdk[data-tone="${e}"], .oc-sdk [data-tone="${e}"] { --oc-sdk-tone: ${r}; --oc-sdk-tone-text: ${v(`${e}-text`,"inherit")}; }`},n=(e)=>`calc(${e}rem / 14)`,_r=`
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
`,Fo=`${gr}
.oc-sdk { color: ${L}; font-family: ${Er}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${Do} }
.oc-sdk-mono { font-family: ${Pt}; }
.oc-sdk-muted { color: ${A}; }
${De("success")}${De("warning")}${De("error")}${De("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${W}; --oc-sdk-tone-text: ${kt}; }

.oc-sdk-btn { border-radius: ${Gt}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${Lo}; }
.oc-sdk-btn[data-variant="default"] { color: ${kt}; background: ${O(W,10,X)}; border-color: ${O(W,12)}; ${Ho} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${O(W,16,X)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${O(W,22,X)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${Sr}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${J}, ${J}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${ne}; ${Ut} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${J}, ${J}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${w}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${J}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error","red")}; color: ${It}; background: ${O("var(--oc-sdk-tone)",7,X)}; border-color: ${O("var(--oc-sdk-tone)",12)}; ${Ho} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${O("var(--oc-sdk-tone)",9,X)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${O("var(--oc-sdk-tone)",11,X)}; box-shadow: none; }

.oc-sdk-field-note { color: ${A}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${It}; }
.oc-sdk-input { border-radius: ${Gt}; background: var(--oc-sdk-field-bg); color: ${ne}; ${Mt("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${A}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${Mt(O(L,26),"1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${Mt(v("status-error","red"),"1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${Pt}; }

.oc-sdk-search-icon { color: ${A}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${W}; }
.oc-sdk-search-clear { border-radius: ${Lo}; color: ${A}; }
.oc-sdk-search-clear:hover { background: ${w}; color: ${L}; }

.oc-sdk-trigger { border-radius: ${Gt}; background: var(--oc-sdk-raised-bg); color: ${ne}; ${Ut} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${J}, ${J}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${A}; }
.oc-sdk-trigger-chevron { color: ${A}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${ne}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${He}; background-clip: padding-box; color: ${ne}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${w}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${xt}; color: ${Ct}; }
.oc-sdk-option-check { color: ${L}; }
.oc-sdk-option[data-destructive="true"] { color: ${It}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${O(v("status-error","red"),10)}; }
.oc-sdk-option-hint { color: ${A}; }
.oc-sdk-popup-empty { color: ${A}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${z}; border-radius: 4px; color: ${L}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${O(L,60,z)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${z}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${X}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${W}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${Do} }
.oc-sdk-check-desc { color: ${A}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${O(L,4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${A}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${L}; }
.oc-sdk-tab[aria-selected="true"] { color: ${Ct}; background: ${xt}; border-color: ${z}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${ne}; background: var(--oc-sdk-raised-bg); ${Ut} }
.oc-sdk-tab-count { color: ${A}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${O(L,6)}; color: ${A}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${O("var(--oc-sdk-tone)",15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${w}; }
.oc-sdk-row[aria-selected="true"] { background: ${xt}; color: ${Ct}; }
.oc-sdk-row-lead { font-family: ${Pt}; color: ${A}; }
.oc-sdk-row-sub { color: ${A}; }
.oc-sdk-row-meta { color: ${A}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${A}; }

.oc-sdk-empty-body { color: ${A}; }

.oc-sdk-spinner { color: ${A}; }
.oc-sdk-spinner-ring { border-color: ${z}; border-top-color: ${W}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${O("var(--oc-sdk-tone)",10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${A}; }

.oc-sdk-separator { color: ${A}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${O(z,40)}; }

.oc-sdk-progress-label { color: ${A}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${O(L,6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${W}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success","currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text","inherit")}; }

.oc-sdk-text a { color: ${kt}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${O(z,60)}; }
`,I=`
${ze}
${_r}
${Fo}`;var Vo="oc-sdk-ui-style";var P=(e)=>{let r=document.getElementById(Vo);if(r instanceof HTMLStyleElement){if(r.textContent!==e)r.textContent=e;return}Je(document);let s=document.createElement("style");s.id=Vo,s.textContent=e,document.head.appendChild(s)},C=(e,r)=>{let s=document.createElement(e);if(r)s.className=r;return s},K=(e)=>{let r=C("button",e);return r.type="button",r},D=(e,r)=>{let s=r??"";if(e.textContent!==s)e.textContent=s},Q=(e,r,s)=>{if(s===void 0||s===null||s==="")e.removeAttribute(r);else if(e.getAttribute(r)!==s)e.setAttribute(r,s)};var Tr=()=>{let e=document.createElement("span");return e.className="oc-sdk-spinner-ring",e.setAttribute("aria-hidden","true"),e},ie=(e,r)=>{P(I);let s=r,i=K("oc-sdk oc-sdk-btn"),a=Tr(),S=document.createElement("span");i.append(S),e.append(i);let _=()=>{if(i.dataset.variant=s.variant??"default",i.dataset.size=s.size??"default",i.disabled=Boolean(s.disabled)||Boolean(s.loading),i.dataset.loading=s.loading?"true":"false",i.setAttribute("aria-busy",s.loading?"true":"false"),s.loading&&a.parentNode!==i)i.prepend(a);else if(!s.loading&&a.parentNode===i)a.remove();D(S,s.label)},l=()=>{if(s.disabled||s.loading)return;s.onClick()};return i.addEventListener("click",l),_(),{update:(b)=>{s={...s,...b},_()},dispose:()=>{i.removeEventListener("click",l),i.remove()}}};var Nt=(e,r)=>{P(I);let s=r,i=C("label","oc-sdk oc-sdk-field"),a=C("span","oc-sdk-field-label"),S=s.multiline?C("textarea","oc-sdk-input"):C("input","oc-sdk-input"),_=C("span","oc-sdk-field-note");i.append(a,S,_),e.append(i);let l=()=>{if(D(a,s.label),a.hidden=!s.label,S instanceof HTMLInputElement)S.type=s.password?"password":"text";else S.rows=s.rows??3;if(S.value!==s.value)S.value=s.value;S.disabled=Boolean(s.disabled),Q(S,"placeholder",s.placeholder),S.dataset.mono=s.mono?"true":"false";let G=Boolean(s.error);i.dataset.invalid=G?"true":"false",S.setAttribute("aria-invalid",G?"true":"false");let q=s.error??s.helper??"";D(_,q),_.hidden=q===""},b=()=>{s.onChange(S.value)};return S.addEventListener("input",b),l(),{update:(G)=>{s={...s,...G},l()},dispose:()=>{S.removeEventListener("input",b),i.remove()}}};var Lt=At(),Xo=document.querySelector("#root");if(!Xo)throw Error("Missing root");var Wo=!1;Lt.onReady((e)=>{if(Ot(e,document.documentElement),Wo)return;Wo=!0;let r=document.createElement("div");r.style.cssText="display:flex;align-items:center;gap:8px;height:100%;padding:0 8px;box-sizing:border-box;",Xo.append(r);let s="",i=document.createElement("div");i.style.flex="1",r.append(i);let a=Nt(i,{value:s,placeholder:"https://example.com",mono:!0,onChange:(l)=>{s=l,a.update({value:l})}}),S=ie(r,{label:"Go",size:"sm",onClick:()=>{if(!s.trim())return;S.update({loading:!0}),Lt.serviceRequest({method:"POST",path:"/navigate",body:JSON.stringify({url:s.trim()})}).then(()=>_()).finally(()=>S.update({loading:!1}))}}),_=async()=>{try{let l=await Lt.serviceRequest({method:"GET",path:"/state"}),b=JSON.parse(l.body);if(String(b.url)===b.url&&b.url!==s)s=b.url==="about:blank"?"":b.url,a.update({value:s})}catch{}};_(),setInterval(()=>{_()},2000)});})();
