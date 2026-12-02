/** Server-rendered hosted play screen for the Agent API (no framework, no external assets). */

const STRINGS = {
  ko: { title: "롤플레이", send: "보내기", end: "대화 종료", placeholder: "메시지를 입력하세요", loading: "연결 중...", ended: "대화가 종료되었습니다. 결과를 정리하는 중입니다.", you: "나", failed: "처리하지 못했습니다. 다시 시도해 주세요.", mic: "음성 대화", micOff: "음성 끄기", micBusy: "음성 연결 중...", micListening: "듣고 있습니다", micDenied: "마이크를 사용할 수 없습니다. 브라우저와 임베드 설정의 마이크 권한을 확인해 주세요.", voiceError: "음성 연결에 실패했습니다.", voiceEnded: "음성 연결이 종료되었습니다.", avatar: "라이브 아바타 시작", avatarOff: "아바타 끄기", avatarConfirm: "라이브 아바타는 별도 유료 연결입니다. 시작할까요?", avatarBusy: "아바타 연결 중...", avatarFailed: "아바타를 연결하지 못했습니다. 음성 대화는 계속할 수 있습니다.", avatarFallback: "아바타 연결이 종료되어 음성 대화로 계속합니다.", invalid: "이 링크는 만료되었거나 이미 사용되었습니다." },
  en: { title: "Role-play", send: "Send", end: "End conversation", placeholder: "Type your message", loading: "Connecting...", ended: "The conversation has ended. Preparing your results.", you: "You", failed: "Something went wrong. Please try again.", mic: "Voice", micOff: "Stop voice", micBusy: "Connecting voice...", micListening: "Listening", micDenied: "Microphone unavailable. Check microphone permission for the browser and embed.", voiceError: "Voice connection failed.", voiceEnded: "Voice connection closed.", avatar: "Start live avatar", avatarOff: "Stop avatar", avatarConfirm: "The live avatar is a separate paid connection. Start it?", avatarBusy: "Connecting avatar...", avatarFailed: "Could not connect the avatar. You can continue with voice.", avatarFallback: "The avatar connection ended. Continuing with voice.", invalid: "This link has expired or was already used." },
} as const;

export function renderPlayErrorPage(nonce: string, language = "ko"): string {
  const t = STRINGS[language as keyof typeof STRINGS] ?? STRINGS.en;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title}</title>
