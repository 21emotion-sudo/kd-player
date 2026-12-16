import json,re,sys
import pykakasi
K=pykakasi.kakasi()
def h(s): return ''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
def parse():
    eps={};cur=None
    for l in open('src/eps.txt',encoding='utf-8'):
        l=l.rstrip('\n')
        if not l or l.startswith('#'): continue
        if l.startswith('@'): cur=int(l[1:]); eps[cur]=[]; continue
        p=l.split('|'); assert len(p)==4,l
        eps[cur].append(dict(s=p[0],ja=p[1],kana=p[2],ko=p[3]))
    return eps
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
