/* glyph shapes from a line of text: split into letters, each sampled on a grid anchored to the baseline and x-height */
const GR=20,GC=12;
function inkMap(cv){const w=cv.width,h=cv.height,d=cv.getContext("2d",{willReadFrequently:true}).getImageData(0,0,w,h).data;
 let br=0,bg_=0,bb=0,nb=0;for(let x=0;x<w;x++)for(const y of[0,h-1]){const i=(y*w+x)*4;br+=d[i];bg_+=d[i+1];bb+=d[i+2];nb++}br/=nb;bg_/=nb;bb/=nb;
 const v=new Float32Array(w*h);let mx=0;for(let i=0;i<w*h;i++){const q=Math.abs(d[i*4]-br)+Math.abs(d[i*4+1]-bg_)+Math.abs(d[i*4+2]-bb);v[i]=q;if(q>mx)mx=q}if(mx<60)return null;for(let i=0;i<w*h;i++)v[i]=Math.min(1,v[i]/mx);return{w,h,v}}
function glyphs(cv,known){const M=inkMap(cv);if(!M)return null;const{w,h,v}=M,m=new Uint8Array(w*h);for(let i=0;i<w*h;i++)m[i]=v[i]>.45?1:0;
 const rows=new Float32Array(h);let rmax=0;for(let y=0;y<h;y++){let n=0;for(let x=0;x<w;x++)n+=m[y*w+x];rows[y]=n;if(n>rmax)rmax=n}if(!rmax)return null;
 let cs=-1,ce=-1;for(let y=0;y<h;y++)if(rows[y]>rmax*.42){if(cs<0)cs=y;ce=y}let xh=Math.max(2,ce-cs+1),base=ce+1;if(known){xh=known.xh;base=known.base}
 /* connected parts */
 const lab=new Int32Array(w*h).fill(-1),comps=[];const st=[];
 for(let i=0;i<w*h;i++){if(!m[i]||lab[i]>=0)continue;const c={x0:w,x1:0,y0:h,y1:0,n:0};const id=comps.length;comps.push(c);lab[i]=id;st.push(i);
  while(st.length){const j=st.pop(),x=j%w,y=(j/w)|0;c.n++;if(x<c.x0)c.x0=x;if(x>c.x1)c.x1=x;if(y<c.y0)c.y0=y;if(y>c.y1)c.y1=y;
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const k=yy*w+xx;if(m[k]&&lab[k]<0){lab[k]=id;st.push(k)}}}}
 let cc=comps.filter(c=>c.n>=2).sort((a,b)=>a.x0-b.x0);
 /* join parts stacked over each other (the dot on i, accents) */
 const out=[];for(const c of cc){const p=out[out.length-1];if(p){const ov=Math.min(p.x1,c.x1)-Math.max(p.x0,c.x0)+1,mw=Math.min(p.x1-p.x0,c.x1-c.x0)+1;if(ov>mw*.6&&(c.y1<p.y0+2||p.y1<c.y0+2)){p.x0=Math.min(p.x0,c.x0);p.x1=Math.max(p.x1,c.x1);p.y0=Math.min(p.y0,c.y0);p.y1=Math.max(p.y1,c.y1);p.n+=c.n;continue}}out.push({...c})}
 const top=base-1.9*xh,bot=base+.75*xh,G=[];
 for(const c of out){const gw=c.x1-c.x0+1,gh=c.y1-c.y0+1;if(gh<xh*.4&&gw<xh*.4)continue;if(gw>xh*2.6)continue;if(c.y1<base-xh*1.2)continue;
  const g=new Float32Array(GR*GC),sy=(bot-top)/GR,sx=gw/GC;
  for(let r=0;r<GR;r++)for(let q=0;q<GC;q++){const ya=top+r*sy,yb=ya+sy,xa=c.x0+q*sx,xb=xa+sx;let s=0,a=0;
   for(let y=Math.floor(ya);y<Math.ceil(yb);y++){if(y<0||y>=h)continue;const wy=Math.min(yb,y+1)-Math.max(ya,y);for(let x=Math.floor(xa);x<Math.ceil(xb);x++){if(x<c.x0||x>c.x1)continue;const wx=Math.min(xb,x+1)-Math.max(xa,x);const k=y*w+x;s+=(lab[k]<0||true?v[k]:0)*wx*wy;a+=wx*wy}}g[r*GC+q]=a?s/a:0}
  G.push({g,wr:gw/xh})}
 return{G,xh}}
function gDist(a,b){let s=0;for(let i=0;i<a.g.length;i++)s+=Math.abs(a.g[i]-b.g[i]);return s/a.g.length+Math.abs(Math.log(a.wr/b.wr))*.35}
function fontScore(cap,cand){const ds=cap.map(g=>{let b=1e9;for(const c of cand){const d=gDist(g,c);if(d<b)b=d}return b}).sort((p,q)=>p-q);const n=Math.max(1,Math.ceil(ds.length*.75));let s=0;for(let i=0;i<n;i++)s+=ds[i];return s/n}
