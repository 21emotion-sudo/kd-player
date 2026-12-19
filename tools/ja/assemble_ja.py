import json,os,sys,subprocess,numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from build import parse,ADV,C1,LV,PCM,SER
from hangul import conv
SR=24000
CH={'haru':{'ja':'ハル','ko':'하루'},'mio':{'ja':'ミオ','ko':'미오'},'kenta':{'ja':'ケンタ','ko':'켄타'},'clerk':{'ja':'店員','ko':'점원'},'staff':{'ja':'スタッフ','ko':'스태프'},'guide':{'ja':'町のおじいさん','ko':'동네 할아버지'},'seiyu':{'ja':'声優','ko':'성우'},'artist':{'ja':'作家さん','ko':'작가님'},'passer':{'ja':'カメラの人','ko':'카메라 든 사람'},
    # 2.3.12 출장 시리즈 (SER=trip)
    'daon':{'ja':'ダオン','ko':'다온'},'driver':{'ja':'運転手さん','ko':'택시 기사'},'front':{'ja':'フロント','ko':'호텔 프런트'},'uketsuke':{'ja':'受付の人','ko':'안내 직원'},'mori':{'ja':'森川さん','ko':'모리카와'},'takagi':{'ja':'高木課長','ko':'다카기 과장'},'hayase':{'ja':'早瀬くん','ko':'하야세'},'tenin':{'ja':'店員','ko':'점원'}}
# 시리즈마다 제목·소개·주인공 (index.json 에 들어감 – 앱의 일본어 '내 역할 선택')
SERIES={'':dict(title='애니덕후 하루의 성지 여행',ja='アニオタ・ハルの聖地の旅',hero='haru',desc='애니 『きらめき坂のソラ』를 사랑하는 내가(하루) 온라인 친구 미오를 만나러 떠나요. 굿즈 쇼핑, 성지순례, 콜라보 카페, 성우 이벤트, 애니송 노래방, 동인 이벤트, 코스프레까지 덕질하며 바로 쓰는 일본어를 들어 보세요. 일본어 · 히라가나 · 한글 발음 · 해석을 같이 볼 수 있어요.'),
        'trip':dict(title='첫 일본 출장 · 다온의 비즈니스 일본어',ja='ダオンの初めての出張',hero='daon',desc='회사원인 내가(다온) 처음으로 일본 거래처에 출장을 가요. 택시·호텔 체크인, 명함 교환, 제품 설명 회의, 공장 견학, 이자카야 환영회까지 일하면서 바로 쓰는 비즈니스 일본어를 들어 보세요. 일본어 · 히라가나 · 한글 발음 · 해석을 같이 볼 수 있어요.')}
