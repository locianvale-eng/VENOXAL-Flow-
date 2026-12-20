#!/usr/bin/env python3
"""Writes examples/assets/walker.glb: a tiny rigged walking character (original, CC0) made of boxes, with a 1 s looping 'Walk' clip.
Used to test GLB + AnimationMixer rendering. Forward = +Z, feet at y=0, ~1.8 m tall."""
import json, struct, math, sys, os
out = sys.argv[1] if len(sys.argv) > 1 else 'examples/assets/walker.glb'
pos, nrm, idx = [], [], []
def box(cx, cy, cz, sx, sy, sz):
    """returns (first_vertex, count) of an axis aligned box centred at c, size s"""
    base = len(pos)
    faces = [((1,0,0),[(1,-1,-1),(1,1,-1),(1,1,1),(1,-1,1)]), ((-1,0,0),[(-1,-1,1),(-1,1,1),(-1,1,-1),(-1,-1,-1)]),
             ((0,1,0),[(-1,1,-1),(-1,1,1),(1,1,1),(1,1,-1)]), ((0,-1,0),[(-1,-1,1),(-1,-1,-1),(1,-1,-1),(1,-1,1)]),
             ((0,0,1),[(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]), ((0,0,-1),[(1,-1,-1),(-1,-1,-1),(-1,1,-1),(1,1,-1)])]
    first = len(idx)
    for n, vs in faces:
        b = len(pos)
        for v in vs: pos.append((cx+v[0]*sx/2, cy+v[1]*sy/2, cz+v[2]*sz/2)); nrm.append(n)
        idx.extend([b,b+1,b+2,b,b+2,b+3])
    return first, len(idx)-first
nodes, meshes, mats = [], [], [
  {"pbrMetallicRoughness":{"baseColorFactor":[0.9,0.25,0.2,1],"metallicFactor":0,"roughnessFactor":0.8}},
  {"pbrMetallicRoughness":{"baseColorFactor":[0.95,0.8,0.65,1],"metallicFactor":0,"roughnessFactor":0.8}},
  {"pbrMetallicRoughness":{"baseColorFactor":[0.15,0.2,0.45,1],"metallicFactor":0,"roughnessFactor":0.8}}]
prims = []  # (first,count,material)
def part(name, t, parent_children, shape, mat):
    f, c = box(*shape); prims.append((f, c, mat))
    meshes.append(("prim", len(prims)-1))
    nodes.append({"name": name, "translation": list(t), "mesh": len(prims)-1}); return len(nodes)-1
# hierarchy: root(0) -> torso, head, legL pivot, legR pivot, armL pivot, armR pivot
nodes.append({"name":"root","children":[]})
def add(name, t, shape, mat, parent=0):
    n = part(name, t, None, shape, mat); nodes[parent]["children"].append(n); return n
add("torso", (0,1.15,0), (0,0,0,0.5,0.7,0.28), 0)
add("head", (0,1.65,0), (0,0,0,0.28,0.28,0.28), 1)
def pivot(name, t):
    nodes.append({"name":name,"translation":list(t),"children":[]}); nodes[0]["children"].append(len(nodes)-1); return len(nodes)-1
legL, legR = pivot("legL",(-0.13,0.8,0)), pivot("legR",(0.13,0.8,0))
armL, armR = pivot("armL",(-0.33,1.45,0)), pivot("armR",(0.33,1.45,0))
for p, sh, m in [(legL,(0,-0.4,0,0.2,0.8,0.22),2),(legR,(0,-0.4,0,0.2,0.8,0.22),2),(armL,(0,-0.3,0,0.14,0.6,0.16),1),(armR,(0,-0.3,0,0.14,0.6,0.16),1)]:
    f, c = box(*sh); prims.append((f, c, m)); nodes.append({"name":nodes[p]["name"]+"_mesh","mesh":len(prims)-1}); nodes[p]["children"].append(len(nodes)-1)
# buffers
pb = b''.join(struct.pack('<3f',*p) for p in pos); nb = b''.join(struct.pack('<3f',*n) for n in nrm); ib = b''.join(struct.pack('<H',i) for i in idx)
ib += b'\x00'*((4-len(ib)%4)%4)
T = [i/12 for i in range(13)]  # 12 keys over 1 s
def rot_x(a): s,c = math.sin(a/2), math.cos(a/2); return (s,0,0,c)
sw = lambda ph, amp: [rot_x(amp*math.sin(2*math.pi*t+ph)) for t in T]
tb = b''.join(struct.pack('<f',t) for t in T)
chans = [(legL,sw(0,0.7)),(legR,sw(math.pi,0.7)),(armL,sw(math.pi,0.6)),(armR,sw(0,0.6))]
qb = b''.join(b''.join(struct.pack('<4f',*q) for q in qs) for _,qs in chans)
bin_ = bytearray()
def put(b):
    o = len(bin_); bin_.extend(b)
    while len(bin_)%4: bin_.append(0)
    return o, len(b)
po,pl = put(pb); no,nl = put(nb); io,il = put(ib[:len(idx)*2]); to,tl = put(tb); qo,ql = put(qb)
views = [{"buffer":0,"byteOffset":po,"byteLength":pl,"target":34962},{"buffer":0,"byteOffset":no,"byteLength":nl,"target":34962},
         {"buffer":0,"byteOffset":io,"byteLength":il,"target":34963},{"buffer":0,"byteOffset":to,"byteLength":tl},{"buffer":0,"byteOffset":qo,"byteLength":ql}]
mn = [min(p[i] for p in pos) for i in range(3)]; mx = [max(p[i] for p in pos) for i in range(3)]
acc = [{"bufferView":0,"componentType":5126,"count":len(pos),"type":"VEC3","min":mn,"max":mx},{"bufferView":1,"componentType":5126,"count":len(nrm),"type":"VEC3"},
       {"bufferView":3,"componentType":5126,"count":len(T),"type":"SCALAR","min":[0],"max":[1]}]
gl_meshes = []
for k,(f,c,m) in enumerate(prims):
    acc.append({"bufferView":2,"byteOffset":f*2,"componentType":5123,"count":c,"type":"SCALAR"})
    gl_meshes.append({"primitives":[{"attributes":{"POSITION":0,"NORMAL":1},"indices":len(acc)-1,"material":m}]})
samplers, channels = [], []
for k,(n,qs) in enumerate(chans):
    acc.append({"bufferView":4,"byteOffset":k*len(T)*16,"componentType":5126,"count":len(T),"type":"VEC4"})
    samplers.append({"input":2,"output":len(acc)-1,"interpolation":"LINEAR"}); channels.append({"sampler":k,"target":{"node":n,"path":"rotation"}})
g = {"asset":{"version":"2.0","generator":"venoxal make-walker-glb (CC0)"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":nodes,"meshes":gl_meshes,"materials":mats,
     "accessors":acc,"bufferViews":views,"buffers":[{"byteLength":len(bin_)}],"animations":[{"name":"Walk","samplers":samplers,"channels":channels}]}
js = json.dumps(g, separators=(',',':')).encode(); js += b' '*((4-len(js)%4)%4)
bn = bytes(bin_)+b'\x00'*((4-len(bin_)%4)%4)
glb = struct.pack('<4sII',b'glTF',2,12+8+len(js)+8+len(bn)) + struct.pack('<I4s',len(js),b'JSON')+js + struct.pack('<I4s',len(bn),b'BIN\x00')+bn
os.makedirs(os.path.dirname(out) or '.', exist_ok=True); open(out,'wb').write(glb); print('wrote',out,len(glb),'bytes')
