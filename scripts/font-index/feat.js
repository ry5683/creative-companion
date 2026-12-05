const cl=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
function fontFeat(cv){const w=cv.width,h=cv.height;if(w<8||h<6)return null;const d=cv.getContext("2d",{willReadFrequently:true}).getImageData(0,0,w,h).data;
 let br=0,bg_=0,bb=0,nb=0;for(let x=0;x<w;x++)for(const y of[0,h-1]){const i=(y*w+x)*4;br+=d[i];bg_+=d[i+1];bb+=d[i+2];nb++}br/=nb;bg_/=nb;bb/=nb;
 const df=new Float32Array(w*h);let mx=0;for(let i=0;i<w*h;i++){const v=Math.abs(d[i*4]-br)+Math.abs(d[i*4+1]-bg_)+Math.abs(d[i*4+2]-bb);df[i]=v;if(v>mx)mx=v}if(mx<60)return null;
 const m=new Uint8Array(w*h);let ink=0,x0=w,x1=0,y0=h,y1=0;for(let i=0;i<w*h;i++)if(df[i]>mx*.45){m[i]=1;ink++;const x=i%w,y=(i/w)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}if(ink<30)return null;
 const H=y1-y0+1,rows=new Float32Array(H);let rmax=0;for(let y=y0;y<=y1;y++){let n=0;for(let x=x0;x<=x1;x++)n+=m[y*w+x];rows[y-y0]=n;if(n>rmax)rmax=n}
 let cs=-1,ce=-1;for(let y=0;y<H;y++)if(rows[y]>rmax*.42){if(cs<0)cs=y;ce=y}const xh=Math.max(2,ce-cs+1);
 let best=0,bs=-1;for(let a=-.45;a<=.45;a+=.03){const col=new Float32Array(w+H*2);for(let y=y0;y<=y1;y++){const off=Math.round((y-(y0+cs+xh))*a)+H;for(let x=x0;x<=x1;x++)if(m[y*w+x])col[x+off]++}let s2=0;for(const c of col)s2+=c*c;if(s2>bs){bs=s2;best=a}}
 const hr=[],vr=[];let stems=0;for(let y=y0+cs;y<=y0+ce;y++){let r=0;for(let x=x0;x<=x1+1;x++){const on=x<=x1&&m[y*w+x];if(on){if(!r)stems++;r++}else if(r){hr.push(r);r=0}}}
 for(let x=x0;x<=x1;x++){let r=0;for(let y=y0+cs;y<=y0+ce+1;y++){const on=y<=y0+ce&&m[y*w+x];if(on)r++;else if(r){vr.push(r);r=0}}}
 const med=a_=>{if(!a_.length)return 1;a_.sort((p,q)=>p-q);return a_[Math.floor(a_.length*.5)]};const sv=med(hr),sh=med(vr.filter(v=>v<xh*.6));
 const mean=a_=>a_.reduce((p,q)=>p+q,0)/Math.max(1,a_.length),hm=mean(hr),irr=Math.sqrt(mean(hr.map(v=>(v-hm)**2)))/Math.max(1,hm);let coreInk=0;for(let y=cs;y<=ce;y++)coreInk+=rows[y];
 return{slant:best,weight:sv/xh,contrast:Math.log(Math.max(.2,sv/Math.max(1,sh))),xr:xh/H,pack:stems/Math.max(1,ce-cs+1)/((x1-x0+1)/xh),cover:ink/((x1-x0+1)*H),irr,core:coreInk/ink,xhPx:xh,caps:xh/H>.8}}
function featDist(a,b){return Math.abs(a.slant-b.slant)*7+Math.abs(a.weight-b.weight)*9+Math.abs(a.contrast-b.contrast)*1.6+Math.abs(a.xr-b.xr)*4+Math.abs(Math.log(a.pack/b.pack))*2.2+Math.abs(a.cover-b.cover)*3+Math.abs(a.irr-b.irr)*6+Math.abs(a.core-b.core)*6}
