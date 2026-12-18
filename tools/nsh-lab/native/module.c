/* Emit NSH 0.9.0 split module bytecode; no evaluation or native module loading. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"

static int init(JSContext *ctx, JSModuleDef *m) { return 0; }
static JSModuleDef *load(JSContext *ctx, const char *name, void *opaque) {
    return JS_NewCModule(ctx, name, init);
}
int main(int argc,char **argv) {
    if (argc!=4) return 2;
    FILE *in=fopen(argv[1],"rb");
    if (!in || fseek(in,0,SEEK_END)) return 2;
    long n=ftell(in);
    if (n<0 || n>64000000) return 2;
    rewind(in);
    char *s=calloc(n+1,1);
    if (!s || fread(s,1,n,in)!=(size_t)n) return 2;
    fclose(in);
    JSRuntime *rt=JS_NewRuntime();
    JS_SetModuleLoaderFunc(rt,NULL,load,NULL);
    JSContext *ctx=JS_NewContext(rt);
    JSValue mod=JS_Eval(ctx,s,n,argv[1],JS_EVAL_TYPE_MODULE|JS_EVAL_FLAG_COMPILE_ONLY);
    if (JS_IsException(mod)) {
        JSValue error=JS_GetException(ctx);
        fprintf(stderr,"%s: %s\n",argv[1],JS_ToCString(ctx,error));
        return 2;
    }
    size_t bytes=0;
    int flags=JS_WRITE_OBJ_BYTECODE|JS_WRITE_OBJ_STRIP_SOURCE;
    if (atoi(argv[3])) flags|=JS_WRITE_OBJ_STRIP_DEBUG;
    unsigned char *data=JS_WriteObject(ctx,&bytes,mod,flags);
    FILE *out=fopen(argv[2],"wb");
    if (!data || !bytes || !out || fwrite(data,1,bytes,out)!=bytes || fclose(out)) return 2;
    js_free(ctx,data);
    JS_FreeValue(ctx,mod);
    JS_FreeContext(ctx);
    JS_FreeRuntime(rt);
    free(s);
}
