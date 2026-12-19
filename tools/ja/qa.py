import json,os,sys,base64,io,wave,urllib.request,difflib,re,time
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from build import parse,ADV,C1,PCM,SER
def wav(raw):
    b=io.BytesIO(); w=wave.open(b,'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(raw); w.close(); return b.getvalue()
def ask(raw):
    body={"contents":[{"parts":[{"inlineData":{"mimeType":"audio/wav","data":base64.b64encode(wav(raw)).decode()}},{"text":"Transcribe this audio exactly. Write Japanese speech ONLY in hiragana (katakana words in katakana, no kanji). Write Korean speech in Hangul. Output only the transcription."}]}],"generationConfig":{"temperature":0}}
    req=urllib.request.Request('https://generativelanguage.googleapis.com/v1beta/models/'+os.environ.get('QM','gemini-3.8-flash')+':generateContent',data=json.dumps(body).encode(),headers={'Content-Type':'application/json','x-goog-api-key':'dummy'})
    with urllib.request.urlopen(req,timeout=120) as r: j=json.load(r)
    return ''.join(p.get('text','') for p in j['candidates'][0]['content']['parts'])
H=lambda s:''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
N=lambda s:re.sub(r'[\s、。！？!?,.「」『』…・〜ー\-"\'()]','',H(s))
eps=parse(); res=[]
for n in [int(a) for a in sys.argv[1:]] or sorted(eps):
    cs=json.load(open(f'{PCM}/{n:02d}/chunks.json'))
    for k,c in enumerate(cs):
        x=eps[n][c['i']]; raw=open(f'{PCM}/{n:02d}/c{k:03d}.pcm','rb').read()
        for t in range(4):
            try: got=ask(raw); break
            except Exception as e: time.sleep(10); got='ERR '+str(e)
        want=x['kana']
        if x['s']=='T': want=f'だい{n}わ '+want
        if x['s']=='E': want=want.replace('〜','なになに')+x['ko']
        if x['s']=='W': want=want+re.sub(r'\s*\(.*?\)','',x['ko'])
        r=difflib.SequenceMatcher(None,N(want),N(got)).ratio()
        res.append(dict(n=n,k=k,r=round(r,2),want=want,got=got.strip()))
        if r<0.85: print(n,k,'%.2f'%r,'| want',want,'| got',got.strip(),flush=True)
json.dump(res,open('qa_'+(SER+'_' if SER else '')+('c1_' if C1 else 'adv_' if ADV else '')+'_'.join(sys.argv[1:])+'.json','w'),ensure_ascii=False,indent=0)
print('checked',len(res),'low',sum(1 for x in res if x['r']<0.85))
