import json,re,sys,os
# 상급: ADV=1 환경변수 또는 --adv  →  src/eps_adv.txt · pcm_adv/ · ja/data/adv/   (= 중급(B2))
ADV=os.environ.get('ADV','')=='1' or '--adv' in sys.argv
while '--adv' in sys.argv: sys.argv.remove('--adv')
# 3단계 (2026-12-19~): C1=1 또는 --c1  →  src/eps_c1.txt · pcm_c1/ · ja/data/c1/   (= 상급(C1)), ADV 와 같이 못 씀
C1=os.environ.get('C1','')=='1' or '--c1' in sys.argv
while '--c1' in sys.argv: sys.argv.remove('--c1')
assert not (ADV and C1),'ADV=1 과 C1=1 은 같이 못 씀'
LV='c1' if C1 else 'adv' if ADV else ''   # 결과 폴더 이름 (ja/data/<LV>/)
# 2.3.12 시리즈: SER=trip 환경변수  →  src/eps_trip.txt · pcm_trip/ · ja/data/trip/  (빈 값 = 애니덕후 하루, 예전 그대로)
SER=os.environ.get('SER','').strip()
_tag='_'.join(x for x in (SER,LV) if x)
SRC=f'src/eps_{_tag}.txt' if _tag else 'src/eps.txt'
PCM=f'pcm_{_tag}' if _tag else 'pcm'
import pykakasi
K=pykakasi.kakasi()
def h(s): return ''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
def parse(path=None):
    eps={};cur=None
    for l in open(path or SRC,encoding='utf-8'):
        l=l.rstrip('\n')
        if not l or l.startswith('#'): continue
        if l.startswith('@'): cur=int(l[1:]); eps[cur]=[]; continue
        p=l.split('|'); assert len(p)==4,l
        eps[cur].append(dict(s=p[0],ja=p[1],kana=p[2],ko=p[3]))
    return eps
KAN=re.compile(r'[\u3400-\u9fff々〆]+')
def furi_ok(ja,kana):
    # 앱이 한자 위에 후리가나를 얹는 방식과 같게: 한자 덩어리 → (.+?), 나머지는 그대로 (가타카나→히라가나, 『』「」·공백 무시)
    ja=re.sub(r'[『』「」\s]','',ja); k=h(re.sub(r'[『』「」\s]','',kana))
    if not KAN.search(ja): return True
    pat=''.join('(.+?)' if KAN.fullmatch(t) else re.escape(h(t)) for t in re.split(r'([\u3400-\u9fff々〆]+)',ja) if t)
    return re.fullmatch(pat,k) is not None
STRIP=re.compile(r'[\s、。！？「」『』…・〜ー!?,.]')
if __name__=='__main__':
    eps=parse(); bad=0
    for n,ls in eps.items():
        for x in ls:
            a=STRIP.sub('',h(''.join(i['hira'] for i in K.convert(x['ja']))))
            b=STRIP.sub('',h(x['kana']))
            a=a.replace('えーあん','えーあん')
            if a!=b: bad+=1; print(n,'|',x['ja'],'\n   kakasi:',a,'\n   mine  :',b)
    print('diff',bad,'lines',sum(len(v) for v in eps.values()))
    fb=0
    for n,ls in eps.items():
        for x in ls:
            if not furi_ok(x['ja'],x['kana']): fb+=1; print('FURI',n,'|',x['ja'],'|',x['kana'])
    print('furigana mismatch',fb)
