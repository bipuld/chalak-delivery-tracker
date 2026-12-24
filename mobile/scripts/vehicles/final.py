import sys; sys.path.insert(0,'/tmp/v3')
from r import go,K
from PIL import Image
import os,base64,io,json
A="/home/claude/chalak/mobile/assets/vehicles/"; os.makedirs(A,exist_ok=True); N=24; S=104
def t(s):
    sheets={}
    for k in K:
        im=s(k,size=1280,h=880,yaw=36,pitch=15,span={"truck":14.6,"van":12.4,"pickup":12.4,"car":10.8,"auto":8.6}.get(k,7.2),fov=24,look={"truck":1.2,"van":.95,"pickup":.8,"car":.7,"auto":.95}.get(k,.88),shadow=.26)
        im.resize((640,440),Image.LANCZOS).save(A+k+".webp",quality=86,method=6)
        W=Image.new("RGBA",(S*N,S))
        for i in range(N):
            f=s(k,size=S*3,yaw=i*360/N-90,pitch=48,span={"truck":7.2,"van":6.1,"pickup":6.1,"car":5.7,"auto":4.5}.get(k,3.5),look={"truck":.9,"van":.8}.get(k,.62),shadow=.3).resize((S,S),Image.LANCZOS); W.paste(f,(S*i,0))
        b=io.BytesIO(); W.save(b,"WEBP",quality=80,method=6,alpha_quality=80); sheets[k]="data:image/webp;base64,"+base64.b64encode(b.getvalue()).decode(); print(k,os.path.getsize(A+k+".webp")//1024,len(b.getvalue())//1024)
    open("/home/claude/chalak/mobile/scripts/vehicles3d.json","w").write(json.dumps(sheets))
    print(sum(map(len,sheets.values()))//1024,"KB sheets")
go(t)
W=Image.new("RGB",(1280,300),"#e8ebee")
for i,k in enumerate(["car","scooter"]):
    im=Image.open(A+k+".webp").resize((320,220)); W.paste(im,(330*i,0),im)
import json as j
d=j.load(open("/home/claude/chalak/mobile/scripts/vehicles3d.json"))
for y,k in enumerate(["van","bike"]):
    im=Image.open(io.BytesIO(base64.b64decode(d[k].split(",")[1]))).resize((52*24,52)); W.paste(im,(10,192+y*54),im)
W.save("/tmp/v3/t.png")
