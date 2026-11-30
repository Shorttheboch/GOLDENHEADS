// ---- opening film (Santi's HEADS_GAME_OPENING): plays once per session before the first game, skippable ----
let opSeen=false;
function playOpening(done){const el=$('opening'),v=$('opVid');let fin=false,idleT=0;
  const end=()=>{if(fin)return;fin=true;document.removeEventListener('keydown',kd,true);el.classList.remove('on','ui','wait');if(master)master.gain.value=1;if(AC&&AC.state!=='running'&&AC.state!=='closed')AC.resume().catch(()=>{});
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
  const dog=setInterval(()=>{if(fin){clearInterval(dog);return;}const now=performance.now(),dt=now-tick;tick=now;pic(); // a busy page can run this before the frame callback
    if(document.hidden){wait0+=dt;lastMove+=dt;return;}
    if(v.currentTime!==lastT){lastT=v.currentTime;lastMove=now;kick=0;}
    if(v.paused&&!v.ended&&now-lastMove>3000&&!kick){kick=1;v.play().catch(()=>{});}
    if((opf.first<0&&now-wait0>10000)||(opf.first>=0&&!v.ended&&now-lastMove>7000)){opf.stuck=true;opf.at=Math.round(now-opf.t0);clearInterval(dog);end();}},500);
  v.src=window.__OPENING||(isTouch?'assets/opening_mobile.mp4?v104':'assets/opening.mp4?v104');v.onended=end;v.onerror=end; // v104: phones get the 720p film (5.9 MB instead of 11.6)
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

