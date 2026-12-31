'use strict';
const $=id=>document.getElementById(id);
const screenCanvas=$('screen'),ctx=screenCanvas.getContext('2d');
const frame=document.createElement('canvas'),raw=frame.getContext('2d');
let generation=0,stream,video,url,timer,boxes=[],tracks=[],nextID=1,paused=false,ready=false;
function stop(){
  generation++;
  clearTimeout(timer);
  if(stream)stream.getTracks().forEach(t=>t.stop());
  if(video){video.pause();video.srcObject=null;video.removeAttribute('src');video.load()}
  if(url)URL.revokeObjectURL(url);
  video=stream=url=null;tracks=[];boxes=[];nextID=1;paused=ready=false;
  $('pause').hidden=true;$('cam').textContent='Kamerayı aç';
  $('count').textContent=$('ms').textContent='–';
  ctx.clearRect(0,0,screenCanvas.width,screenCanvas.height);
  frame.width=1;frame.height=1;
}
function match(list,old){
  const used=new Set();
  return list.map(b=>{
    let best=null,quality=.22;
    for(const t of old){
      const score=overlap(t,b);
      if(!used.has(t.id)&&score>quality){quality=score;best=t}
    }
    const id=best?best.id:nextID++;
    used.add(id);
    return {...b,id,path:[...(best?.path||[]).slice(-17),[b.x+b.w/2,b.y+b.h]]};
  });
}
function paint(){
  if(!ready)return;
  ctx.drawImage(frame,0,0);
  const unit=Math.max(1,frame.width/650);
  ctx.lineWidth=2.5*unit;ctx.font='bold '+16*unit+'px monospace';
  const visible=tracks.filter(b=>b.score>=Number($('threshold').value));
  $('count').textContent=visible.length;
  for(const b of visible){
    ctx.strokeStyle='#73ffbc';ctx.strokeRect(b.x,b.y,b.w,b.h);
    if($('trails').checked&&b.path.length>1){
      ctx.beginPath();b.path.forEach(([x,y])=>ctx.lineTo(x,y));ctx.stroke();
    }
    if($('labels').checked){
      const label='#'+String(b.id).padStart(2,'0'),y=Math.max(0,b.y-25*unit);
      ctx.fillStyle='#73ffbc';ctx.fillRect(b.x,y,ctx.measureText(label).width+14*unit,25*unit);
      ctx.fillStyle='#10332c';ctx.fillText(label,b.x+7*unit,y+18*unit);
    }
  }
}
function analyze(media,still){
  const w=media.videoWidth||media.naturalWidth,h=media.videoHeight||media.naturalHeight;
  if(!w||!h)throw Error('empty');
  const ratio=Math.min(1,1280/Math.max(w,h));
  frame.width=screenCanvas.width=Math.max(1,Math.round(w*ratio));
  frame.height=screenCanvas.height=Math.max(1,Math.round(h*ratio));
  raw.drawImage(media,0,0,frame.width,frame.height);
  const start=performance.now();
  boxes=detect(frame,still);
  tracks=match(boxes,tracks);
  $('ms').textContent=Math.round(performance.now()-start)+' ms';
  ready=true;paint();
}
function fail(id,message){
  if(id!==generation)return;
  stop();$('status').textContent=message;
}
function tick(id){
  if(id!==generation||paused||!video||video.ended)return;
  try{if(video.readyState>=2)analyze(video,false)}
  catch{fail(id,'Görüntü okunamadı. Başka bir dosya dene.');return}
  timer=setTimeout(()=>tick(id),55);
}
async function start(kind,file){
  stop();const id=generation;
  $('status').textContent='Açılıyor…';
  try{
    if(file)url=URL.createObjectURL(file);
    if(kind==='sample'||kind==='image'){
      const image=new Image();
      image.src=url||'../assets/benchmark/coco-val-000000397133.jpg';
      await image.decode();if(id!==generation)return;
      analyze(image,true);$('status').textContent=file?file.name:'Örnek fotoğraf';
      return;
    }
    const v=video=document.createElement('video');v.muted=true;v.playsInline=true;
    if(kind==='camera'){
      $('cam').textContent='Kapat';
      const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:960}}});
      if(id!==generation){media.getTracks().forEach(t=>t.stop());return}
      stream=media;v.srcObject=media;
      media.getVideoTracks()[0].onended=()=>fail(id,'Kamera bağlantısı kesildi.');
    }else v.src=url;
    v.onerror=()=>fail(id,'Video açılamadı. Desteklenen bir biçim seç.');
    v.onended=()=>{if(id===generation){paused=true;$('pause').textContent='Tekrar oynat'}};
    await v.play();if(id!==generation)return;
    $('status').textContent=file?file.name:'Canlı kamera';
    $('pause').hidden=false;$('pause').textContent='Duraklat';tick(id);
  }catch{fail(id,kind==='camera'?'Kamera açılamadı. HTTPS bağlantısını ve kamera iznini kontrol et.':'Dosya açılamadı. Başka bir fotoğraf veya video dene.')}
}
$('pause').onclick=async()=>{
  if(!video)return;
  if(!paused){paused=true;clearTimeout(timer);video.pause();$('pause').textContent='Devam et';return}
  const id=generation;
  if(video.ended){video.currentTime=0;tracks=[];nextID=1}
  try{await video.play();if(generation!==id)return;paused=false;$('pause').textContent='Duraklat';tick(id)}
  catch{fail(id,'Oynatma sürdürülemedi.')}
};
$('cam').onclick=()=>{if($('cam').textContent==='Kapat'){stop();$('status').textContent='Kamera kapalı'}else start('camera')};
$('reset').onclick=()=>start('sample');
$('open').onclick=()=>$('file').click();
function choose(f){
  if(!f)return;
  if(!/^(image|video)\//.test(f.type)){fail(generation,'Lütfen bir fotoğraf veya video seç.');return}
  start(f.type.split('/')[0],f);
}
$('file').onchange=e=>{choose(e.target.files[0]);e.target.value=''};
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('drag')};
$('drop').ondragleave=()=>$('drop').classList.remove('drag');
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');choose(e.dataTransfer.files[0])};
$('threshold').oninput=()=>{$('val').textContent=Number($('threshold').value).toFixed(2).replace('.',',');paint()};
$('labels').onchange=$('trails').onchange=paint;
function closeCamera(){if(stream||$('cam').textContent==='Kapat'){stop();$('status').textContent='Kamera kapalı'}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)closeCamera()});
window.addEventListener('pagehide',closeCamera);
start('sample');
