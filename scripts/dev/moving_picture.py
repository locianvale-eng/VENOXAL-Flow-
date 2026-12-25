# Test footage with a known motion: a textured picture that moves, zooms and turns; something hides it from second a to b.
# python moving_picture.py out.mp4 "[2.0,2.2]" -> out.mp4 and out.mp4.json (one 3x3 matrix per frame)
import cv2, numpy as np, subprocess, json, sys
rng=np.random.default_rng(3); W,H=960,540
big=cv2.resize(rng.integers(0,255,(180,240,3),np.uint8),(2400,1800),interpolation=cv2.INTER_CUBIC); big=cv2.GaussianBlur(big,(0,0),4)
hide=json.loads(sys.argv[2]) if len(sys.argv)>2 else [2.0,2.2]
p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','30','-i','-','-c:v','libx264','-crf','20','-pix_fmt','yuv420p',sys.argv[1]],stdin=subprocess.PIPE)
T=[]
for i in range(120):
    t=i/30; z=0.8*np.exp(0.18*t); a=0.15*np.sin(t*1.3); c=np.array([1200+150*np.sin(t*1.1),900+90*np.sin(t*1.7)])
    R=z*np.array([[np.cos(a),-np.sin(a)],[np.sin(a),np.cos(a)]]); M=np.eye(3); M[:2,:2]=R; M[:2,2]=np.array([W/2,H/2])-R@c
    P=np.eye(3); P[2,0]=1e-4*np.sin(t); M=P@M; T.append(M.tolist())
    f=cv2.warpPerspective(big,M,(W,H)); f=np.clip(f*(1+0.15*np.sin(t*2))+rng.normal(0,4,f.shape),0,255).astype(np.uint8)
    if hide[0]<=t<hide[1]: cv2.rectangle(f,(200,60),(760,480),(40,40,40),-1)
    p.stdin.write(f.tobytes())
p.stdin.close(); p.wait(); json.dump(T,open(sys.argv[1]+'.json','w'))
