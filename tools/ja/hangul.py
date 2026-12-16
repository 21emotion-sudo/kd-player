# kana -> 한글 발음 (학습자용: 장음은 '-', っ=ㅅ받침, ん=ㄴ받침, 조사 は/へ/を = 와/에/오)
T={}
rows={'':'아이우에오','k':'카키쿠케코','g':'가기구게고','s':'사시스세소','z':'자지즈제조','t':'타치츠테토','d':'다지즈데도','n':'나니누네노','h':'하히후헤호','b':'바비부베보','p':'파피푸페포','m':'마미무메모','r':'라리루레로'}
kana={'':'あいうえお','k':'かきくけこ','g':'がぎぐげご','s':'さしすせそ','z':'ざじずぜぞ','t':'たちつてと','d':'だぢづでど','n':'なにぬねの','h':'はひふへほ','b':'ばびぶべぼ','p':'ぱぴぷぺぽ','m':'まみむめも','r':'らりるれろ'}
V='aiueo'
for c in kana:
    for i,ch in enumerate(kana[c]): T[ch]=(rows[c][i],V[i])
T.update({'や':('야','a'),'ゆ':('유','u'),'よ':('요','o'),'わ':('와','a'),'を':('오','o'),'ぁ':('아','a'),'ぃ':('이','i'),'ぅ':('우','u'),'ぇ':('에','e'),'ぉ':('오','o'),'ゔ':('부','u')})
Y={'ゃ':('ㅑ','a'),'ゅ':('ㅠ','u'),'ょ':('ㅛ','o')}
CHO='ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'; JUNG='ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
def dec(s): c=ord(s)-0xAC00; return c//588,(c%588)//28,c%28
def comp(a,b,c=0): return chr(0xAC00+a*588+b*28+c)
def hira(s): return ''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
def conv_word(w):
    w=hira(w); out=[]; vs=[]; i=0
    while i<len(w):
        ch=w[i]; nx=w[i+1] if i+1<len(w) else ''
        if ch in T and nx in Y:
            base,_=T[ch]; ch0,_,_=dec(base); syl=comp(ch0,JUNG.index(Y[nx][0])); 
            if base in '지치' : syl=comp(ch0,JUNG.index({'ゃ':'ㅏ','ゅ':'ㅜ','ょ':'ㅗ'}[nx]))
            out.append(syl); vs.append(Y[nx][1]); i+=2; continue
        if ch in 'っッ': out.append('ㅅ'); vs.append(''); i+=1; continue
        if ch=='ん': out.append('ㄴ'); vs.append(''); i+=1; continue
        if ch=='ー': out.append('-'); vs.append(''); i+=1; continue
        if ch in T:
            k,v=T[ch]; pv=vs[-1] if vs else ''
            if pv and ((ch=='う' and pv in 'ou') or (ch=='い' and pv in 'ei') or (ch=='あ' and pv=='a') or (ch=='え' and pv=='e') or (ch=='お' and pv=='o')) and not (ch=='い' and pv=='i' and False):
                out.append('-'); vs.append(''); i+=1; continue
            out.append(k); vs.append(v); i+=1; continue
        out.append(ch); vs.append(''); i+=1
    # attach batchim
    res=[]
    for x in out:
        if x in ('ㅅ','ㄴ') and res and 0xAC00<=ord(res[-1][-1])<=0xD7A3 and dec(res[-1][-1])[2]==0:
            a,b,_=dec(res[-1][-1]); res[-1]=res[-1][:-1]+comp(a,b,19 if x=='ㅅ' else 4)
        elif x=='ㅅ': res.append('ㅅ')
        elif x=='ㄴ': res.append('은')
        else: res.append(x)
    return ''.join(res)
PART={'は':'와','へ':'에','を':'오'}
def conv(kana):
    toks=kana.split(' '); out=[]
    for t in toks:
        if not t: continue
        core=t.strip('、。！？「」…・〜!?'); 
        if core in PART:
            out.append(t.replace(core,PART[core])); continue
        out.append(conv_word(t))
    s=' '.join(out)
    return s.replace('、',',').replace('。','.').replace('！','!').replace('？','?').replace('「','"').replace('」','"').replace('〜','~').replace('・',' ')
if __name__=='__main__':
    for k in ['はじめまして。 よろしく おねがい します。','ありがとう ございます','じゅっぷん くらい です ね。','しょうち しました。','ひがわり ていしょく を ひとつ','きょう は さかな です。','スーツケース','ちょっと いい です か','いらっしゃいませ。 にめいさま です か。','おいしい','きれい','がいへき','せんせい','ふつう','じゅうにじ','シーあん','ウーロンちゃ','こんにちは']: print(k,'→',conv(k))