TEMPO={'Achird':0.95}
def trim(a,th=300):
    idx=np.where(np.abs(a)>th)[0]
    if len(idx)==0: return a
    s=max(0,idx[0]-int(.03*SR)); e=min(len(a),idx[-1]+int(.08*SR)); a=a[s:e].astype(np.float64)
    f=min(int(.02*SR),len(a)//2); r=np.linspace(0,1,f); a[:f]*=r; a[len(a)-f:]*=r[::-1]
    return a.astype(np.int16)
def tempo(raw,v,tp):
    if tp==1.0: return raw
    return subprocess.run(['ffmpeg','-loglevel','error','-f','s16le','-ar',str(SR),'-ac','1','-i','-','-af',f'atempo={tp}','-f','s16le','-ar',str(SR),'-ac','1','-'],input=raw,capture_output=True,check=True).stdout
z=lambda s: np.zeros(int(SR*s),np.int16)
def marimba(f,ms,tau=.12,amp=6000):
    tt=np.arange(int(SR*ms/1000))/SR; x=(np.sin(2*np.pi*f*tt)+0.25*np.sin(2*np.pi*4*f*tt)*np.exp(-tt/.02))*np.exp(-tt/tau)*amp
    n=int(SR*.003); x[:n]*=np.linspace(0,1,n); return x
chime=np.concatenate([marimba(784,130)[:int(SR*.11)],marimba(1175,350)]).astype(np.int16)
root=sys.argv[1]+('/'+SER if SER else ''); out=f'{root}/{LV}' if LV else root; os.makedirs(out,exist_ok=True)   # 중급(B2)은 ja/data/adv/, 상급(C1)은 ja/data/c1/ 에
ONLY=[int(x) for x in sys.argv[2:]]   # 매일 제작: 새 Day만 만들고, 목록(index.json)은 out에 있는 epNN.json 전부로
eps=parse(); idx=[]
for n,ls in eps.items():
    if ONLY and n not in ONLY: continue
    d=f'{PCM}/{n:02d}'; cs=json.load(open(f'{d}/chunks.json'))
    parts=[z(.3)]; pos=lambda: sum(len(p) for p in parts)/SR
    lines=[]; prev=None
    for k,c in enumerate(cs):
        x=ls[c['i']]; raw=open(f'{d}/c{k:03d}.pcm','rb').read()
        tp=(1.0 if LV else TEMPO.get(c['v'],0.92)) if x['s'] not in ('E','W') else 0.95   # B2·C1 은 원래 속도
        a=trim(np.frombuffer(tempo(raw[:len(raw)//2*2],c['v'],tp),np.int16))
        if prev is not None:
            gap=0.42 if LV else 0.55
            if prev in ('T',) : gap=0.9
            if (x['s']=='D' and prev!='D') or (x['s']=='E' and prev!='E') or (x['s']=='W' and prev!='W'): parts.append(z(.5)); parts.append(chime); gap=0.6
            elif x['s'] in ('E','W'): gap=0.9
            parts.append(z(gap))
        t0=pos(); parts.append(a); t1=pos()
        lines.append(dict(s=x['s'],ja=x['ja'],kana=x['kana'],kr=conv(x['kana']),ko=x['ko'],t0=round(max(0,t0-0.12),2),t1=round(t1+0.15,2)))
        prev=x['s']
    parts.append(z(1.0))
    raw=np.concatenate(parts).tobytes(); name=f'ep{n:02d}.mp3'
    subprocess.run(['ffmpeg','-y','-loglevel','error','-f','s16le','-ar',str(SR),'-ac','1','-i','-','-af','highpass=f=60,volume=0.92,alimiter=limit=0.90:level=false','-c:a','libmp3lame','-q:a','5',f'{out}/{name}'],input=raw,check=True)
    T=ls[0]; used={x['s'] for x in ls}
    ep=dict(n=n,ja=T['ja'],kana=T['kana'],ko=T['ko'],audio=name,dur=round(len(raw)/2/SR,1),chars={k:v for k,v in CH.items() if k in used},lines=lines)
    if ADV: ep['adv']=1
    if C1: ep['c1']=1
    json.dump(ep,open(f'{out}/ep{n:02d}.json','w'),ensure_ascii=False,separators=(',',':'))
    print(name,'%.1fs'%ep['dur'],os.path.getsize(f'{out}/{name}')//1024,'KB')
import glob
for f in sorted(glob.glob(f'{out}/ep[0-9][0-9]*.json')):
    e=json.load(open(f,encoding='utf-8')); idx.append(dict(n=e['n'],ja=e['ja'],ko=e['ko'],dur=e['dur']))
idx.sort(key=lambda x:x['n'])
IP=f'{root}/index.json'; old=json.load(open(IP,encoding='utf-8')) if os.path.exists(IP) else {}
if LV:   # B2: index.json 의 "adv" 목록만, C1: "c1" 목록만 바꾸고 나머지는 그대로
    assert old,'B2·C1 은 중급 index.json 이 있는 out 에 만든다'
    old[LV]=idx; J=old
else:     # 중급(B1): eps 를 다시 쓰되, B2·C1 목록("adv"·"c1")은 지키기
    J=dict(SERIES[SER],eps=idx)
    for k in ('adv','c1'):
        if k in old: J[k]=old[k]
json.dump(J,open(IP,'w'),ensure_ascii=False,indent=0)
