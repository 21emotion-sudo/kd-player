import json,sys,glob,re,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from build import ADV,C1,LV,SER
out=sys.argv[1]+('/'+SER if SER else '')+('/'+LV if LV else ''); W=[]   # B2: ja/data/adv/words.json (id 앞 'a') · C1: ja/data/c1/words.json (id 앞 'c'), au 는 그 폴더 기준
for f in sorted(glob.glob(f'{out}/ep[0-9][0-9]*.json')):
  i=int(re.search(r'ep(\d+)\.json$',f).group(1))
  d=json.load(open(f,encoding='utf-8')); L=d['lines']
  for j,l in enumerate(L):
    if l['s'] not in ('E','W'): continue
    pcs=[p for p in l['ja'].replace('〜','|').split('|') if p]
    def find(pcs,kinds):
      for k,m in enumerate(L):
        if m['s'] in kinds and all(p in m['ja'] for p in pcs): return k
    say=lambda m: m['s'] not in ('E','W','T','D','N')
    cands=[pcs]
    if l['s']=='W' and len(pcs[0])>2: cands.append([pcs[0][:-1]])
    ex=None
    for c in cands:
      for kinds in ([m for m in set(x['s'] for x in L) if m not in ('E','W','T','D','N')],['N'],['D']):
        ex=find(c,kinds)
        if ex is not None: break
      if ex is not None: break
    assert ex is not None,(i,l['ja'])
    m=L[ex]
    W.append({'id':('c' if C1 else 'a' if ADV else '')+f'{i}-{j}','n':i,'t':l['s'],'au':d['audio'],'ja':l['ja'],'kana':l['kana'],'kr':l.get('kr',''),'ko':l['ko'],'t0':l['t0'],'t1':l['t1'],
      'ex':{'ja':m['ja'],'kana':m['kana'],'kr':m.get('kr',''),'ko':m['ko'],'t0':m['t0'],'t1':m['t1']}})
json.dump({'title':('다온의 출장' if SER=='trip' else '애니덕후 하루')+' · '+('상급(C1) ' if C1 else '중급(B2) ' if ADV else '')+'표현·단어장','words':W},open(f'{out}/words.json','w',encoding='utf-8'),ensure_ascii=False,separators=(',',':'))
print(len(W))
