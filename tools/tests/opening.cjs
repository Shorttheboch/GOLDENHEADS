// The opening film (v104: some phones saw only black). Run on dist-test:
//   npm run build:test && tools/run-test.sh dist-test tools/tests/opening.cjs
// What it checks (PC 960x540 and phone 844x390; screenshots in tools/tests/out/opening_*.png):
//   plays    the poster is the first frame, the gold ring turns until the first picture and goes away with it; the visit says when the
//            first picture came (filmF) and how often it waited (filmW)
//   hang     the film never gets any data: the ring turns, and after 10 s the game starts by itself; the visit says 'stuck', filmF -1
//   black    skipped before any picture: the visit says 'black'
//   subs     in Spanish a black box with the Spanish line covers each English subtitle of the film, at its place and time; none in English
//   the real files: public/assets/opening.mp4 is H.264 1080p (opening_mobile.mp4, for touch, 720p), AAC, moov at the start (fast start), and the poster exists
const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),cp=require('child_process');
const {BASE,ARGS,shot,OUT,ROOT}=require('./lib.cjs');
let bad=0;const ok=(c,m,i)=>{console.log((c?'  ok   ':'  FAIL ')+m+(i!==undefined&&!c?'  '+JSON.stringify(i).slice(0,500):''));if(!c)bad++;};

