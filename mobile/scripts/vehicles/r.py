import base64,io,sys
from PIL import Image
from playwright.sync_api import sync_playwright
def go(f):
    with sync_playwright() as pw:
        b=pw.chromium.launch(args=["--enable-unsafe-swiftshader","--use-angle=swiftshader","--ignore-gpu-blocklist"]); p=b.new_page(); p.on("console",lambda m:m.type=="error" and print(m.text[:300])); p.set_content("<body></body>"); p.add_script_tag(path="out.js")
        f(lambda k,**o:Image.open(io.BytesIO(base64.b64decode(p.evaluate("([k,o])=>shot(k,o)",[k,o]).split(",")[1])))); b.close()
K=["car","van","truck","pickup","auto","scooter","bike","cycle"]
if __name__=="__main__":
    def t(s):
        W=Image.new("RGB",(1600,900),"#e8ebee")
        for i,k in enumerate(K):
            big=k in("car","van","truck","pickup"); im=s(k,size=400,h=300,yaw=35,pitch=17,span={"truck":15.5,"van":13.5,"pickup":13,"car":11.5,"auto":9.5}.get(k,7.6),fov=24,look=.9 if big else .8); W.paste(im,(400*(i%4),300*(i//4)),im)
            im=s(k,size=200,yaw=[0,30,60,120,200,250,300,330][i],pitch=48,span={"truck":7.4,"van":6.2,"pickup":6.2,"car":5.6,"auto":4.4}.get(k,3.3)); W.paste(im,(200*i,660),im)
        W.save("/tmp/v3/t.png")
    go(t)
