"""Read-only ZIP/PAK audio inventory. Writes a deduplicated corpus for decoding.

Usage: python tools/inventory-audio.py /path/to/games --output /path/to/audit
Includes nested bilingual ZIPs and loose audio. No game code is executed.
"""
import argparse, hashlib, io, json, re, struct, zipfile, zlib
from collections import Counter
from pathlib import Path

SUPPORTED={'wav','ogg','ym','mod','it','xm','s3m'}
OTHER={'mp3','mp2','flac','aac','m4a','opus','aif','aiff','au','wma','mid','midi','mo3','mtm','stm','669','amf','med','pt3','pt2','vt2','vtx','ay'}
NONAUDIO={'txt','md','json','ini','inf','gs','map','tga','png','bmp','jpg','jpeg','gif','fnt','gam','bak','db'}
def candidate(name):
    base=name.rsplit('/',1)[-1]
    if not re.match(r'^\s*[+]?\d',base): return False
    ext=base.rsplit('.',1)[-1].lower() if '.' in base else ''
    return ext in SUPPORTED|OTHER or ext not in NONAUDIO and re.search(r'(^|/)(music|samples|sounds|audio|sfx)/',name)
def pak_members(data):
    if len(data)<24: raise ValueError('Truncated PAK')
    magic,count,offset,packed,size,checksum=struct.unpack_from('<6I',data)
    if magic not in (0x014b4150,0x024b4150): raise ValueError('Unknown/protected PAK')
    directory=data[offset:offset+packed]
    if sum(directory)&0xffffffff != checksum: raise ValueError('PAK checksum mismatch')
    fat=zlib.decompress(directory)
    if len(fat)!=size or count>100000: raise ValueError('Invalid PAK directory')
    pos=0;seen=0
    while pos<len(fat):
        flags,start,packed,length=struct.unpack_from('<4I',fat,pos)
        end=fat.index(0,pos+16);name=fat[pos+16:end].decode('latin1').replace('\\','/').lower();pos=end+1;seen+=1
        if not candidate(name): continue
        payload=data[start:start+packed] if flags&1 else data[start:start+length]
        if flags&1 and length: payload=zlib.decompress(payload)
        if len(payload)!=length: raise ValueError('Truncated PAK audio '+name)
        yield name,payload
    if seen!=count: raise ValueError('PAK count mismatch')

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('library',type=Path);ap.add_argument('--output',type=Path,required=True);args=ap.parse_args()
    root=args.library.resolve();out=args.output.resolve();(out/'corpus').mkdir(parents=True,exist_ok=True)
    assets={};packages=[];errors=[];loose=[]
    def add(data,name,owner,container):
        digest=hashlib.sha256(data).hexdigest();ext=name.rsplit('.',1)[-1] if '.' in name else 'unknown';key=digest+'.'+ext
        if key not in assets:
            (out/'corpus'/key).write_bytes(data)
            assets[key]={'file':key,'sha256':digest,'extension':ext,'bytes':len(data),'references':[]}
        ref={'package':owner,'container':container,'path':name}
        assets[key]['references'].append(ref);return key
    def scan(data,name,owner,depth=0):
        if depth>4: raise ValueError('Nested archive limit')
        found=[]
        if name.lower().endswith('.pak'):
            for path,payload in pak_members(data): found.append(add(payload,path,owner,name))
        else:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                for entry in archive.infolist():
                    path=entry.filename.replace('\\','/').lower()
                    if entry.is_dir() or path.startswith('__macosx/'): continue
                    if path.endswith(('.zip','.pak')):
                        try: found.extend(scan(archive.read(entry),name+'!'+path,owner,depth+1))
                        except Exception as exc: errors.append({'package':owner,'container':name+'!'+path,'error':str(exc)})
                    elif candidate(path): found.append(add(archive.read(entry),path,owner,name))
        return found
    inputs=sorted(p for p in root.rglob('*') if p.is_file())
    archives=[p for p in inputs if p.suffix.lower() in ('.zip','.pak')]
    for i,path in enumerate(archives):
        relative=path.relative_to(root).as_posix();data=path.read_bytes()
        row={'path':relative,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)}
        try: row['audio']=scan(data,relative,relative)
        except Exception as exc: row['error']=str(exc);errors.append({'package':relative,'error':str(exc)})
        packages.append(row)
        if i%20==0 or i==len(archives)-1: print(json.dumps({'scanned':i+1,'total':len(archives),'uniqueAudio':len(assets),'errors':len(errors)}),flush=True)
    for path in inputs:
        relative=path.relative_to(root).as_posix().lower()
        if path.suffix.lower() not in ('.zip','.pak') and candidate(relative): loose.append(add(path.read_bytes(),relative,relative,'loose'))
    report={'root':str(root),'scope':'All ZIP/PAK distributions recursively, including bilingual members and archived variants; distribution contents, not a gameplay coverage claim.','packages':packages,'assets':list(assets.values()),'loose':loose,'errors':errors,'summary':{'packages':len(packages),'uniqueAudio':len(assets),'formats':dict(sorted(Counter(a['extension'] for a in assets.values()).items())),'errors':len(errors)}}
    (out/'inventory.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    print(json.dumps(report['summary']),flush=True)
if __name__=='__main__': main()
