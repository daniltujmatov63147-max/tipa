"""Собирает открытые плейлисты Deezer, которые люди назвали грустными, спокойными или весёлыми.
Запуск: python3 scripts/moods-collect.py папка, потом node scripts/moods-pack.mjs папка. Идёт минут пятнадцать."""
import sys, random
OUT=sys.argv[1]
import json,re,time,urllib.request,urllib.parse,concurrent.futures as cf,threading
Q={'sad':["грустные песни","грустный рэп","грусть","грустное","грустная музыка","грустные треки","грустный плейлист","депрессия","депрессивное","плакать","поплакать","слёзы","тоска","печаль","разбитое сердце","расставание","sad songs","sad rap","sad","sad russian","sadness","sad vibes","sad playlist","heartbreak","breakup songs","crying","cry songs","depressed","depression","sad indie","sad pop","sad rock","sad hip hop","sad boy","sad phonk","sad love songs","melancholy","melancholic","меланхолия","sad music","emo rap sad","sad hours","triste","chansons tristes","musique triste","traurig","canciones tristes","tristeza","sad edm","sad trap","грустный рок","больно","одиночество","lonely"],
'calm':["спокойная музыка","спокойное","расслабон","chill","chill rap","chill vibes","relax","чилл","для сна","calm","chill pop","chill hits","lofi","acoustic chill","спокойный рэп","релакс","chill hip hop","evening chill"],
'up':["весёлые песни","веселые песни","веселое","веселая музыка","вечеринка","тусовка","party","party hits","party rap","happy","happy songs","happy pop","feel good","good mood","good vibes","хорошее настроение","для настроения","тренировка","спорт","workout","gym","gym rap","hype","hype rap","качает","кач","бодрое","бодрый рэп","дискотека","танцевальная","dance party","club","клуб","клубняк","phonk","phonk gym","drift phonk","rage rap","в машину","басс","bass boosted","pump up","energy","motivation","fete","soirée","fiesta","running","бег","русская вечеринка","русский рэп качает","hard rap","turn up","pregame","feel good hits","summer party"]}
lock=threading.Lock(); last=[0]
def get(u):
    for k in range(6):
        with lock:
            d=last[0]+.115-time.time()
            if d>0: time.sleep(d)
            last[0]=time.time()
        try:
            j=json.load(urllib.request.urlopen(u,timeout=20))
            if 'error' in j:
                if j['error'].get('code')==4: time.sleep(2); continue
                return None
            return j
        except Exception: time.sleep(1)
def run():
    P={}
    jobs=[(c,q,i) for c in Q for q in Q[c] for i in (0,100)]
    def f(x):
        c,q,i=x; return c,q,get("https://api.deezer.com/search/playlist?limit=100&index=%d&q=%s"%(i,urllib.parse.quote(q)))
    with cf.ThreadPoolExecutor(12) as ex:
        for c,q,j in ex.map(f,jobs):
            for d in (j or {}).get('data',[]):
                if 8<=d['nb_tracks']<=500: P.setdefault(d['id'],dict(id=d['id'],t=d['title'],n=d['nb_tracks'],u=d['user']['id'],c=set()))['c'].add(c)
    L=[{**p,'c':sorted(p['c'])} for p in P.values()]
    json.dump(L,open(OUT+'/lists.json','w'),ensure_ascii=False); print(len(L))
run()
R={'sad':r'груст|депрес|плак|сл[её]з|тоск|печал|разбит|расстав|одинок|больно|\bsad|heartbr|break ?up|\bcry|depress|melanch|меланх|trist|traurig|lonely',
'calm':r'спокой|расслаб|chill|чилл?|relax|релакс|calm|lo-?fi|для сна',
'up':r'вес[её]л|вечерин|тусов|party|happy|feel ?good|good (mood|vibes)|настроени|трениров|спорт|workout|\bgym|hype|кач|бодр|дискотек|diskotek|танц|dance|club|клуб|phonk|фонк|rage|машин|басс|bass|pump|energ|энерг|motivat|fete|fête|soir[ée]e|fiesta|running|\bбег|turn up|pregame|hits'}
R={k:re.compile(v,re.I) for k,v in R.items()}
L=json.load(open(OUT+'/lists.json')); out=[]
for p in L:
    c=[k for k in R if R[k].search(p['t'])]
    if len(c)==1 and c==p['c']: out.append({**p,'c':c[0]})
random.seed(2); random.shuffle(out)
cyr=lambda p:bool(re.search('[а-я]',p['t'],re.I))
seen={};pick=[]
for p in sorted(out,key=lambda p:not cyr(p)):
    n=seen.get(p['c'],0)
    if n<{'sad':3000,'calm':900,'up':2600}[p['c']]: seen[p['c']]=n+1; pick.append(p)
print(len(out),seen,sum(map(cyr,pick)),flush=True)
def f(p):
    j=get('https://api.deezer.com/playlist/%d/tracks?limit=400'%p['id'])
    return {**p,'tr':[(t['id'],t['title'],t['artist']['name'],t.get('duration'),t.get('rank')) for t in (j or {}).get('data',[])]}
with open(OUT+'/data.jsonl','w') as o, cf.ThreadPoolExecutor(12) as ex:
    for i,r in enumerate(ex.map(f,pick)):
        o.write(json.dumps(r,ensure_ascii=False)+'\n')
        if i%200==0: o.flush(); print(i,flush=True)
print('done',flush=True)
