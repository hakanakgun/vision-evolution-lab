// 64x128 HOG windows, 8px cells, overlapping 2x2 blocks, 9 unsigned bins.
const taps = Array.from({length:256},(_,i)=>{
  const x=i%16,y=i>>4, a=[];
  for(let j=0;j<4;j++){
    const m=Math.max(0,1-Math.abs((x+.5)/8-.5-(j>>1)));
    const n=Math.max(0,1-Math.abs((y+.5)/8-.5-(j&1)));
    if(m*n)a.push(j*9,m*n*Math.exp(-((x-8)**2+(y-8)**2)/32));
  }
  return a;
});
function scan({data,width:w,height:h},scale,boxes){
  const size=w*h, bins=new Uint8Array(size),lo=new Float32Array(size),hi=new Float32Array(size);
  const root=Float32Array.from({length:256},(_,i)=>Math.sqrt(i));
  for(let y=1;y<h-1;y++)for(let i=y*w+1;i<(y+1)*w-1;i++){
    let dx=0,dy=0,max=0;
    for(let j=i*4;j<i*4+3;j++){
      const u=root[data[j+4]]-root[data[j-4]],v=root[data[j+w*4]]-root[data[j-w*4]];
      if(u*u+v*v>max){dx=u;dy=v;max=u*u+v*v}
    }
    const f=Math.atan2(dy,dx)*9/Math.PI+17.5,b=Math.floor(f);
    bins[i]=b%9;hi[i]=Math.sqrt(max)*(f-b);lo[i]=Math.sqrt(max)-hi[i];
  }
  const nx=(w>>3)-1,ny=(h>>3)-1,H=new Float32Array(nx*ny*36);
  for(let x=0;x<nx;x++)for(let y=0;y<ny;y++){
    const off=(x*ny+y)*36;
    for(let j=0;j<256;j++){
      const i=(8*y+(j>>4))*w+8*x+(j%16),b=bins[i],t=taps[j];
      if(!lo[i]&&!hi[i])continue;
      for(let l=0;l<t.length;l+=2){
        const k=off+t[l];
        H[k+b]+=lo[i]*t[l+1];H[k+(b+1)%9]+=hi[i]*t[l+1];
      }
    }
    let sum=0;
    for(let j=off;j<off+36;j++)sum+=H[j]*H[j];
    let norm=Math.sqrt(sum)+3.6;sum=0;
    for(let j=off;j<off+36;j++){H[j]=Math.min(.2,H[j]/norm);sum+=H[j]*H[j]}
    norm=Math.sqrt(sum)+.001;
    for(let j=off;j<off+36;j++)H[j]/=norm;
  }
  for(let x=0;x<=nx-7;x++)for(let y=0;y<=ny-15;y++){
    let score=0,k=0;
    for(let j=x;j<x+7;j++){
      const start=(j*ny+y)*36;
      for(let l=start;l<start+540;l++)score+=H[l]*weights[k++];
    }
    score=score/294+bias;
    if(score>-.5)boxes.push({x:x*8/scale,y:y*8/scale,w:64/scale,h:128/scale,score});
  }
}
function overlap(a,b){
  const area=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
  return area/(a.w*a.h+b.w*b.h-area);
}
function detect(source,still){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true}),boxes=[];
  const w=source.width,h=source.height;
  for(let scale=Math.min(2,(still?560:352)/Math.max(w,h));scale*w>=64&&scale*h>=128;scale/=still?1.08:1.16){
    canvas.width=w*scale;canvas.height=h*scale;
    ctx.drawImage(source,0,0,canvas.width,canvas.height);
    scan(ctx.getImageData(0,0,canvas.width,canvas.height),scale,boxes);
  }
  const keep=[];
  for(const b of boxes.sort((a,b)=>b.score-a.score))if(!keep.some(q=>overlap(b,q)>.34))keep.push(b);
  return keep;
}
