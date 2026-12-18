"""Save the adapter's inline artifact on the machine issuing the request."""
from pathlib import Path
import argparse,base64,hashlib,json,sys

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out",type=Path,required=True)
    args=cli.parse_args()
    doc=json.loads(sys.stdin.buffer.read(16*1024*1024))
    data=base64.b64decode(doc.pop("image"),validate=True)
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or hashlib.sha256(data).hexdigest()!=doc["png"]:
        raise ValueError("native capture digest mismatch")
    with args.out.open("xb") as f: f.write(data)
    print(json.dumps(dict(doc,path=str(args.out.absolute()))))

if __name__=="__main__": main()
