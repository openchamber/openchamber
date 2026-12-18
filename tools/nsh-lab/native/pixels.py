from ctypes import *
import sys
lib=CDLL('libgdk_pixbuf-2.0.so.0');load=lib.gdk_pixbuf_new_from_file;load.restype=c_void_p;get=lib.gdk_pixbuf_get_pixels;get.restype=c_void_p
def pixels(path):
 p=c_void_p(load(path.encode(),None));assert p and lib.gdk_pixbuf_get_n_channels(p)==3
 return string_at(get(p),1280*800*3)
def region(pic,x,y,w,h):return b''.join(pic[3*(i*1280+x):3*(i*1280+x+w)] for i in range(y,y+h))
if __name__=='__main__':
 from gtk_frame import reference_frame
 base=pixels(str(reference_frame));ref=region(base,928,458,138,20)
 for path in sys.argv[1:]:
  pic=pixels(path);print(path,min((sum(a!=b for a,b in zip(ref,region(pic,928,y,138,20))),y) for y in range(440,492)),sum(v<180 for v in region(pic,0,326,270,160)[::3]))
  for y in range(330,430):
   row=''.join('#' if v<155 else ' ' for v in region(pic,0,y,175,1)[::3]);
   if row.strip():print(row.rstrip())
