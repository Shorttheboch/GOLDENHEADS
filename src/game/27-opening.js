// ---- opening film (Santi's HEADS_GAME_OPENING): plays once per session before the first game, skippable ----
let opSeen=false;
// v104: the film has its English subtitles burned in. In Spanish a black box with the Spanish line sits on top of each one.
// [from, to (s), x, y, w, h of the English line in the 1920x1080 frame (measured on the film), Spanish]
const OPSUB=[[8.04,9.13,732,1014,512,38,'La bodega está llena, capitán'],[10.04,10.63,846,1013,283,38,'Llévanos a casa'],
  [13.67,14.25,814,1015,345,38,'¿Qué está pasando?'],[14.58,15.38,697,1014,580,38,'¡Nos atacan, capitán!'],
  [22.83,23.63,650,996,675,38,'¡Capitán! ¡Estamos perdiendo la carga!'],[24.67,25.17,656,1031,354,38,'Mantenla estable.']];
function opSubTick(v,el){const p=$('opSub'),es=(window.I18N&&I18N.lang||document.documentElement.lang)!=='en',t=v.currentTime||0;
  const c=es&&OPSUB.find(q=>t>=q[0]-0.07&&t<=q[1]+0.07);if(!c){if(!p.hidden)p.hidden=true;return;}
  const vw=v.videoWidth||1920,vh=v.videoHeight||1080,W=el.clientWidth,H=el.clientHeight,s=Math.min(W/vw,H/vh),k=vw/1920*s; // frame px -> screen px
  const ox=(W-vw*s)/2,oy=(H-vh*s)/2,[,,x,y,w,h,txt]=c;
  if(p.textContent!==txt)p.textContent=txt;
  Object.assign(p.style,{left:ox+(x+w/2)*k+'px',top:oy+(y+h/2)*k+'px',minWidth:(w+30)*k+'px',minHeight:(h+16)*k+'px',fontSize:36*k+'px'});p.hidden=false;}
function playOpening(done){const el=$('opening'),v=$('opVid');let fin=false,idleT=0;
  const end=()=>{if(fin)return;fin=true;document.removeEventListener('keydown',kd,true);el.classList.remove('on','ui','wait');$('opSub').hidden=true;if(master)master.gain.value=1;if(AC&&AC.state!=='running'&&AC.state!=='closed')AC.resume().catch(()=>{});
    setTimeout(()=>{el.hidden=true;v.pause();v.removeAttribute('src');v.load();},650);done();};
  const kd=e=>{if(['Enter','NumpadEnter','Space','Escape'].includes(e.code)){e.preventDefault();e.stopPropagation();end();}};
  const wake=()=>{el.classList.add('ui');el.classList.remove('idle');clearTimeout(idleT);idleT=setTimeout(()=>el.classList.add('idle'),2200);};
  // v104: some phones showed a black screen. Until the first picture (and whenever the film waits for data) a gold ring turns in the middle;
  // the first frame is the poster; and if no picture comes in 10 s, or the film is stuck 7 s, it goes on to the game by itself.
  // OPF (read by mtFilm in 39-metricas.js): ms from play() to the first picture, how many times it waited, whether it was given up.
  const opf=window.OPF={t0:performance.now(),first:-1,waits:0,stuck:false};let lastT=-1,lastMove=performance.now(),wait0=lastMove,tick=lastMove,kick=0;
  const pic=()=>{if(opf.first<0&&v.currentTime>0){opf.first=Math.round(performance.now()-opf.t0);el.classList.remove('wait');}};
  el.classList.add('wait');v.onplaying=()=>{pic();if(opf.first>=0)el.classList.remove('wait');};v.onwaiting=()=>{opf.waits++;el.classList.add('wait');};
  if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(()=>{if(opf.first<0){opf.first=Math.round(performance.now()-opf.t0);el.classList.remove('wait');}});
  // the clocks stop while the page is hidden; a film paused by the browser (not by anyone: there is no pause button) is nudged once at 3 s
  const dog=setInterval(()=>{if(fin){clearInterval(dog);return;}if(window.__opHold)return;const now=performance.now(),dt=now-tick;tick=now;pic(); // __opHold: tests that pause and seek the film; pic(): a busy page can run this before the frame callback
    if(document.hidden){wait0+=dt;lastMove+=dt;return;}
    if(v.currentTime!==lastT){lastT=v.currentTime;lastMove=now;kick=0;}
    if(v.paused&&!v.ended&&now-lastMove>3000&&!kick){kick=1;v.play().catch(()=>{});}
    if((opf.first<0&&now-wait0>10000)||(opf.first>=0&&!v.ended&&now-lastMove>7000)){opf.stuck=true;opf.at=Math.round(now-opf.t0);clearInterval(dog);end();}},500);
  v.src=window.__OPENING||(isTouch?'assets/opening_mobile.mp4?v104':'assets/opening.mp4?v104');v.onended=end;v.onerror=end; // v104: phones get the 720p film (5.9 MB instead of 11.6)
  const subLoop=()=>{if(fin)return;opSubTick(v,el);requestAnimationFrame(subLoop);};requestAnimationFrame(subLoop);
  v.ontimeupdate=()=>{pic();$('opBar').firstChild.style.width=(v.currentTime/(v.duration||35)*100)+'%';};
  el.hidden=false;requestAnimationFrame(()=>el.classList.add('on'));setTimeout(()=>{if(!fin)MENU_BG.warm=true;},800);if(master)master.gain.value=0; // the film carries its own sound
  v.play().catch(()=>{v.muted=true;v.play().catch(end);});
  setTimeout(wake,700);el.onmousemove=wake;el.ontouchstart=wake;$('opSkip').onclick=e=>{e.stopPropagation();end();};
  document.addEventListener('keydown',kd,true);}
$('play').addEventListener('click',()=>{tcFull();initAudio();loadVO();loadSfx();$('menu').hidden=true;
  const go=()=>{$('touch').hidden=!isTouch;$('tZone').hidden=!isTouch;
    $('hint').textContent=isTouch?'':'Haz clic para capturar el ratón · Esc para soltarlo';reset();state='play';musicStart(); // v73: the music begins with the round (after the opening film, never over it)
    if(!isTouch&&canvas.requestPointerLock){try{const r=canvas.requestPointerLock();if(r&&r.catch)r.catch(()=>{});}catch(_){}}};
  if(!opSeen&&!window.__noOpening){opSeen=true;musicPrime();playOpening(go);}else go();});