<style nonce="${nonce}">body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;color:#444}</style></head>
<body><p>${t.invalid}</p></body></html>`;
}

export function renderPlayPage(nonce: string, language = "ko"): string {
  const t = STRINGS[language as keyof typeof STRINGS] ?? STRINGS.en;
  const strings = JSON.stringify(t).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t.title}</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f6f7f9;color:#1c1f24;height:100vh;display:flex;flex-direction:column}
header{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#fff;border-bottom:1px solid #e3e6ea}
#who{font-weight:600}#log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:8px}
.m{max-width:80%;padding:8px 12px;border-radius:12px;white-space:pre-wrap;word-break:break-word;line-height:1.45}
.ai{background:#fff;border:1px solid #e3e6ea;align-self:flex-start}.user{background:#2f6fed;color:#fff;align-self:flex-end}.sys{align-self:center;color:#666;font-size:.9em}
form{display:flex;gap:8px;padding:10px;background:#fff;border-top:1px solid #e3e6ea}textarea{flex:1;resize:none;border:1px solid #cfd4da;border-radius:8px;padding:8px;font:inherit}
#stage{display:none;background:#000;max-height:40vh}#stage.on{display:block}#stage video{width:100%;max-height:40vh;object-fit:contain;display:block}
.ai.live{opacity:.75}button.on{background:#d83a3a}header div{display:flex;gap:8px}
button{border:0;border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer;background:#2f6fed;color:#fff}button.sec{background:#e9ecf0;color:#1c1f24}button:disabled{opacity:.5;cursor:default}
</style></head>
<body>
<header><span id="who"></span><div><button id="avatar" class="sec" type="button" hidden>${t.avatar}</button><button id="mic" class="sec" type="button" disabled>${t.mic}</button><button id="end" class="sec" type="button" disabled>${t.end}</button></div></header>
<div id="stage"></div><div id="audioHost" hidden></div>
<div id="log"><div class="m sys" id="status">${t.loading}</div></div>
<form id="form"><textarea id="input" rows="2" maxlength="4000" placeholder="${t.placeholder}" disabled></textarea><button id="send" type="submit" disabled>${t.send}</button></form>
<script nonce="${nonce}">
(function(){
var S=${strings};
var API="/api/v1/agent/play";
var token=decodeURIComponent(location.pathname.split("/").filter(Boolean).pop()||"");
var log=document.getElementById("log"),input=document.getElementById("input"),send=document.getElementById("send"),endBtn=document.getElementById("end"),who=document.getElementById("who"),statusEl=document.getElementById("status");
var micBtn=document.getElementById("mic"),avatarBtn=document.getElementById("avatar"),stage=document.getElementById("stage"),audioHost=document.getElementById("audioHost");
var access=null,info=null,busy=false,done=false;
function add(cls,text){var d=document.createElement("div");d.className="m "+cls;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight;return d}
function refresh(){var off=busy||done||voiceOn;input.disabled=off;send.disabled=off;endBtn.disabled=busy||done||!access;micBtn.disabled=done||!access||micBusy;avatarBtn.disabled=done||!access||avatarBusy}
function setBusy(b){busy=b;refresh()}
function parentOrigin(){
  var allowed=(info&&info.allowedOrigins)||[];var cand=null;
  try{if(location.ancestorOrigins&&location.ancestorOrigins.length)cand=location.ancestorOrigins[0]}catch(e){}
  if(!cand&&document.referrer){try{cand=new URL(document.referrer).origin}catch(e){}}
  if(cand&&allowed.indexOf(cand)>=0)return cand;
  if(allowed.length===1)return allowed[0];
  return null;
}
function notifyParent(type,extra){
  if(window.parent===window)return;
  var o=parentOrigin();if(!o)return;
  var msg={source:"avatar-router",type:type,sessionId:info&&info.sessionId,externalSessionId:(info&&info.externalSessionId)||null};
  for(var k in extra)msg[k]=extra[k];
  window.parent.postMessage(msg,o);
}
function request(method,path,body){
  var opt={method:method,headers:{"Content-Type":"application/json",Authorization:"Bearer "+(access||"")}};
  if(method!=="GET")opt.body=JSON.stringify(body||{});
  return fetch(API+path,opt).then(function(r){return r.json().then(function(j){if(!r.ok)throw j;return j})});
}
function call(path,body){return request("POST",path,body)}

// ── Voice ──
var voiceOn=false,micBusy=false,ws=null,ctx=null,stream=null,proc=null,ready=false;
var speechSeq=0,activeSeq=0,speaking=false,tailTimer=null,preroll=[],CAP_GEN=1,expectedTurn=0,interrupted=false;
var playCtx=null,nextPlay=0,sources=[],aiBubble=null,aiPlaying=false,avatarRouted=false;
var ENTER=0.025,EXIT=0.012,TAIL_MS=700,PREROLL=6;
function b64FromPcm(pcm){var bytes=new Uint8Array(pcm.buffer),s="";for(var i=0;i<bytes.length;i+=8192)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));return btoa(s)}
function downsample(buf,inRate){
  var ratio=inRate/16000,len=Math.floor(buf.length/ratio),out=new Int16Array(len);
  for(var i=0;i<len;i++){var a=Math.floor(i*ratio),b=Math.min(buf.length,Math.floor((i+1)*ratio)),sum=0,n=0;for(var j=a;j<b;j++){sum+=buf[j];n++}
    var v=n?sum/n:0;v=Math.max(-1,Math.min(1,v));out[i]=v<0?v*32768:v*32767}
  return out;
}
function wsSend(o){if(ws&&ws.readyState===1)ws.send(JSON.stringify(o))}
function stopPlayback(){sources.forEach(function(s){try{s.stop()}catch(e){}});sources=[];nextPlay=0;aiPlaying=false}
function playDelta(b64,rate){
  if(!playCtx)return;
  var bin=atob(b64),u8=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
  var pcm=new Int16Array(u8.buffer,0,Math.floor(u8.length/2));if(!pcm.length)return;
  var f=new Float32Array(pcm.length);for(var k=0;k<pcm.length;k++)f[k]=pcm[k]/32768;
  var buf=playCtx.createBuffer(1,f.length,rate||24000);buf.getChannelData(0).set(f);
  var src=playCtx.createBufferSource();src.buffer=buf;src.connect(playCtx.destination);
  var at=Math.max(playCtx.currentTime,nextPlay);src.start(at);nextPlay=at+buf.duration;aiPlaying=true;
  sources.push(src);src.onended=function(){sources=sources.filter(function(x){return x!==src});if(!sources.length)aiPlaying=false};
}
function onVoiceMessage(d){
  switch(d.type){
    case"session.ready":ready=true;micBtn.textContent=S.micOff;micBtn.classList.add("on");micBusy=false;refresh();break;
    case"response.ready":if(d.turnSeq!==undefined&&d.turnSeq<expectedTurn)break;interrupted=false;if(d.turnSeq!==undefined)expectedTurn=d.turnSeq;break;
    case"response.interrupted":stopPlayback();interrupted=true;break;
    case"audio.delta":
      if(!d.delta||interrupted||(d.turnSeq!==undefined&&d.turnSeq<expectedTurn))break;
      if(d.avatarRouted){avatarRouted=true;break}
      if(avatarOn&&mediaReady)break;
      playDelta(d.delta,d.pcmSampleRate);break;
    case"user.transcription":if(typeof d.transcript==="string"&&d.transcript.trim()&&d.final!==false)add("user",d.transcript);break;
    case"ai.transcription.delta":if(d.text){if(!aiBubble)aiBubble=add("ai live","");aiBubble.textContent+=d.text;log.scrollTop=log.scrollHeight}break;
    case"ai.transcription.done":
      if(d.text){if(!aiBubble)aiBubble=add("ai","");aiBubble.textContent=d.text;aiBubble.className="m ai"}
      else if(aiBubble){aiBubble.remove()}
      aiBubble=null;break;
    case"avatar.fallback":
      if(avatarOn){teardownAvatar();add("sys",S.avatarFallback);postAvatarEnd()}break;
    case"error":add("sys",S.voiceError);stopVoice(true);break;
  }
}
function vad(buf){
  var sum=0;for(var i=0;i<buf.length;i++)sum+=buf[i]*buf[i];var rms=Math.sqrt(sum/buf.length);
  var enter=aiPlaying?ENTER*2.4:ENTER;
  var pcm=downsample(buf,ctx.sampleRate);if(!pcm.length)return;var audio=b64FromPcm(pcm);
  if(!speaking){
    preroll.push(audio);if(preroll.length>PREROLL)preroll.shift();
    if(rms>=enter){
      speaking=true;if(tailTimer){clearTimeout(tailTimer);tailTimer=null}
      if(aiPlaying||sources.length){wsSend({type:"response.cancel"});stopPlayback();interrupted=true}
      activeSeq=++speechSeq;
      wsSend({type:"client.user_speech.started",speechSeq:activeSeq,captureGeneration:CAP_GEN});
      preroll.forEach(function(a){wsSend({type:"input_audio_buffer.append",audio:a,speechSeq:activeSeq,captureGeneration:CAP_GEN,preRoll:true})});
      preroll=[];
    }
    return;
  }
  wsSend({type:"input_audio_buffer.append",audio:audio,speechSeq:activeSeq,captureGeneration:CAP_GEN});
  if(rms<EXIT){
    if(!tailTimer){var seq=activeSeq;tailTimer=setTimeout(function(){tailTimer=null;
      if(activeSeq===seq){wsSend({type:"input_audio_buffer.commit",speechSeq:seq,captureGeneration:CAP_GEN});speaking=false;activeSeq=0}},TAIL_MS)}
  }else if(tailTimer){clearTimeout(tailTimer);tailTimer=null}
}
function startVoice(){
  if(voiceOn||micBusy||done||!access)return Promise.resolve(false);
  micBusy=true;micBtn.textContent=S.micBusy;refresh();
  // 연결마다 턴 순서·끼어들기 상태를 새로 시작한다(서버 세션의 turnSeq는 0부터 시작).
  expectedTurn=0;interrupted=false;speechSeq=0;activeSeq=0;speaking=false;preroll=[];aiBubble=null;
  return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}}).then(function(st){
    stream=st;
    var AC=window.AudioContext||window.webkitAudioContext;ctx=new AC();playCtx=new AC({sampleRate:24000});
    var src=ctx.createMediaStreamSource(st);proc=ctx.createScriptProcessor(4096,1,1);
    proc.onaudioprocess=function(e){if(!ready||done)return;vad(e.inputBuffer.getChannelData(0))};
    var mute=ctx.createGain();mute.gain.value=0;src.connect(proc);proc.connect(mute);mute.connect(ctx.destination);
    var proto=location.protocol==="https:"?"wss:":"ws:";
    var q="conversationId="+encodeURIComponent(info.personaRunId)+"&scenarioId="+encodeURIComponent(info.scenarioId)+"&personaId="+encodeURIComponent(info.personaId)+"&token="+encodeURIComponent(access);
    ws=new WebSocket(proto+"//"+location.host+"/api/realtime-voice?"+q);
    voiceOn=true;refresh();
    ws.onopen=function(){setTimeout(function(){wsSend({type:"client.ready"})},100)};
    ws.onmessage=function(ev){try{onVoiceMessage(JSON.parse(ev.data))}catch(e){}};
    ws.onclose=function(){if(voiceOn&&!done){add("sys",S.voiceEnded);stopVoice(true)}};
    ws.onerror=function(){};
    return true;
  }).catch(function(){micBusy=false;micBtn.textContent=S.mic;refresh();add("sys",S.micDenied);return false});
}
function stopVoice(silent){
  var w=ws;ws=null;voiceOn=false;ready=false;micBusy=false;speaking=false;activeSeq=0;preroll=[];
  if(tailTimer){clearTimeout(tailTimer);tailTimer=null}
  if(w){try{w.close()}catch(e){}}
  if(proc){try{proc.disconnect()}catch(e){}proc=null}
  if(stream){stream.getTracks().forEach(function(t){t.stop()});stream=null}
  if(ctx){try{ctx.close()}catch(e){}ctx=null}
  stopPlayback();if(playCtx){try{playCtx.close()}catch(e){}playCtx=null}
  // 음성을 끄면 진행 중인 아바타 시작도 취소하고, 늦게 생성된 세션까지 정리한다.
  if(avatarOn||avatarBusy){avatarGen++;Promise.resolve(avatarStart).then(function(){if(avatarOn)teardownAvatar();return postAvatarEnd()})}
  micBtn.textContent=S.mic;micBtn.classList.remove("on");aiBubble=null;refresh();
}
micBtn.addEventListener("click",function(){if(voiceOn||micBusy)stopVoice();else startVoice()});

// ── Live avatar (paid; only after the user presses the button) ──
var avatarOn=false,avatarBusy=false,mediaReady=false,room=null,avatarSessionId=null,avatarPoll=null;
var avatarGen=0,avatarStart=null;
function postAvatarEnd(){
  var id=avatarSessionId;avatarSessionId=null;
  return id?call("/live/sessions/"+encodeURIComponent(id)+"/end",{}).catch(function(){}):Promise.resolve();
}
function teardownAvatar(){
  avatarOn=false;mediaReady=false;avatarBusy=false;
  if(avatarPoll){clearInterval(avatarPoll);avatarPoll=null}
  if(room){try{room.disconnect()}catch(e){}room=null}
  stage.replaceChildren();audioHost.replaceChildren();stage.classList.remove("on");
  avatarBtn.textContent=S.avatar;avatarBtn.classList.remove("on");refresh();
}
function waitReady(id){
  return new Promise(function(resolve,reject){
    var tries=0;
    function check(){
      request("GET","/live/sessions/"+encodeURIComponent(id)).then(function(s){
        if(s.errorCode||s.status==="failed"||s.status==="expired"||s.status==="ended")return reject(new Error("avatar"));
        if(s.status==="active"&&s.rendererState==="running"&&!s.stopRequested&&!s.cleanupPending)return resolve(s);
        if(++tries>45)return reject(new Error("timeout"));
        setTimeout(check,2000);
      }).catch(reject);
    }
    check();
  });
}
function startAvatar(){
  if(avatarOn||avatarBusy||done)return;
  if(!window.confirm(S.avatarConfirm))return;
  avatarBusy=true;avatarBtn.textContent=S.avatarBusy;refresh();
  var gen=++avatarGen;
  var cancelled=function(){return gen!==avatarGen};
  var failed=function(){var quiet=cancelled();teardownAvatar();if(!quiet)add("sys",S.avatarFailed);return postAvatarEnd()};
  avatarStart=(voiceOn?Promise.resolve(true):startVoice()).then(function(ok){
    if(!ok||cancelled()||!voiceOn)throw new Error("cancelled");
    return call("/live/sessions",{consent:true});
  }).then(function(created){
    avatarSessionId=created.id;avatarOn=true;
    if(cancelled())throw new Error("cancelled");
    return waitReady(created.id);
  }).then(function(){
    if(cancelled())throw new Error("cancelled");
    return Promise.all([request("GET","/live/sessions/"+encodeURIComponent(avatarSessionId)+"/connection"),import("/play/_assets/livekit-client.mjs")]);
  }).then(function(r){
    if(cancelled())throw new Error("cancelled");
    var conn=r[0],lk=r[1];
    room=new lk.Room({adaptiveStream:true,dynacast:true});
    var hasV=false,hasA=false;
    function maybeReady(){
      if(!hasV||!hasA||mediaReady||!avatarOn)return;
      mediaReady=true;
      call("/live/sessions/"+encodeURIComponent(avatarSessionId)+"/media-ready",{}).then(function(){
        avatarBusy=false;avatarBtn.textContent=S.avatarOff;avatarBtn.classList.add("on");refresh();
      }).catch(failed);
    }
    room.on(lk.RoomEvent.TrackSubscribed,function(track){
      var node=track.attach();
      if(track.kind===lk.Track.Kind.Video){node.setAttribute("playsinline","true");node.muted=true;stage.appendChild(node);stage.classList.add("on");hasV=true;node.play().catch(function(){})}
      else if(track.kind===lk.Track.Kind.Audio){node.autoplay=true;audioHost.appendChild(node);hasA=true;node.play().catch(function(){})}
      maybeReady();
    });
    room.on(lk.RoomEvent.Disconnected,function(){if(avatarOn){teardownAvatar();postAvatarEnd();add("sys",S.avatarFallback)}});
    return room.connect(conn.url,conn.token,{autoSubscribe:true}).then(function(){if(cancelled())throw new Error("cancelled")});
  }).catch(failed);
}
avatarBtn.addEventListener("click",function(){
  if(avatarOn||avatarBusy){avatarGen++;Promise.resolve(avatarStart).then(function(){if(avatarOn)teardownAvatar();return postAvatarEnd()})}
  else startAvatar()});

fetch(API+"/redeem",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:token})})
 .then(function(r){return r.json().then(function(j){if(!r.ok)throw j;return j})})
 .then(function(j){access=j.accessToken;info=j;who.textContent=j.personaName||"";statusEl.remove();
   if(!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia&&window.WebSocket))micBtn.hidden=true;
   else if(j.liveAvatar)avatarBtn.hidden=false;
   setBusy(false);input.focus();notifyParent("session.ready",{})})
 .catch(function(){statusEl.textContent=S.invalid});
document.getElementById("form").addEventListener("submit",function(e){
  e.preventDefault();var text=input.value.trim();if(!text||busy||done||voiceOn)return;
  input.value="";add("user",text);setBusy(true);
  call("/messages",{message:text}).then(function(j){add("ai",j.reply&&j.reply.text||"")})
   .catch(function(){add("sys",S.failed)}).then(function(){setBusy(false);input.focus()});
});
endBtn.addEventListener("click",function(){
  if(busy||done)return;setBusy(true);
  // 진행 중인 아바타 시작을 취소하고, 이미 만들어졌다면 대화 종료 전에 반드시 정리한다.
  avatarGen++;
  Promise.resolve(avatarStart).then(function(){if(avatarOn)teardownAvatar();return postAvatarEnd()})
   .then(function(){if(voiceOn)stopVoice(true);return call("/end",{})}).then(function(j){done=true;add("sys",S.ended);setBusy(true);
    notifyParent("session.completed",{feedbackStatus:j.feedbackStatus||null,endedAt:j.endedAt||null})})
   .catch(function(){add("sys",S.failed);setBusy(false)});
});
window.addEventListener("pagehide",function(){if(avatarSessionId)postAvatarEnd()});
})();
</script></body></html>`;
}
