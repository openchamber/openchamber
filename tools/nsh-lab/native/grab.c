/* Read the mapped GTK client window directly from its private X server. */
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <png.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(int argc,char **argv) {
    if (argc!=3 && argc!=4) return 2;
    Display *d=XOpenDisplay(NULL);
    if (!d) return 2;
    Window w=strtoul(argv[1],NULL,10);
    XWindowAttributes a;
    if(!XGetWindowAttributes(d,w,&a)||a.map_state!=IsViewable||a.width<700||a.height<400) return 3;
    XImage *im=XGetImage(d,w,0,0,a.width,a.height,AllPlanes,ZPixmap);
    if (!im || im->red_mask!=0xff0000 || im->green_mask!=0xff00 || im->blue_mask!=0xff) return 4;
    unsigned char *pixels=malloc((size_t)a.width*a.height*3);
    int n=0,orange=0,blue=0,toolbar=0,rail=0,composer=0;
    for (int y=0;y<a.height;y++) for (int x=0;x<a.width;x++) {
        unsigned long v=XGetPixel(im,x,y)&0xffffff;
        if (v==0xfa6a27) orange++;
        if (v==0x1479dc) blue++;
        if ((v>>16)<190) {
            if (x<100 && y<45) toolbar++;
            if (x>a.width-40 && y>55 && y<330) rail++;
            if (x>920 && x<1070 && y>440 && y<510) composer++;
        }
        pixels[n++]=v>>16;
        pixels[n++]=v>>8;
        pixels[n++]=v;
    }
    int catalog=0;
    if (argc==4) {
        png_image ref={.version=PNG_IMAGE_VERSION};
        if (!png_image_begin_read_from_file(&ref,argv[3]) || ref.width!=1280 || ref.height!=800) return 6;
        ref.format=PNG_FORMAT_RGB;
        unsigned char *base=malloc(PNG_IMAGE_SIZE(ref));
        if (!base || !png_image_finish_read(&ref,NULL,base,0,NULL)) return 6;
        // Offline and Build (including both icons) move together with the title height.
        if (a.width==1280 && a.height==800) for (int y=335;y<620;y++) {
            int match=1;
            for (int i=0;match && i<20;i++) for (int c=0;c<3*138;c++) if (abs(pixels[3*((y+i)*1280+928)+c]-base[3*((458+i)*1280+928)+c])>8) {
                match=0;
                break;
            }
            if (match) { catalog=1; break; }
        }
        free(base);
    }
    png_image image={.version=PNG_IMAGE_VERSION,.width=a.width,.height=a.height,.format=PNG_FORMAT_RGB};
    if(!png_image_write_to_file(&image,argv[2],0,pixels,0,NULL)) return 5;
    printf("[%d,%d,%d,%d,%d,%d,%d,%d]\n",a.width,a.height,orange,blue,toolbar,rail,composer,catalog);
    free(pixels);
    XDestroyImage(im);
    XCloseDisplay(d);
    return 0;
}