(async()=>{
  // ---- the real file
  console.log('0) the file');
  const MP4=path.join(ROOT,'public/assets/opening.mp4'),POS=path.join(ROOT,'public/assets/opening-poster.jpg');
  ok(fs.existsSync(POS)&&fs.statSync(POS).size>5000&&fs.statSync(POS).size<200000,'poster exists ('+(fs.existsSync(POS)?fs.statSync(POS).size:0)+' bytes)');
  try{const j=JSON.parse(cp.execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',MP4]).toString());
    const v=j.streams.find(s=>s.codec_type==='video'),a=j.streams.find(s=>s.codec_type==='audio');
    ok(v&&v.codec_name==='h264'&&v.width===1920&&v.height===1080&&/High|Main/.test(v.profile)&&v.pix_fmt==='yuv420p','video H.264 1920x1080 yuv420p ('+(v&&v.profile)+', level '+(v&&v.level)+')',v&&{c:v.codec_name,w:v.width,h:v.height,p:v.profile,f:v.pix_fmt});
    ok(a&&a.codec_name==='aac','audio AAC',a&&a.codec_name);
    const d=+j.format.duration;ok(d>20&&d<60,'duration '+d.toFixed(1)+' s');
    const head=Buffer.alloc(4096);const fd=fs.openSync(MP4,'r');fs.readSync(fd,head,0,4096,0);fs.closeSync(fd);
    const moov=head.indexOf('moov'),mdat=head.indexOf('mdat');ok(moov>0&&(mdat<0||moov<mdat),'moov before mdat (fast start: plays while it downloads)',{moov,mdat});
    // v104: the phone film, 720p, about half the size
    const M2=path.join(ROOT,'public/assets/opening_mobile.mp4');const k=JSON.parse(cp.execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',M2]).toString());
    const v2=k.streams.find(s=>s.codec_type==='video');
    ok(v2&&v2.codec_name==='h264'&&v2.width===1280&&v2.height===720&&v2.pix_fmt==='yuv420p'&&k.streams.some(s=>s.codec_type==='audio'&&s.codec_name==='aac')&&Math.abs(+k.format.duration-d)<0.3,'phone film: H.264 1280x720 + AAC, same length',v2&&{w:v2.width,h:v2.height});
    ok(fs.statSync(M2).size<fs.statSync(MP4).size*0.6,'phone film '+(fs.statSync(M2).size/1048576).toFixed(1)+' MB (PC '+(fs.statSync(MP4).size/1048576).toFixed(1)+' MB)');
    const h2=Buffer.alloc(4096);const fd2=fs.openSync(M2,'r');fs.readSync(fd2,h2,0,4096,0);fs.closeSync(fd2);ok(h2.indexOf('moov')>0&&(h2.indexOf('mdat')<0||h2.indexOf('moov')<h2.indexOf('mdat')),'phone film: fast start');
  }catch(e){console.log('  (no ffprobe: file checks skipped) '+e.message.slice(0,80));}

  const FILM=path.join(OUT,'opening_test.webm');let film=false;
  try{cp.execFileSync('ffmpeg',['-y','-loglevel','error','-f','lavfi','-i','testsrc=size=160x90:rate=10','-t','30','-c:v','libvpx','-b:v','60k','-an',FILM]);film=true;}catch(_){console.log('  (no ffmpeg: the playing case is skipped)');}
  const b=await chromium.launch({args:ARGS});
  async function open(phone,url,lang='es'){
    const ctx=await b.newContext(phone?{viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true}:{viewport:{width:960,height:540}});
    const p=await ctx.newPage();p.errs=[];p.sent=[];p.on('pageerror',e=>p.errs.push(e.message));
    await p.route('**/api/m',r=>{let body=null;try{body=JSON.parse(r.request().postData()||'null');}catch(_){}p.sent.push(...(body&&body.e||[]));r.fulfill({status:204});});
    if(film)await p.route('**/opening_play.webm',r=>r.fulfill({status:200,contentType:'video/webm',body:fs.readFileSync(FILM)}));
    await p.route('**/opening_hang.webm',()=>{}); // never answered: the film gets no data at all
    await p.addInitScript(u=>{window.__lang=u[1];window.__noMetrics=0;window.__noOpening=0;window.__OPENING=u[0];},[url,lang]);
    await p.goto(BASE+'/test.html');
    await p.waitForFunction(()=>!document.getElementById('play').disabled,null,{timeout:300000});
    await p.waitForTimeout(1500);
    await p.evaluate(()=>document.getElementById('play').click());
    await p.waitForFunction(()=>!document.getElementById('opening').hidden,null,{timeout:30000});
    return p;}
  const st=p=>p.evaluate(()=>{const el=document.getElementById('opening'),w=document.getElementById('opWait'),v=document.getElementById('opVid');
    return {wait:el.classList.contains('wait'),ring:+getComputedStyle(w).opacity,poster:v.getAttribute('poster'),opf:window.OPF&&{...window.OPF},state:window.__T&&__T.state,t:v.currentTime};});
  const visit=p=>p.sent.find(e=>e.kind==='visit')||{};
  const waitVisit=async p=>{for(let i=0;i<80&&!p.sent.some(e=>e.kind==='visit');i++)await p.waitForTimeout(100);};

  for(const phone of [false,true]){const tag=phone?'phone':'pc';
    if(film){console.log('1) '+tag+': the film plays');
      const p=await open(phone,'opening_play.webm');
      let s=await st(p);ok(s.poster==='assets/opening-poster.jpg','poster = the first frame',s.poster);
      await p.waitForFunction(()=>window.OPF&&OPF.first>=0&&+getComputedStyle(document.getElementById('opWait')).opacity<0.05,null,{timeout:20000}).catch(()=>{});
      s=await st(p);ok(s.opf&&s.opf.first>=0&&!s.wait&&s.ring<0.05,'first picture after '+(s.opf&&s.opf.first)+' ms, the ring is gone',s);
      await p.screenshot({path:shot('opening_'+tag+'_plays.png'),timeout:8000}).catch(()=>console.log('  (screenshot timed out)'));
      if(!phone){await p.evaluate(()=>document.getElementById('opSkip').click());await p.waitForFunction(()=>window.__T&&__T.state==='play',null,{timeout:30000}).catch(async e=>{console.log('DBG',JSON.stringify(await p.evaluate(()=>({st:window.__T&&__T.state,opf:window.OPF,hid:document.getElementById('opening').hidden,cls:document.getElementById('opening').className}))));throw e;});await waitVisit(p);
        const v=visit(p);ok(v.film==='skipped'&&v.filmF>=0&&v.filmW>=0,'visit: skipped, filmF '+v.filmF+', filmW '+v.filmW,v);}
      else{ // watched to the end (30 s): the end of the film starts the game, not the watchdog
        // v104: in Spanish a black box with the Spanish line covers the English one burned into the film (8.04-9.13 s: «Cargo hold's full, Captain»)
        await p.waitForFunction(()=>{const e=document.getElementById('opSub');return !e.hidden&&e.textContent==='La bodega está llena, capitán';},null,{timeout:40000}).catch(()=>{});
        const sb=await p.evaluate(()=>{const e=document.getElementById('opSub'),v=document.getElementById('opVid'),r=e.getBoundingClientRect(),W=innerWidth,H=innerHeight,
          s=Math.min(W/v.videoWidth,H/v.videoHeight),k=v.videoWidth/1920*s,ox=(W-v.videoWidth*s)/2,oy=(H-v.videoHeight*s)/2,cs=getComputedStyle(e);
          return {t:v.currentTime,hid:e.hidden,bg:cs.backgroundColor,r:{l:r.left,t:r.top,r:r.right,b:r.bottom},en:{l:ox+732*k,t:oy+1014*k,r:ox+1244*k,b:oy+1052*k},fit:e.scrollWidth<=e.clientWidth+1};});
        ok(!sb.hid&&sb.t>7.9&&sb.t<9.3&&sb.bg==='rgb(0, 0, 0)'&&sb.r.l<=sb.en.l&&sb.r.r>=sb.en.r&&sb.r.t<=sb.en.t&&sb.r.b>=sb.en.b&&sb.fit,'Spanish subtitle on a black box over the English one at '+(sb.t||0).toFixed(2)+' s',sb);
        await p.waitForFunction(()=>document.getElementById('opVid').currentTime>9.4,null,{timeout:30000}).catch(()=>{});
        ok(await p.evaluate(()=>document.getElementById('opSub').hidden),'and gone when the English line goes');
        await p.waitForFunction(()=>window.__T&&__T.state==='play',null,{timeout:90000}).catch(()=>{});await waitVisit(p);
        const v=visit(p),o=await p.evaluate(()=>({...window.OPF}));ok(v.film==='watched'&&!o.stuck&&v.filmF>=0,'watched to the end: the game starts when the film ends (not by the watchdog)',{v,o});}
      ok(!p.errs.length,'no page errors',p.errs);await p.context().close();}

    if(film&&!phone){console.log('1b) pc in English: no Spanish box');
      const p=await open(false,'opening_play.webm','en');
      await p.evaluate(()=>{window.__subSeen=0;new MutationObserver(()=>{if(!document.getElementById('opSub').hidden)window.__subSeen++;}).observe(document.getElementById('opSub'),{attributes:true});});
      await p.waitForFunction(()=>document.getElementById('opVid').currentTime>9.4,null,{timeout:60000}).catch(()=>{});
      const e=await p.evaluate(()=>({t:document.getElementById('opVid').currentTime,seen:window.__subSeen,hid:document.getElementById('opSub').hidden}));ok(e.t>9.4&&!e.seen&&e.hid,'English: the film\'s own subtitles, never a box (watched to '+e.t.toFixed(2)+' s)',e);
      await p.context().close();}
    console.log('2) '+tag+': the film never gets any data');
    let p=await open(phone,'opening_hang.webm');await p.waitForTimeout(1500);
    let s=await st(p);ok(s.wait&&s.ring>0.5&&s.state!=='play','the gold ring turns while it waits (no black screen with nothing)',s);
    await p.screenshot({path:shot('opening_'+tag+'_wait.png'),timeout:8000}).catch(()=>console.log('  (screenshot timed out)'));
    await p.waitForFunction(()=>window.__T&&__T.state==='play',null,{timeout:30000}).catch(()=>{});
    s=await st(p);const dt=(s.opf&&s.opf.at||0)/1000;ok(s.state==='play'&&s.opf.stuck&&dt>=10&&dt<12.5,'after ~10 s with nothing it goes on to the game by itself ('+dt.toFixed(1)+' s)',s);
    await waitVisit(p);let v=visit(p);ok(v.film==='stuck'&&v.filmF===-1,'visit: film stuck, filmF -1',v);
    ok(!p.errs.length,'no page errors',p.errs);await p.context().close();

    console.log('3) '+tag+': skipped before any picture');
    p=await open(phone,'opening_hang.webm');await p.waitForTimeout(2000);
    await p.evaluate(()=>document.getElementById('opSkip').click());await p.waitForFunction(()=>window.__T&&__T.state==='play',null,{timeout:30000});await waitVisit(p);
    v=visit(p);ok(v.film==='black'&&v.filmF===-1&&v.filmS>=1,'visit: film black (skipped at '+v.filmS+' s with nothing on screen)',v);
    ok(!p.errs.length,'no page errors',p.errs);await p.context().close();}
  await b.close();
  console.log(bad?'\nFAILED: '+bad:'\nALL OK');process.exit(bad?1:0);
})().catch(e=>{console.error(e);process.exit(2);});
