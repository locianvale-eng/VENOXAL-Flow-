/** Element `sun`: real light for a day and an hour: the night side with its city lights, long shadows of the real mountains, warm low light. */
export const SUN = `uniform vec2 uUnder; uniform float uShow,uLights,uNearby;
vec3 onBall(vec2 p){ return vec3(cos(p.y)*cos(p.x),cos(p.y)*sin(p.x),sin(p.y)); }
void main(){ o=vec4(0.); if(!place()) return; vec3 s=onBall(uUnder); float up=dot(onBall(ll),s); /* sine of the height of the sun */
  float night=1.-smoothstep(-.15,.1,up), low=smoothstep(-.05,.03,up)*(1.-smoothstep(.03,.34,up)); float shade=0., lit=0.;
  if(uNearby>.5&&up>-.03){ float H=ll.x-uUnder.x; vec2 to=normalize(vec2(-sin(H)*cos(uUnder.y),-(cos(ll.y)*sin(uUnder.y)-sin(ll.y)*cos(uUnder.y)*cos(H)))+1e-6); /* east, south: towards the sun */
    float el=max(up,.02), tn=el/sqrt(1.-el*el), h=metres(mc), m=EARTH*cos(ll.y), st=max(mpp*1.6,25.), d=st*(.7+.5*h1(floor(scr))), dark=0.;
    for(int i=0;i<20;i++){ float hh=metres(mc+to*d/m)-h-d*tn; dark=max(dark,hh/(d*.05+st*.5)); d=d*1.23+st*.35; } shade=clamp(dark,0.,1.);
    vec2 g=slope(1.4); vec3 n=normalize(vec3(-g.x,-g.y,1.)), l=vec3(to*sqrt(1.-el*el),el); float f=max(dot(n,l),0.)/el; lit=clamp(f-1.,0.,1.8); shade=max(shade,clamp(1.-f,0.,1.)*.9); shade*=smoothstep(-.03,.03,up)*(1.-smoothstep(.75,1.,up)*.5); }
  vec3 c=vec3(.012,.022,.07); float a=max(night*.86,shade*.62*(1.-night)); vec3 col=mix(vec3(.05,.07,.16),c,night);
  vec3 warm=vec3(1.,.52,.16); float wa=low*(.15+.2*clamp(lit,0.,1.))*(1.-shade*.7); float hi=clamp(lit,0.,1.)*.16*(1.-low)*(1.-night);
  vec3 sum=col*a+warm*wa*(1.-a)+vec3(1.,.96,.86)*hi*(1.-a); float al=a+(wa*.45+hi*.4)*(1.-a);
  if(hasA&&uLights>0.){ vec3 q=textureLod(uA,vec2(fract(ll.x/(2.*PI)+.5),.5-ll.y/PI),0.).rgb; float b=smoothstep(.04,.42,q.r-q.b*.25), wide=mpp*1080.*uU;
    /* one dot of the whole-world picture is 10 km: closer than about 1100 km across the city lights come from the 500 m picture, and without it they fade out */
    vec2 w=hasB?vec2(fract(mc.x-uBBox.x),mc.y-uBBox.y)/uBBox.z:vec2(-1.); vec2 e=min(w,1.-w); float in_=smoothstep(0.,.04,min(e.x,e.y)), near=1.-smoothstep(9e5,1.6e6,wide); float far_=smoothstep(6e5,1.1e6,wide);
    float fine=0.; if(in_>0.&&near>0.){ vec3 f=textureLod(uB,w,0.).rgb; fine=smoothstep(.12,1.,f.r-f.b*.25); fine=fine*mix(.45,.8,1.-fine)*(.4+.6*smoothstep(6e4,5e5,wide))*1.25; } b=mix(b*far_,fine,in_*near); sum+=mix(vec3(1.,.58,.18),vec3(1.,.92,.72),b)*b*1.15*mix(.3,1.,land())*smoothstep(.4,.95,night)*uLights; }
  o=vec4(sum,al)*uShow; }`;
