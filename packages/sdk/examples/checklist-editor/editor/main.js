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
`;function rt(e){let o=e.documentElement;if(o.hasAttribute("data-oc-scrollbar-activity"))return;o.setAttribute("data-oc-scrollbar-activity","");let s=new WeakMap;e.addEventListener("scroll",(i)=>{let a=i.target===e?o:i.target;if(!(a instanceof Element))return;if(!a.hasAttribute("data-oc-scrolling"))a.setAttribute("data-oc-scrolling","");let E=s.get(a);if(E!==void 0)clearTimeout(E);s.set(a,setTimeout(()=>{s.delete(a),a.removeAttribute("data-oc-scrolling")},1000))},{capture:!0,passive:!0})}var sr=`(${rt.toString()})(document);`;var st=128,nt=65536;var xe=128;var Ce=65536;var it=8000,at=192000,ct=120000;var no=(e)=>{let o=[],s=0,i=0;return{push:(a)=>{o.push(a),i+=a.length;while(i-s>e&&o.length>1){let E=o.shift();i-=E?.length??0,s=0}},pull:(a)=>{let E=0;while(E<a.length&&o.length>0){let S=o[0],l=Math.min(a.length-E,S.length-s);if(a.set(S.subarray(s,s+l),E),E+=l,s+=l,s>=S.length)o.shift(),i-=S.length,s=0}a.fill(0,E)},clear:()=>{o.length=0,s=0,i=0},get size(){return i-s}}};var uo=/^[a-z][a-z0-9-]{0,39}$/;var io=(e)=>Object(e)===e&&!Array.isArray(e),ut=(e,o)=>Object.keys(e).every((s)=>o.includes(s)),ao=(e)=>String(e)===e&&e.length>=1&&e.length<=60,co=(e)=>String(e)===e&&e.length>=1&&e.length<=80,lo=(e)=>{if(!Array.isArray(e)||e.length>4)return!1;let o=new Set;for(let s of e){if(!io(s)||!uo.test(s.id)||!ao(s.label))return!1;if(s.disabled!==void 0&&s.disabled!==!0&&s.disabled!==!1)return!1;if(o.has(s.id))return!1;if(o.add(s.id),s.kind==="button"){if(!ut(s,["kind","id","label","disabled"]))return!1;continue}if(s.kind!=="select"||!ut(s,["kind","id","label","value","options","disabled"]))return!1;if(!co(s.value)||!Array.isArray(s.options)||s.options.length<1||s.options.length>16)return!1;let i=new Set;for(let a of s.options){if(!io(a)||!ut(a,["value","label"])||!co(a.value)||!ao(a.label)||i.has(a.value))return!1;i.add(a.value)}if(!i.has(s.value))return!1}return!0};var po=["{id}","{segment}","{segments+}"];var $r=new Set(po);var So=["turn-finished","turn-failed","permission-asked","question-asked","turn-started","session-created","session-archived","session-deleted"];var Jr=new Set(So);var ke=20000000,Ie=256;var lt=(e)=>("bytes"in e)?e.bytes.byteLength:e.content.length,Eo=(e,o)=>{if(e.path!==o.path||e.readOnly!==o.readOnly)return!1;if(e.encoding==="text"||o.encoding==="text")return e.encoding==="text"&&o.encoding==="text"&&e.content===o.content;if(e.bytes.byteLength!==o.bytes.byteLength)return!1;for(let s=0;s<e.bytes.byteLength;s+=1)if(e.bytes[s]!==o.bytes[s])return!1;return!0},Pe=(e)=>{let o=e,s=e;return{observe:(i)=>{let a=i!==s;return s=i,{edited:a,dirty:i!==o}},markSaved:(i)=>(o=i,s!==i)}};var go=/^[A-Za-z0-9_-]{1,80}$/;var _o=["left","right","top","bottom"];var To=(e,o=0,s={remaining:16000})=>{if(--s.remaining<0||o>=32)return!1;if(e===null)return!0;let i=Array.isArray(e)?e:Object(e)===e?Object.values(e):[];for(let a of i)if(!To(a,o+1,s))return!1;return!0},pt=(e)=>{if(e===null||e===!0||e===!1)return!0;if(Array.isArray(e))return Object.keys(e).every((o)=>/^(0|[1-9]\d*)$/.test(o)&&Number(o)<e.length)&&e.every(pt);if(Object(e)===e){let o=Object.getPrototypeOf(e);return(o===null||o===Object.prototype)&&Object.values(e).every(pt)}return String(e)===e||Number.isFinite(e)},dt=(e)=>{try{if(String(e.id)!==e.id||!go.test(e.id)||!Number.isFinite(e.anchor.x)||Math.abs(e.anchor.x)>1e5||!Number.isFinite(e.anchor.y)||Math.abs(e.anchor.y)>1e5||!Number.isFinite(e.anchor.width)||!Number.isFinite(e.anchor.height)||e.anchor.width<=0||e.anchor.height<=0||e.anchor.width>1e5||e.anchor.height>1e5||!Number.isInteger(e.width)||e.width<160||e.width>640||!Number.isInteger(e.height)||e.height<48||e.height>480||e.side!==void 0&&!_o.includes(e.side)||e.focus!==void 0&&e.focus!==!0&&e.focus!==!1||!To(e.data)||!pt(e.data))return!1;return JSON.stringify(e.data).length<=16000}catch{return!1}};var mo=/^[0-9a-f]{7,64}$/i,Ro=(e)=>mo.test(e),St=255,fo=(e,o,s)=>({openSurface:(i,a)=>e({channel:T,v:m,type:"open-surface",id:o(),payload:a===void 0?{surfaceId:i}:{surfaceId:i,options:a}}),openCommit:(i)=>Ro(i)?e({channel:T,v:m,type:"open-commit",id:o(),payload:{sha:i}}):s("Commit id must be 7 to 64 hex characters."),openWalkthrough:({base:i})=>{let a=i.trim();if(!a||a.length>St)return s(`Base must contain 1 to ${St} characters.`);return e({channel:T,v:m,type:"open-walkthrough",id:o(),payload:{base:a}})}});var gt=2000;var yo=["file","directory","other","missing"],_t=(e)=>Boolean(e&&"sessionId"in e),Tt=(e)=>Boolean(e&&"sent"in e&&!("sessionId"in e));var Ge=500,Me=32000,vo=16000,bo=128,Ao=200,Ue=2000,Oo=16000,xo=80,Co=200,ko=16000;var Io=2000;var mt=20000,we=1024,Ne=2000000;var Le=64000,De=8000,Rt=4000;var ft=960000;var Po=999,Go=1e4,_e=500,Mo=["HOST_UNAVAILABLE","HOST_TIMEOUT","HOST_REJECTED","DISCONNECTED","DISABLED","BAD_PATH","NO_INTEGRATION","NO_SERVICE","SERVICE_FAILED","REQUEST_FAILED","RESPONSE_TOO_LARGE","NO_SESSION","SESSION_BUSY","NOT_GRANTED","NO_DIRECTORY","NOT_FOUND","FILE_TOO_LARGE","DENIED","NO_MODEL","MODEL_FAILED","UNSUPPORTED"],Uo=["stopped","starting","ready","failed"],Er=new Set(Mo),wo=(e)=>Er.has(e),No=(e)=>e&&wo(e)?e:"HOST_REJECTED",ne=(e)=>{if(e===void 0)return!1;if(e===null||e===!0||e===!1)return!0;if(String(e)===e)return!0;if(Number(e)===e)return Number.isFinite(e);if(Array.isArray(e))return e.every(ne);if(Object(e)===e)return Object.values(e).every(ne);return!1},Lo=(e)=>ne(e)&&JSON.stringify(e).length<=ko,ho=(e)=>e?.trim().slice(0,Co)??"",z=(e)=>{let o=e.id.trim().slice(0,bo),s=e.title.trim().slice(0,Ao),i=e.url.trim().slice(0,Ue),a=e.text?.trim().slice(0,Oo),E=e.author?.trim().slice(0,xo),S=e.kind==="pull"?"pull":"issue",l={providerId:e.providerId.trim(),id:o,title:s||o,url:i,kind:S};if(a)l.text=a;if(E)l.author=E;if(S==="pull"){let x=ho(e.branches?.head),G=ho(e.branches?.base);if(x&&G)l.branches={head:x,base:G}}if(Lo(e.data))l.data=e.data;return l},ht=(e)=>{let o=z(e);if(e.projectId)o.projectId=e.projectId;if(e.navigation)o.navigation=e.navigation;if(e.worktree)o.worktree=e.worktree;return o},yt=(e)=>{let o={text:e.text.trim().slice(0,vo)};if(e.send)o.send=!0;return o},vt=(e)=>{if(e===null||!Number.isFinite(e))return null;return Math.min(Po,Math.max(0,Math.round(e)))},bt=(e)=>{if(!Number.isFinite(e))return 0;return Math.min(Go,Math.max(0,Math.ceil(e)))};var ie=(e)=>e.length>0&&e.length<=we&&!e.includes("\x00")&&!e.includes("\\");var He=(e)=>{if(!e.startsWith("/")||e.includes("\x00")||e.includes("\\")||e.includes("://"))return!1;if(e.length>Io)return!1;return!e.split("/").some((s)=>s==="."||s==="..")},gr=new Set(Uo),At=(e)=>Boolean(e&&"status"in e&&gr.has(String(e.status))&&!("body"in e)),Be=(e)=>Boolean(e&&"status"in e&&"body"in e&&Number.isInteger(e.status)),Ot=(e)=>Boolean(e&&"content"in e&&String(e.content)===e.content),xt=(e)=>Boolean(e&&"written"in e&&e.written===!0),Ct=(e)=>Boolean(e&&"entries"in e&&Array.isArray(e.entries)),_r=new Set(yo),kt=(e)=>Boolean(e&&"kind"in e&&"size"in e&&_r.has(String(e.kind))&&Number.isFinite(e.size)),It=(e)=>Boolean(e&&"text"in e&&String(e.text)===e.text&&!("status"in e)),Tr=new Set(["workspace","shells","ready","directory","session","connection","settings","session-lifecycle","item","resolve","action","service-event","status-control-event","popover-closed","file-open","file-snapshot","file-saved","generate-late","microphone-audio","microphone-ended"]),mr=(e)=>Object(e)===e?e:null,Et=(e)=>String(e)===e&&e.length>0,Rr=(e)=>{if(!Et(e.id))return null;if(e.ok===!0){let o={channel:T,v:m,type:"result",id:e.id,ok:!0};if(Object(e.payload)===e.payload)o.payload=e.payload;return o}if(e.ok===!1&&Et(e.error))return{channel:T,v:m,type:"result",id:e.id,ok:!1,error:e.error,code:No(Et(e.code)?e.code:void 0)};return null},Pt=(e)=>{let o=mr(e);if(!o||o.channel!==T||o.v!==m)return null;if(o.type==="result")return Rr(o);if(!Tr.has(String(o.type))||Object(o.payload)!==o.payload)return null;return o};var Do=(e,o,s,i)=>{let a={channel:T,v:m},E=(l)=>l!==void 0&&(!l.trim()||l.length>1024),S=()=>s("UNSUPPORTED","This OpenChamber cannot target a session or remove a link.");return{sessionLink:(l)=>{if(E(l.sessionId))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(l.sessionId!==void 0&&!i())return S();return e({...a,type:"session-link",id:o(),payload:{...z(l),sessionId:l.sessionId}})},sessionUnlink:({url:l,sessionId:x})=>{if(E(x))return s("HOST_REJECTED","Identity must contain 1 to 1024 characters.");if(!i())return S();let G=l.trim().slice(0,Ue);if(!G)return s("BAD_PATH","A link URL is required.");return e({...a,type:"session-unlink",id:o(),payload:{url:G,sessionId:x}})}}};var Ho=(e)=>{if(!e||Object(e)!==e)return!1;let o=e;if(o.kind==="image"){let s=String(o.mime),i=String(o.dataUrl),a=o.background===null?null:String(o.background);return s===o.mime&&s.length>0&&i===o.dataUrl&&i.startsWith("data:")&&(a===null||a===o.background)}if(o.kind==="symbol"){let s=String(o.symbol),i=o.color===null?null:String(o.color);return s===o.symbol&&s.length>0&&(i===null||i===o.color)}return!1};var Bo=(e,o,s,i)=>{let a={channel:T,v:m},E=async(S)=>{if(S.kind!=="projects")s(S.projectId);let l=await e({...a,type:"workspace-read",id:o(),payload:S});if(!l||!("kind"in l)||!("state"in l)||l.kind!==S.kind)return i("Host did not return workspace data.");return l};return{listProjects:async()=>{let S=await E({kind:"projects"});if(S.kind!=="projects")return i("Expected projects.");return S},getProjectIcon:async(S)=>{s(S);let l=await e({...a,type:"project-icon",id:o(),payload:{projectId:S}});if(!Ho(l))return i("Host did not return a project icon.");return l},listWorktrees:async(S)=>{let l=await E({kind:"worktrees",projectId:S});if(l.kind!=="worktrees")return i("Expected worktrees.");return l},listSessions:async(S)=>{let l=await E({kind:"sessions",projectId:S});if(l.kind!=="sessions")return i("Expected sessions.");return l}}};var Fo=(e)=>("key"in e)&&("metaKey"in e)&&("ctrlKey"in e),fr=(e)=>(e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s";class p extends Error{code;constructor(e,o){super(o);this.name="HostRequestError",this.code=e}}var Vo=()=>Promise.reject(new p("BAD_PATH",'Request path must start with "/" and stay on the declared origin.')),Fe=()=>Promise.reject(new p("BAD_PATH",`File path must be 1 to ${we} characters without NUL or backslash.`)),Ve=(e)=>{if(e===void 0)return;if(Object(e)!==e||Array.isArray(e)||e.scope!==void 0&&e.scope!=="instance"&&e.scope!=="device")throw new p("HOST_REJECTED",'Storage scope must be "instance" or "device".');return e.scope==="device"?"device":void 0},_=(e)=>(e.value+=1,`oc-${e.value}`),Gt=(e={})=>{let o=e.target??("window"in globalThis?window:null);if(!o)throw new p("HOST_UNAVAILABLE","No window. connectHost runs in a browser frame.");let s=e.acceptSource??((t)=>t===o.parent),i=e.requestTimeoutMs??mt,a=new Set,E=new Set,S=new Set,l=new Set,x=new Set,G=new Set,ue=new Set,me=new Set,Re=new Set,fe=new Set,he=new Set,ee=new Set,Qe=[],le=null,pe=null,ye=new Set,ve=new Set,de=null,Se=null,Ye=!1,te=new Map,oe=new Map,re=new Map,B=!1,g={value:0},d=null,V=null,Ee=!1,ge=!1,Kt=null,N=null,jt=(t)=>{if(!t)return null;return{sessionId:t.id,phase:t.busy?"started":"completed"}},U=(t)=>{o.parent.postMessage(t,"*")},zt=()=>{if(B||o.parent===o||ee.size===0||d?.features?.lateGenerateResults!==!0)return;U({channel:T,v:m,type:"generate-late-listen"})},h=(t,r)=>{for(let u of t)try{u(r)}catch(c){console.error(c)}},Jt=(t)=>{if(!(t instanceof MessageEvent))return;if(!s(t.source))return;let r=Pt(t.data);if(!r)return;if(r.type==="workspace"){let c=oe.get(r.payload.subscriptionId);if(c)h([c],r.payload.snapshot);return}if(r.type==="shells"){let c=re.get(r.payload.subscriptionId);if(c)h([c],r.payload.snapshot);return}if(r.type==="microphone-audio"){N?.queue.push(r.payload.samples);return}if(r.type==="microphone-ended"){let c=N;if(!c)return;N=null,c.release(),h(c.endedListeners,r.payload.reason);return}if(r.type==="ready"){if(d=r.payload,V=jt(r.payload.session),h(a,r.payload),h(E,r.payload.directory),h(S,r.payload.session),V)h(l,V);if(h(x,r.payload.connection),h(G,r.payload.settings),h(ue,r.payload.item),r.payload.block)h(me,r.payload.block);zt();return}if(r.type==="service-event"){h(Re,r.payload);return}if(r.type==="generate-late"){if(ee.size===0)Qe.push(r.payload);else h(ee,r.payload);return}if(r.type==="directory"){if(d)d={...d,directory:r.payload.directory};h(E,r.payload.directory);return}if(r.type==="session"){if(d)d={...d,session:r.payload.session};if(!r.payload.session)V=null;else if(V?.sessionId!==r.payload.session.id)V=jt(r.payload.session);h(S,r.payload.session);return}if(r.type==="session-lifecycle"){V=r.payload,h(l,r.payload);return}if(r.type==="connection"){if(d)d={...d,connection:r.payload.connection};h(x,r.payload.connection);return}if(r.type==="settings"){if(d)d={...d,settings:r.payload.settings};h(G,r.payload.settings);return}if(r.type==="item"){if(d)d={...d,item:r.payload.item};h(ue,r.payload.item);let c=t.ports[0];c?.postMessage(null),c?.close();return}if(r.type==="status-control-event"){h(fe,r.payload);return}if(r.type==="popover-closed"){h(he,r.payload);return}if(r.type==="action"){let c=(f)=>{if(!B)U({channel:T,v:m,type:"action-result",id:r.id,payload:f})},R=pe;if(!R){c({ok:!1,error:"This extension does not handle background actions."});return}Promise.resolve().then(()=>R(r.payload)).then(()=>c({ok:!0}),(f)=>{let y=(f instanceof Error?f.message:String(f)).trim();c({ok:!1,error:(y||"Action failed.").slice(0,_e)})});return}if(r.type==="file-open"){let c=r.payload;if(Se&&Eo(Se,c))return;Se=c,h(ye,r.payload);return}if(r.type==="file-saved"){h(ve,r.payload.version);return}if(r.type==="file-snapshot"){let c=(y)=>{if(!B)U({channel:T,v:m,type:"file-snapshot-result",id:r.id,payload:y})},R=(y)=>c({error:(y.trim()||"Could not read the edited file.").slice(0,_e)}),f=de;if(!f){R("This extension does not edit files.");return}Promise.resolve().then(()=>f(r.payload.purpose)).then((y)=>{if(lt(y)>ke){R(`The file is over ${ke} ${"bytes"in y?"bytes":"characters"}.`);return}if(y.version.length>Ie){R(`The snapshot version is over ${Ie} characters.`);return}c({snapshot:"bytes"in y?{bytes:y.bytes,version:y.version}:{content:y.content,version:y.version}})},(y)=>R(y instanceof Error?y.message:String(y)));return}if(r.type==="resolve"){let c=(f)=>{U({channel:T,v:m,type:"resolve-result",id:r.id,payload:f})},R=le;if(!R){c({error:"This extension does not resolve commands."});return}Promise.resolve().then(()=>R(r.payload)).then((f)=>c({item:f?z(f):null}),(f)=>{let y=(f instanceof Error?f.message:String(f)).trim();c({error:(y||"Command failed.").slice(0,_e)})});return}let u=te.get(r.id);if(!u)return;if(clearTimeout(u.timer),te.delete(r.id),r.ok){u.resolve(r.payload);return}u.reject(new p(r.code,r.error))};o.addEventListener("message",Jt),U({channel:T,v:m,type:"hello"});let M=(t,r=i)=>{if(B||o.parent===o)return Promise.reject(new p("HOST_UNAVAILABLE","No host frame. This page is not in an iframe."));return new Promise((u,c)=>{let R=setTimeout(()=>{te.delete(t.id),c(new p("HOST_TIMEOUT","Host did not answer in time."))},r);te.set(t.id,{resolve:u,reject:c,timer:R}),U(t)})},C=(t)=>M(t).then(()=>{return}),O={channel:T,v:m},Ze=(t)=>{if(!B&&o.parent!==o)U(t)},Qt=()=>Ze({...O,type:"file-save"}),et=()=>{if(!B&&o.parent!==o)U({...O,type:"microphone-close",id:_(g)})},or=async()=>{if(N)throw new p("HOST_REJECTED","The microphone is already open in this frame.");if(d?.features?.microphone!==!0)throw new p("UNSUPPORTED","This OpenChamber cannot share the microphone with extensions.");let t=globalThis.AudioContext;if(typeof t!=="function")throw new p("UNSUPPORTED","This frame has no Web Audio.");let r=new t;if(r.sampleRate<it||r.sampleRate>at)throw r.close().catch(()=>{return}),new p("UNSUPPORTED",`Audio at ${r.sampleRate} Hz is not supported.`);let u=r.state==="suspended"?r.resume().catch(()=>{return}):void 0,c=no(Math.round(r.sampleRate/4)),R=r.createScriptProcessor(1024,1,1);R.onaudioprocess=(H)=>c.pull(H.outputBuffer.getChannelData(0));let f=r.createMediaStreamDestination();R.connect(f);let y=new Set,se={queue:c,endedListeners:y,release:()=>{R.onaudioprocess=null,R.disconnect(),c.clear();for(let H of f.stream.getTracks())H.stop();r.close().catch(()=>{return})}};N=se;try{let H=await M({...O,type:"microphone-open",id:_(g),payload:{sampleRate:r.sampleRate}},ct);if(!H||!("opened"in H)||H.opened!==!0)throw new p("HOST_REJECTED","Host did not open the microphone.");if(await u,N!==se)throw new p("DISCONNECTED","The microphone closed while it was opening.")}catch(H){if(N===se)N=null;throw se.release(),et(),H}return{stream:f.stream,close:()=>{if(N!==se)return;N=null,se.release(),et()},onEnded:(H)=>(y.add(H),()=>{y.delete(H)})}},Yt=(t)=>{if(!Fo(t)||!fr(t))return;t.preventDefault(),Qt()},Zt=(t)=>{if(!Fo(t)||t.key!=="Escape"||d?.surface!=="popover"||!d.popover)return;t.preventDefault(),ro(d.popover.id,"escape").catch(()=>{return})},be=()=>{let t=d?.surface==="popover"?d.popover:void 0;if(!t)return;let r=Ee||ge;if(Kt===r)return;Kt=r,so(t.id,r).catch(()=>{return})},Ae=()=>{if(d?.surface!=="popover"||Ee)return;Ee=!0,be()},eo=(t)=>{if(d?.surface!=="popover"||t.relatedTarget!==null||!Ee)return;Ee=!1,be()},to=()=>{if(d?.surface!=="popover"||ge)return;ge=!0,be()},oo=()=>{if(d?.surface!=="popover"||!ge)return;ge=!1,be()},F=(t,r=1024)=>{if(!t.trim()||t.length>r)throw new p("HOST_REJECTED",`Identity must contain 1 to ${r} characters.`)},tt=async(t,r)=>{if(t.kind!=="projects")F(t.projectId);let u=_(g);oe.set(u,r);try{await C({...O,type:"workspace-subscribe",id:_(g),payload:{subscriptionId:u,query:t}})}catch(c){if(oe.delete(u),!B)U({...O,type:"workspace-unsubscribe",id:_(g),payload:{subscriptionId:u}});throw c}return()=>{if(!oe.delete(u)||B)return;U({...O,type:"workspace-unsubscribe",id:_(g),payload:{subscriptionId:u}})}},rr=async(t,r)=>{if(t.kind==="session")F(t.sessionId);if(t.kind==="project")F(t.projectId);let u=_(g);re.set(u,r);try{await C({...O,type:"shells-subscribe",id:_(g),payload:{subscriptionId:u,scope:t}})}catch(c){if(re.delete(u),!B)U({...O,type:"shells-unsubscribe",id:_(g),payload:{subscriptionId:u}});throw c}return()=>{if(!re.delete(u)||B)return;U({...O,type:"shells-unsubscribe",id:_(g),payload:{subscriptionId:u}})}},Oe=async(t)=>{if("key"in t&&(t.key.length===0||t.key.length>st))throw new p("HOST_REJECTED","Storage key must contain 1 to 128 characters.");if(t.op==="set"&&!ne(t.value))throw new p("HOST_REJECTED","Storage values must be JSON.");if(t.op==="set"&&new TextEncoder().encode(JSON.stringify(t.value)).length>nt)throw new p("HOST_REJECTED","Storage value exceeds 64 KiB.");if(t.scope==="device"&&d?.features?.deviceStorage!==!0)throw new p("UNSUPPORTED","This host does not support device storage.");let r=await M({...O,type:"storage",id:_(g),payload:t});if(!r||!("storage"in r)||r.op!==t.op)throw new p("HOST_REJECTED","Host did not return storage data.");return r},ro=(t,r)=>d?.features?.popovers!==!0&&!(d?.surface==="popover"&&d.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):C({...O,type:"popover-close",id:_(g),payload:r?{id:t,reason:r}:{id:t}}),so=(t,r)=>d?.features?.popovers!==!0&&!(d?.surface==="popover"&&d.popover?.id===t)?Promise.reject(new p("UNSUPPORTED","This host does not support popovers.")):C({...O,type:"popover-anchor",id:_(g),payload:{id:t,active:r}});return o.addEventListener("keydown",Zt,!0),o.addEventListener("pointerover",Ae),o.addEventListener("pointermove",Ae),o.addEventListener("pointerout",eo),o.addEventListener("focus",to),o.addEventListener("blur",oo),{onAction:(t)=>(pe=t,()=>{if(pe===t)pe=null}),...Bo(M,()=>_(g),F,(t)=>Promise.reject(new p("HOST_REJECTED",t))),onProjects:(t)=>tt({kind:"projects"},(r)=>{if(r.kind==="projects")t(r)}),onWorktrees:(t,r)=>tt({kind:"worktrees",projectId:t},(u)=>{if(u.kind==="worktrees")r(u)}),onSessions:(t,r)=>tt({kind:"sessions",projectId:t},(u)=>{if(u.kind==="sessions")r(u)}),onRunningShells:(t,r)=>rr(t,r),readShellOutput:async(t,r)=>{F(t,xe);let u=r?.cursor;if(u!==void 0&&(!Number.isInteger(u)||u<0))throw new p("HOST_REJECTED","Shell output cursor must be a non-negative integer.");let c=r?.tailBytes;if(c!==void 0&&(!Number.isInteger(c)||c<1||c>Ce))throw new p("HOST_REJECTED",`Shell output tailBytes must be an integer between 1 and ${Ce}.`);let f=await M({...O,type:"shell-output",id:_(g),payload:{shellId:t,cursor:u,tailBytes:c}});if(!f||typeof f.output!=="string"||!Number.isFinite(f.cursor))throw new p("HOST_REJECTED","Host did not return shell output.");return f},stopShell:async(t)=>{if(F(t,xe),(await M({...O,type:"shell-stop",id:_(g),payload:{shellId:t}}))?.stopped!==!0)throw new p("HOST_REJECTED","Host did not stop the shell.");return{stopped:!0}},openSession:async(t,r)=>{F(t),await C({...O,type:"open-session",id:_(g),payload:{sessionId:t,messageId:r?.messageId}})},storage:{get:async(t,r)=>{let u=Ve(r),c={op:"get",key:t};if(u)c.scope=u;let R=await Oe(c);return R.op==="get"&&R.found?R.value:void 0},set:async(t,r,u)=>{let c=Ve(u),R={op:"set",key:t,value:r};if(c)R.scope=c;await Oe(R)},delete:async(t,r)=>{let u=Ve(r),c={op:"delete",key:t};if(u)c.scope=u;await Oe(c)},keys:async(t)=>{let r=Ve(t),u={op:"keys"};if(r)u.scope=r;let c=await Oe(u);if(c.op!=="keys")throw new p("HOST_REJECTED","Expected storage keys.");return c.keys}},onReady:(t)=>{if(a.add(t),d)t(d);return()=>{a.delete(t)}},onDirectory:(t)=>{if(E.add(t),d)t(d.directory);return()=>{E.delete(t)}},onSession:(t)=>{if(S.add(t),d)t(d.session);return()=>{S.delete(t)}},onSessionLifecycle:(t)=>{if(l.add(t),V)t(V);return()=>{l.delete(t)}},onConnection:(t)=>{if(x.add(t),d)t(d.connection);return()=>{x.delete(t)}},onSettings:(t)=>{if(G.add(t),d)t(d.settings);return()=>{G.delete(t)}},onItem:(t)=>{if(ue.add(t),d)t(d.item);return()=>{ue.delete(t)}},onBlock:(t)=>{if(me.add(t),d?.block)t(d.block);return()=>{me.delete(t)}},onServiceEvent:(t)=>(Re.add(t),()=>{Re.delete(t)}),onStatusControl:(t)=>(fe.add(t),()=>{fe.delete(t)}),onPopoverClosed:(t)=>(he.add(t),()=>{he.delete(t)}),setStatusControls:(t)=>{if(d?.features?.statusControls!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support status controls."));if(!lo(t))return Promise.reject(new p("HOST_REJECTED","Status controls must have unique bounded ids and valid selected options."));return C({...O,type:"status-controls",id:_(g),payload:{controls:t}})},openPopover:(t)=>{if(d?.features?.popovers!==!0)return Promise.reject(new p("UNSUPPORTED","This host does not support popovers."));if(!dt(t))return Promise.reject(new p("HOST_REJECTED","Popover requests need bounded geometry and JSON data."));return C({...O,type:"popover-open",id:_(g),payload:t})},closePopover:ro,setPopoverAnchorActive:so,onResolve:(t)=>(le=t,()=>{if(le===t)le=null}),toast:(t)=>{let r=t.message.trim();if(!r||r.length>Ge)return Promise.reject(new p("HOST_REJECTED",`Toast message must contain 1 to ${Ge} characters.`));if(t.copy&&t.copy!==!0&&(!t.copy.text.length||t.copy.text.length>Me))return Promise.reject(new p("HOST_REJECTED",`Toast copy text must contain 1 to ${Me} characters.`));return C({channel:T,v:m,type:"toast",id:_(g),payload:{...t,message:r}})},openUrl:(t)=>C({channel:T,v:m,type:"open-url",id:_(g),payload:{url:t}}),...fo(C,()=>_(g),(t)=>Promise.reject(new p("HOST_REJECTED",t))),answerBlock:(t)=>C({channel:T,v:m,type:"block-answer",id:_(g),payload:{text:t.trim().slice(0,gt)}}),writeClipboard:(t)=>C({channel:T,v:m,type:"clipboard-write",id:_(g),payload:{text:t}}),compose:(t)=>C({channel:T,v:m,type:"compose",id:_(g),payload:t}),attach:(t)=>C({channel:T,v:m,type:"attach",id:_(g),payload:z(t)}),startSession:async(t)=>{if(t.projectId!==void 0)F(t.projectId);let r=t.worktree;if(r&&r!==!0)if(r.kind==="existing")F(r.directory);else{if(r.name!==void 0)F(r.name,200);if(r.baseBranch!==void 0)F(r.baseBranch,200)}let u=await M({channel:T,v:m,type:"start-session",id:_(g),payload:ht(t)},e.requestTimeoutMs??180000);if(!_t(u))throw new p("HOST_REJECTED","Host did not return a session.");return u},prompt:(t)=>M({channel:T,v:m,type:"prompt",id:_(g),payload:yt(t)}).then((r)=>{if(!Tt(r))throw new p("HOST_REJECTED","Host did not return a prompt result.");return r}),...Do(C,()=>_(g),(t,r)=>Promise.reject(new p(t,r)),()=>d?.features?.sessionLinks===!0),close:()=>C({channel:T,v:m,type:"close",id:_(g)}),oauthStart:()=>C({channel:T,v:m,type:"oauth-start",id:_(g)}),oauthDisconnect:()=>C({channel:T,v:m,type:"oauth-disconnect",id:_(g)}),request:(t)=>(He(t.path)?M({channel:T,v:m,type:"request",id:_(g),payload:t}):Vo()).then((r)=>{if(!Be(r))throw new p("HOST_REJECTED","Host request result was empty.");return r}),serviceRequest:(t)=>(He(t.path)?M({channel:T,v:m,type:"service-request",id:_(g),payload:t}):Vo()).then((r)=>{if(!Be(r))throw new p("HOST_REJECTED","Host service request result was empty.");return r}),serviceStatus:()=>M({channel:T,v:m,type:"service-status",id:_(g)}).then((t)=>{if(!At(t))throw new p("HOST_REJECTED","Host did not return service status.");return t}),readFile:(t)=>(ie(t)?M({channel:T,v:m,type:"file-read",id:_(g),payload:{path:t}}):Fe()).then((r)=>{if(!Ot(r))throw new p("HOST_REJECTED","Host did not return file content.");return r}),writeFile:(t,r)=>{if(!ie(t))return Fe();if(r.length>Ne)return Promise.reject(new p("FILE_TOO_LARGE",`Content is over ${Ne} characters.`));return M({channel:T,v:m,type:"file-write",id:_(g),payload:{path:t,content:r}}).then((u)=>{if(!xt(u))throw new p("HOST_REJECTED","Host did not confirm the write.");return u})},listDir:(t)=>(ie(t)?M({channel:T,v:m,type:"file-list",id:_(g),payload:{path:t}}):Fe()).then((r)=>{if(!Ct(r))throw new p("HOST_REJECTED","Host did not return directory entries.");return r}),stat:(t)=>(ie(t)?M({channel:T,v:m,type:"file-stat",id:_(g),payload:{path:t}}):Fe()).then((r)=>{if(!kt(r))throw new p("HOST_REJECTED","Host did not return file status.");return r}),generate:(t)=>{let r=t.prompt.trim(),u=t.system?.trim();if(r.length===0||r.length>Le)return Promise.reject(new p("HOST_REJECTED",`Prompt must be 1 to ${Le} characters.`));if(u!==void 0&&(u.length===0||u.length>De))return Promise.reject(new p("HOST_REJECTED",`System prompt must be 1 to ${De} characters.`));let c=t.maxOutputTokens===void 0?void 0:Math.min(Rt,Math.max(1,Math.floor(t.maxOutputTokens)));if(c!==void 0&&!Number.isFinite(c))return Promise.reject(new p("HOST_REJECTED","maxOutputTokens must be a number."));let R={prompt:r};if(u!==void 0)R.system=u;if(c!==void 0)R.maxOutputTokens=c;return M({channel:T,v:m,type:"generate",id:_(g),payload:R},e.requestTimeoutMs??ft).then((f)=>{if(!It(f))throw new p("HOST_REJECTED","Host did not return generated text.");return f})},onLateGenerateResult:(t)=>{ee.add(t);for(let r of Qe.splice(0))h([t],r);return zt(),()=>{ee.delete(t)}},openMicrophone:or,setBadge:(t)=>C({channel:T,v:m,type:"badge",id:_(g),payload:{count:vt(t)}}),setHeight:(t)=>C({channel:T,v:m,type:"resize",id:_(g),payload:{height:bt(t)}}),onFileOpen:(t)=>{if(ye.add(t),!Ye)Ye=!0,o.addEventListener("keydown",Yt,!0);if(Se)t(Se);return()=>{ye.delete(t)}},onFileSnapshot:(t)=>(de=t,()=>{if(de===t)de=null}),onFileSaved:(t)=>(ve.add(t),()=>{ve.delete(t)}),reportFileChange:(t)=>Ze({...O,type:"file-change",payload:{dirty:t.dirty,edited:t.edited}}),requestFileSave:Qt,reportFileUnsupported:()=>Ze({...O,type:"file-unsupported"}),dispose:()=>{for(let t of oe.keys())U({...O,type:"workspace-unsubscribe",id:_(g),payload:{subscriptionId:t}});oe.clear();for(let t of re.keys())U({...O,type:"shells-unsubscribe",id:_(g),payload:{subscriptionId:t}});if(re.clear(),N)et(),N.release(),N=null;if(B=!0,le=null,pe=null,de=null,ye.clear(),ve.clear(),Ye)o.removeEventListener("keydown",Yt,!0);o.removeEventListener("message",Jt),o.removeEventListener("keydown",Zt,!0),o.removeEventListener("pointerover",Ae),o.removeEventListener("pointermove",Ae),o.removeEventListener("pointerout",eo),o.removeEventListener("focus",to),o.removeEventListener("blur",oo);for(let t of te.values())clearTimeout(t.timer),t.reject(new p("HOST_UNAVAILABLE","Host client was disposed."));te.clear(),a.clear(),E.clear(),S.clear(),l.clear(),x.clear(),G.clear(),ue.clear(),me.clear(),Re.clear(),fe.clear(),he.clear(),ee.clear(),Qe.length=0}}};var Wo=["browser.open","browser.snapshot","browser.click","browser.type","browser.select","browser.scroll","browser.back","browser.forward","browser.inspect","browser.capture","browser.resize","browser.close"];var As=new Set(Wo);var Xo=["none","agent","user"];var xs=new Set(Xo);var hr=[["--oc-bg","background"],["--oc-elevated","elevated"],["--oc-fg","foreground"],["--oc-muted","muted"],["--oc-subtle","subtle"],["--oc-border","border"],["--oc-hover","hover"],["--oc-selection","selection"],["--oc-focus","focus"],["--oc-primary","primary"],["--oc-muted-surface","mutedSurface"],["--oc-elevated-fg","elevatedForeground"],["--oc-active","active"],["--oc-selection-fg","selectionForeground"],["--oc-primary-fg","primaryForeground"],["--oc-primary-text","primaryText"],["--oc-success-text","successText"],["--oc-warning-text","warningText"],["--oc-error-text","errorText"],["--oc-info-text","infoText"],["--oc-success","success"],["--oc-warning","warning"],["--oc-error","error"],["--oc-info","info"],["--oc-font","font"],["--oc-mono","mono"],["--oc-radius","radius"],["--surface-background","background"],["--surface-elevated","elevated"],["--surface-foreground","foreground"],["--surface-muted-foreground","muted"],["--surface-subtle","subtle"],["--interactive-border","border"],["--interactive-hover","hover"],["--interactive-selection","selection"],["--interactive-focus-ring","focus"],["--primary","primary"],["--surface-muted","mutedSurface"],["--surface-elevated-foreground","elevatedForeground"],["--interactive-active","active"],["--interactive-selection-foreground","selectionForeground"],["--primary-foreground","primaryForeground"],["--primary-text","primaryText"],["--success-text","successText"],["--warning-text","warningText"],["--error-text","errorText"],["--info-text","infoText"],["--status-success","success"],["--status-warning","warning"],["--status-error","error"],["--status-info","info"],["--font-sans","font"],["--font-mono","mono"],["--radius","radius"]],yr=[["--oc-syntax-keyword","--syntax-keyword","syntaxKeyword"],["--oc-syntax-string","--syntax-string","syntaxString"],["--oc-syntax-number","--syntax-number","syntaxNumber"],["--oc-syntax-function","--syntax-function","syntaxFunction"],["--oc-syntax-type","--syntax-type","syntaxType"],["--oc-syntax-comment","--syntax-comment","syntaxComment"],["--oc-syntax-variable","--syntax-variable","syntaxVariable"],["--oc-syntax-operator","--syntax-operator","syntaxOperator"]],$o=(e,o)=>{o.style.colorScheme=e.mode;for(let[s,i]of hr)o.style.setProperty(s,e.tokens[i]);for(let[s,i,a]of yr){let E=e.tokens[a]??"";o.style.setProperty(s,E),o.style.setProperty(i,E)}o.style.setProperty("font-family",e.tokens.font),o.style.setProperty("font-size",e.tokens.fontSize??"0.875rem"),o.style.setProperty("line-height","1.45"),o.style.setProperty("color",e.tokens.foreground)},Mt=(e,o)=>{if($o(e.theme,o),o.dataset)o.dataset.ocSurface=e.surface,o.dataset.ocTheme=e.theme.mode};var vr={"surface-background":"bg","surface-elevated":"elevated","surface-elevated-foreground":"elevated-fg","surface-foreground":"fg","surface-muted-foreground":"muted","surface-muted":"muted-surface","surface-subtle":"subtle","interactive-border":"border","interactive-hover":"hover","interactive-active":"active","interactive-selection":"selection","interactive-selection-foreground":"selection-fg","interactive-focus-ring":"focus",primary:"primary","primary-foreground":"primary-fg","primary-text":"primary-text","success-text":"success-text","warning-text":"warning-text","error-text":"error-text","info-text":"info-text","status-success":"success","status-warning":"warning","status-error":"error","status-info":"info","font-sans":"font","font-mono":"mono",radius:"radius"},v=(e,o)=>`var(--${e}, var(--oc-${vr[e]}, ${o}))`,X=v("surface-background","transparent"),Xe=v("surface-elevated","transparent"),ae=v("surface-elevated-foreground","inherit"),L=v("surface-foreground","inherit"),b=v("surface-muted-foreground","gray"),br=v("surface-muted","transparent"),J=v("interactive-border","currentColor"),w=v("interactive-hover","transparent"),Q=v("interactive-active","transparent"),Ut=v("interactive-selection","transparent"),wt=v("interactive-selection-foreground","inherit"),W=v("primary","currentColor"),Nt=v("primary-text","inherit"),Lt=v("error-text","inherit"),Ar=v("font-sans","inherit"),Dt=v("font-mono","monospace"),zo=v("radius","9px"),Ht=`calc(${zo} - 2px)`,qo=`calc(${zo} - 4px)`,A=(e,o,s="transparent")=>`color-mix(in srgb, ${e} ${o}%, ${s})`,Ko=`background-image: linear-gradient(${w}, ${w});`,Bt=(e,o="0.5px")=>`box-shadow: inset 0 0 0 ${o} ${e}, var(--oc-sdk-field-lift);`,Ft="border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);",jo="box-shadow: var(--oc-sdk-lit);",Vt=`inset 0 0.5px 0 0 ${A(L,8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`,Or=`
:root {
  --oc-sdk-edge: ${A(L,16)};
  --oc-sdk-field-bg: ${Xe};
  --oc-sdk-raised-bg: ${X};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${A(L,14)};
  --oc-sdk-field-bg: ${A(X,50,Xe)};
  --oc-sdk-raised-bg: ${Xe};
  --oc-sdk-field-lift: ${Vt};
  --oc-sdk-raised-lift: ${Vt};
  --oc-sdk-lit: ${Vt};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`,We=(e)=>{let o=v(`status-${e}`,"currentColor");return`
.oc-sdk[data-tone="${e}"], .oc-sdk [data-tone="${e}"] { --oc-sdk-tone: ${o}; --oc-sdk-tone-text: ${v(`${e}-text`,"inherit")}; }`},n=(e)=>`calc(${e}rem / 14)`,xr=`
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
`,Jo=`${Or}
.oc-sdk { color: ${L}; font-family: ${Ar}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${Ko} }
.oc-sdk-mono { font-family: ${Dt}; }
.oc-sdk-muted { color: ${b}; }
${We("success")}${We("warning")}${We("error")}${We("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${W}; --oc-sdk-tone-text: ${Nt}; }

.oc-sdk-btn { border-radius: ${Ht}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${qo}; }
.oc-sdk-btn[data-variant="default"] { color: ${Nt}; background: ${A(W,10,X)}; border-color: ${A(W,12)}; ${jo} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${A(W,16,X)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${A(W,22,X)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${br}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${Q}, ${Q}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${ae}; ${Ft} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${Q}, ${Q}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${w}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${Q}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error","red")}; color: ${Lt}; background: ${A("var(--oc-sdk-tone)",7,X)}; border-color: ${A("var(--oc-sdk-tone)",12)}; ${jo} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${A("var(--oc-sdk-tone)",9,X)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${A("var(--oc-sdk-tone)",11,X)}; box-shadow: none; }

.oc-sdk-field-note { color: ${b}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${Lt}; }
.oc-sdk-input { border-radius: ${Ht}; background: var(--oc-sdk-field-bg); color: ${ae}; ${Bt("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${b}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${Bt(A(L,26),"1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${Bt(v("status-error","red"),"1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${Dt}; }

.oc-sdk-search-icon { color: ${b}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${W}; }
.oc-sdk-search-clear { border-radius: ${qo}; color: ${b}; }
.oc-sdk-search-clear:hover { background: ${w}; color: ${L}; }

.oc-sdk-trigger { border-radius: ${Ht}; background: var(--oc-sdk-raised-bg); color: ${ae}; ${Ft} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${w}, ${w}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${Q}, ${Q}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${b}; }
.oc-sdk-trigger-chevron { color: ${b}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${ae}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${Xe}; background-clip: padding-box; color: ${ae}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${w}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${Ut}; color: ${wt}; }
.oc-sdk-option-check { color: ${L}; }
.oc-sdk-option[data-destructive="true"] { color: ${Lt}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${A(v("status-error","red"),10)}; }
.oc-sdk-option-hint { color: ${b}; }
.oc-sdk-popup-empty { color: ${b}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${J}; border-radius: 4px; color: ${L}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${A(L,60,J)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${J}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${X}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${W}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${Ko} }
.oc-sdk-check-desc { color: ${b}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${A(L,4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${b}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${L}; }
.oc-sdk-tab[aria-selected="true"] { color: ${wt}; background: ${Ut}; border-color: ${J}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${ae}; background: var(--oc-sdk-raised-bg); ${Ft} }
.oc-sdk-tab-count { color: ${b}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${A(L,6)}; color: ${b}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${A("var(--oc-sdk-tone)",15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${w}; }
.oc-sdk-row[aria-selected="true"] { background: ${Ut}; color: ${wt}; }
.oc-sdk-row-lead { font-family: ${Dt}; color: ${b}; }
.oc-sdk-row-sub { color: ${b}; }
.oc-sdk-row-meta { color: ${b}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${b}; }

.oc-sdk-empty-body { color: ${b}; }

.oc-sdk-spinner { color: ${b}; }
.oc-sdk-spinner-ring { border-color: ${J}; border-top-color: ${W}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${A("var(--oc-sdk-tone)",10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${b}; }

.oc-sdk-separator { color: ${b}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${A(J,40)}; }

.oc-sdk-progress-label { color: ${b}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${A(L,6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${W}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success","currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text","inherit")}; }

.oc-sdk-text a { color: ${Nt}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${A(J,60)}; }
`,I=`
${ot}
${xr}
${Jo}`;var Qo="oc-sdk-ui-style";var P=(e)=>{let o=document.getElementById(Qo);if(o instanceof HTMLStyleElement){if(o.textContent!==e)o.textContent=e;return}rt(document);let s=document.createElement("style");s.id=Qo,s.textContent=e,document.head.appendChild(s)},k=(e,o)=>{let s=document.createElement(e);if(o)s.className=o;return s},q=(e)=>{let o=k("button",e);return o.type="button",o},D=(e,o)=>{let s=o??"";if(e.textContent!==s)e.textContent=s};var Cr=()=>{let e=document.createElement("span");return e.className="oc-sdk-spinner-ring",e.setAttribute("aria-hidden","true"),e},K=(e,o)=>{P(I);let s=o,i=q("oc-sdk oc-sdk-btn"),a=Cr(),E=document.createElement("span");i.append(E),e.append(i);let S=()=>{if(i.dataset.variant=s.variant??"default",i.dataset.size=s.size??"default",i.disabled=Boolean(s.disabled)||Boolean(s.loading),i.dataset.loading=s.loading?"true":"false",i.setAttribute("aria-busy",s.loading?"true":"false"),s.loading&&a.parentNode!==i)i.prepend(a);else if(!s.loading&&a.parentNode===i)a.remove();D(E,s.label)},l=()=>{if(s.disabled||s.loading)return;s.onClick()};return i.addEventListener("click",l),S(),{update:(x)=>{s={...s,...x},S()},dispose:()=>{i.removeEventListener("click",l),i.remove()}}};var Wt=(e,o)=>{P(I);let s=o,i=k("div","oc-sdk oc-sdk-empty"),a=k("h2","oc-sdk-empty-title"),E=k("p","oc-sdk-empty-body"),S=k("div","oc-sdk-empty-action");i.append(a,E,S),e.append(i);let l=null,x=()=>{if(D(a,s.title),D(E,s.body),E.hidden=!s.body,S.hidden=!s.action,!s.action){l?.dispose(),l=null;return}let G={label:s.action.label,onClick:s.action.onClick};if(l)l.update(G);else l=K(S,{...G,variant:"outline",size:"sm"})};return x(),{update:(G)=>{s={...s,...G},x()},dispose:()=>{l?.dispose(),l=null,i.remove()}}};var Mr=/^(\s*[-*+] )\[( |x|X)\] ?(.*)$/,Yo=(e)=>e.split(`
`).map((o)=>{let s=Mr.exec(o);return s?{kind:"item",prefix:s[1]??"- ",done:s[2]!==" ",text:s[3]??""}:{kind:"text",text:o}}),Zo=(e)=>e.map((o)=>o.kind==="text"?o.text:`${o.prefix}[${o.done?"x":" "}] ${o.text}`).join(`
`),ze=(e)=>{let o=2166136261;for(let s=0;s<e.length;s+=1)o^=e.charCodeAt(s),o=Math.imul(o,16777619);return`${e.length}:${(o>>>0).toString(16)}`},er=(e,o)=>{let s=-1,i="- ";e.forEach((l,x)=>{if(l.kind!=="item")return;s=x,i=l.prefix});let a={kind:"item",prefix:i,done:!1,text:o};if(s>=0)return[...e.slice(0,s+1),a,...e.slice(s+1)];return[...e.at(-1)?.kind==="text"&&e.at(-1)?.text===""?e.slice(0,-1):[...e],a,{kind:"text",text:""}]};var Z=Gt(),Y=document.querySelector("#root");if(!Y)throw Error("Missing root");var tr=document.createElement("style");tr.textContent=`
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
`;document.head.append(tr);Z.onReady((e)=>Mt(e,document.documentElement));var j=[],ce=!1,$t=Pe(null),qt=()=>Zo(j),Je=()=>{Z.reportFileChange($t.observe(ze(qt())))},Xt=()=>{if(Y.replaceChildren(),!j.some((o)=>o.kind==="item")&&ce){Wt(Y,{title:"No items",body:"This checklist is empty."});return}if(j.forEach((o,s)=>{if(o.kind==="text"){let S=document.createElement("p");S.className="note",S.textContent=o.text,Y.append(S);return}let i=document.createElement("div");i.className=o.done?"item done":"item";let a=document.createElement("input");a.type="checkbox",a.checked=o.done,a.disabled=ce,a.addEventListener("change",()=>{o.done=a.checked,i.className=o.done?"item done":"item",Je()});let E=document.createElement("input");if(E.type="text",E.value=o.text,E.readOnly=ce,E.setAttribute("aria-label","Item"),E.addEventListener("input",()=>{o.text=E.value,Je()}),i.append(a,E),!ce){let S=document.createElement("span");S.className="remove",K(S,{label:"Remove",variant:"ghost",size:"xs",onClick:()=>{j=j.filter((l,x)=>x!==s),Je(),Xt()}}),i.append(S)}Y.append(i)}),ce)return;let e=document.createElement("div");e.className="actions",K(e,{label:"Add item",variant:"secondary",size:"sm",onClick:()=>{j=er(j,""),Je(),Xt();let o=Y.querySelectorAll('.item input[type="text"]');o.item(o.length-1)?.focus()}}),Y.append(e)};Z.onFileOpen((e)=>{if(e.encoding!=="text"){Z.reportFileUnsupported();return}j=Yo(e.content),ce=e.readOnly,$t=Pe(ze(qt())),Xt()});Z.onFileSnapshot(()=>{let e=qt();return{content:e,version:ze(e)}});Z.onFileSaved((e)=>{Z.reportFileChange({dirty:$t.markSaved(e),edited:!1})});})();
