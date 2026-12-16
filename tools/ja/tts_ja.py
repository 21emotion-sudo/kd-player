import json,os,sys,time,base64,urllib.request,urllib.error,re
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from build import parse
VOICE={'N':'Achird','T':'Achird','D':'Achird','E':'Achird','W':'Achird','haru':'Callirrhoe','mio':'Leda','kenta':'Puck','clerk':'Aoede','staff':'Iapetus','guide':'Charon','seiyu':'Zephyr','artist':'Despina','passer':'Fenrir'}
# 읽기가 헷갈리는 말은 TTS에만 가나로 (화면 글은 그대로)
SUB=[('今日は','きょうは'),('十分','じゅっぷん'),('何分','なんぷん'),('見せる日','みせるひ'),('上と','うえと'),('入っ','はいっ'),('二十個','にじゅっこ'),('十二個','じゅうにこ'),('入りやすい','はいりやすい'),('厳し','きびし'),('下ろし','おろし'),('人の顔','ひとのかお'),('人に','ひとに'),('人への','ひとへの'),('A案','エーあん'),('B案','ビーあん'),('C案','シーあん'),('十時','じゅうじ'),('十二時','じゅうにじ'),('小さい','ちいさい'),('言った通り','いったとおり'),('ご飯','ごはん'),('外側','そとがわ'),('二名様','にめいさま'),('十分後','じゅっぷんご')]+[('六時','ろくじ'),('入った','はいった'),('きらめき坂','きらめきざか'),('明るい人','あかるいひと'),('お金','おかね'),('入ります','はいります'),('風見町','かざみちょう'),('開ける','あける'),('開けて','あけて'),('前から','まえから'),('八時','はちじ'),('会える日','あえるひ'),('三か月','さんかげつ'),('知らない人','しらないひと'),('雨の日','あめのひ'),('描いた','かいた'),('あっという間','あっというま'),('十日間','とおかかん'),('今日から','きょうから'),('三名','さんめい'),('五列目','ごれつめ'),('生で','なまで'),('お持ちの方','おもちのかた'),('一曲','いっきょく'),('五曲','ごきょく'),('二番','にばん'),('毎年','まいとし'),('中での','なかでの'),('何枚','なんまい'),('上る','のぼる'),('来られ','こられ'),('何て','なんて'),('坂の上','さかのうえ'),('中には','なかには'),('一冊','いっさつ'),('人気','にんき'),('第一話','だいいちわ'),('最終日','さいしゅうび'),('新シーズン','しんシーズン'),('原画展','げんがてん'),('一秒','いちびょう'),('一年','いちねん'),('十枚','じゅうまい'),('五百円','ごひゃくえん'),('一時間','いちじかん'),('今日も','きょうも')]
def tts_text(x):
    t=x['ja']
    for a,b in sorted(SUB,key=lambda p:-len(p[0])): t=t.replace(a,b)
    return t
def chunks(n,ls):
    out=[]
    for i,x in enumerate(ls):
        if x['s']=='T': out.append(dict(i=i,v=VOICE['T'],t=f'{tts_text(x)}。')); continue
        if x['s']=='W':
            ko=re.sub(r'\s*\(.*?\)','',x['ko']).strip()
            out.append(dict(i=i,v=VOICE['W'],t=x['kana'].replace(' ','')+'。 '+ko+'.')); continue
        if x['s']=='E':
            ko=re.sub(r'[()]',' ',x['ko'].replace('~','무엇')).strip()
            out.append(dict(i=i,v=VOICE['E'],t=tts_text(x).replace('〜','なになに')+'。 '+ko+'.')); continue
        out.append(dict(i=i,v=VOICE[x['s']],t=tts_text(x)))
    return out
MODELS=['gemini-3.8-flash-lite-tts','gemini-3.8-flash-tts','gemini-3.1-flash-tts-preview','gemini-2.5-flash-preview-tts','gemini-2.5-pro-preview-tts']
def call(model,voice,text):
    body={"contents":[{"parts":[{"text":text}]}],"generationConfig":{"responseModalities":["AUDIO"],"speechConfig":{"voiceConfig":{"prebuiltVoiceConfig":{"voiceName":voice}}}}}
    req=urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',data=json.dumps(body).encode(),headers={'Content-Type':'application/json','x-goog-api-key':'dummy'})
    with urllib.request.urlopen(req,timeout=180) as r: j=json.load(r)
    d=base64.b64decode(j['candidates'][0]['content']['parts'][0]['inlineData']['data'])
    if d[:4]==b'RIFF':
        i=12
        while i+8<=len(d):
            cid=d[i:i+4]; sz=int.from_bytes(d[i+4:i+8],'little')
            if cid==b'data': d=d[i+8:i+8+sz]; break
            i+=8+sz+(sz&1)
    k=d.find(b'C2PA')
    if k>0: d=d[:k]
    return d[:len(d)//2*2]
if __name__=='__main__':
    eps=parse(); only=[int(a) for a in sys.argv[1:]] or sorted(eps)
    GAP=float(os.environ.get('TTS_GAP','6')); mi=int(os.environ.get('MODEL_IDX','0')); last=0
    for n in only:
        d=f'pcm/{n:02d}'; os.makedirs(d,exist_ok=True); cs=chunks(n,eps[n]); json.dump(cs,open(f'{d}/chunks.json','w'),ensure_ascii=False,indent=0)
        for k,c in enumerate(cs):
            f=f'{d}/c{k:03d}.pcm'
            if os.path.exists(f) and os.path.getsize(f)>4800: continue
            tries=0
            while True:
                dt=time.time()-last
                if dt<GAP: time.sleep(GAP-dt)
                last=time.time()
                try:
                    a=call(MODELS[mi],c['v'],c['t'])
                    if len(a)/48000 < 0.05*len(c['t'])+0.25: raise RuntimeError('short %.2fs'%(len(a)/48000))
                    open(f,'wb').write(a); print(n,k,MODELS[mi],'%.1fs'%(len(a)/48000),c['t'][:30],flush=True); break
                except urllib.error.HTTPError as e:
                    msg=e.read().decode()[:300]; tries+=1
                    if e.code==429 and ('per_day' in msg.lower() or 'PerDay' in msg) or e.code in (400,404):
                        print('model',MODELS[mi],e.code,msg[:120],flush=True); mi+=1; tries=0
                        if mi>=len(MODELS): sys.exit('no model left')
                        continue
                    print('retry',e.code,msg[:100],flush=True); time.sleep(25 if tries<8 else 60); continue
                except Exception as e:
                    tries+=1; print('err',e,flush=True); time.sleep(8)
                    if tries>6: sys.exit('too many errors')
    print('ALL DONE')
