import json,os,concurrent.futures as cf,urllib.request,ssl
d2=json.load(open('/tmp/gfm/package/data/google-fonts-v1.json'))
jobs=[];idx=[]
for k,v in d2.items():
    if 'latin' not in v['subsets']: continue
    if 'icons' in k or 'symbols' in k and 'material' in k: continue
    var=v['variants'];ws=sorted(int(w) for w in var)
    def pick(t):return min(ws,key=lambda w:abs(w-t))
    want=[]
    r=pick(400);want.append((r,'normal'))
    b=pick(700)
    if b>=600 and b!=r: want.append((b,'normal'))
    for w,s in list(want):
        if 'italic' in var.get(str(w),{}): want.append((w,'italic'))
    got=[]
    for w,s in want:
        e=var[str(w)].get(s)
        if not e or 'latin' not in e: continue
        u=e['latin']['url'].get('woff2')
        if not u: continue
        fn=f"{k}-{w}-{s}.woff2";jobs.append((u,fn));got.append([w,s,fn])
    if got: idx.append({'id':k,'f':v['family'],'cat':v['category'],'ws':ws,'it':'italic' in v['styles'],'v':got})
json.dump(idx,open('/tmp/gfwork/idx.json','w'))
print(len(idx),len(jobs))
def get(j):
    u,fn=j;p='/tmp/gf/files/'+fn
    if os.path.exists(p) and os.path.getsize(p)>0:return 0
    for _ in range(3):
        try:
            data=urllib.request.urlopen(u,timeout=30).read();open(p,'wb').write(data);return len(data)
        except Exception as e: err=e
    print('fail',fn,err);return 0
with cf.ThreadPoolExecutor(24) as ex: tot=sum(ex.map(get,jobs))
print('bytes',tot)
