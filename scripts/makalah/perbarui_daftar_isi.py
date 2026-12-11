import sys, time, subprocess, uno
from com.sun.star.beans import PropertyValue
src, pdf = sys.argv[1], sys.argv[2]
proc = subprocess.Popen(["soffice", "--headless", "--norestore", "--invisible",
    "-env:UserInstallation=file:///tmp/lo-profile-makalah",
    "--accept=socket,host=127.0.0.1,port=2002;urp;"])
ctx = None
for _ in range(60):
    try:
        local = uno.getComponentContext()
        res = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
        ctx = res.resolve("uno:socket,host=127.0.0.1,port=2002;urp;StarOffice.ComponentContext"); break
    except Exception: time.sleep(1)
def pv(n, v):
    p = PropertyValue(); p.Name = n; p.Value = v; return p
desk = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
url = uno.systemPathToFileUrl(src)
doc = desk.loadComponentFromURL(url, "_blank", 0, (pv("Hidden", True),))
idx = doc.getDocumentIndexes()
for i in range(idx.getCount()): idx.getByIndex(i).update()
doc.refresh()
for i in range(idx.getCount()): idx.getByIndex(i).update()
doc.storeToURL(url, (pv("FilterName", "MS Word 2007 XML"),))
doc.storeToURL(uno.systemPathToFileUrl(pdf), (pv("FilterName", "writer_pdf_Export"),))
print("indexes", idx.getCount(), "pages", doc.getCurrentController().getPageCount() if hasattr(doc.getCurrentController(),'getPageCount') else '?')
doc.close(True)
try: desk.terminate()
except Exception: pass
proc.wait(timeout=30)
