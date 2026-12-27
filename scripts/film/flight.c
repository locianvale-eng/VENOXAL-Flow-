// film.flight: perspective camera over a picture pyramid with real heights, moving sea, sun glint, clouds with shadows, haze.
// flight W H folder threads   stdin: one line per picture, stdout: rgb24. flight.py makes the folder and talks to it.
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#include <pthread.h>
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
typedef struct{int z,ox,oy,w,h;unsigned char*c,*d;float*H;float mpp;}Lv; static Lv L[64];static int NL;
#define NT 1024
static float NZ[NT*NT];
static const double R=156543.03392804097;
static inline float sst(float a,float b,float x){float t=(x-a)/(b-a);t=t<0?0:t>1?1:t;return t*t*(3-2*t);}
static inline float nz(float x,float y){float fx=floorf(x),fy=floorf(y);int X=(int)fx&(NT-1),Y=(int)fy&(NT-1),X1=(X+1)&(NT-1),Y1=(Y+1)&(NT-1);float u=x-fx,v=y-fy;u=u*u*(3-2*u);v=v*v*(3-2*v);float a=NZ[Y*NT+X],b=NZ[Y*NT+X1],c=NZ[Y1*NT+X],d=NZ[Y1*NT+X1];return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;}
static double CLAT; // metres on the ground per mercator metre
// world: mercator pixels of zoom 0 kept as doubles: X=(lon+180)/360*256, Y likewise
static inline int samp(const Lv*l,double X,double Y,float*o){double s=(double)(1<<l->z);double x=X*s-l->ox-.5,y=Y*s-l->oy-.5;if(x<1||y<1||x>=l->w-2||y>=l->h-2)return 0;int i=(int)x,j=(int)y;float u=x-i,v=y-j;const unsigned char*p=l->c+4*(j*(long)l->w+i),*q=p+4*l->w;for(int k=0;k<4;k++)o[k]=(p[k]*(1-u)+p[k+4]*u)*(1-v)+(q[k]*(1-u)+q[k+4]*u)*v;const unsigned char*d=l->d+j*(long)l->w+i;o[4]=(d[0]*(1-u)+d[1]*u)*(1-v)+(d[l->w]*(1-u)+d[l->w+1]*u)*v;double e=fmin(fmin(x,y),fmin(l->w-x,l->h-y))/60;o[5]=e>1?1:e;return 1;}
static inline float hs(const Lv*l,double X,double Y){double s=(double)(1<<l->z);double x=X*s-l->ox-.5,y=Y*s-l->oy-.5;if(x<1||y<1||x>=l->w-2||y>=l->h-2)return 0;int i=(int)x,j=(int)y;float u=x-i,v=y-j;const float*p=l->H+j*(long)l->w+i;return (p[0]*(1-u)+p[1]*u)*(1-v)+(p[l->w]*(1-u)+p[l->w+1]*u)*v;}
static int FL;static float TOP=2300;static unsigned char*FG;static int FW,FH;
static inline float hb(double X,double Y){float h=0;int i0=0,n=0;while(n<NL&&L[n].z<=FL)n++;for(int i=n-1;i>=0&&L[i].z>=FL-3;i--){i0=i;const Lv*l=&L[i];double s=(double)(1<<l->z),x=X*s-l->ox-.5,y=Y*s-l->oy-.5;if(fmin(fmin(x,y),fmin(l->w-3-x,l->h-3-y))>=90)break;}for(int i=i0;i<n;i++){const Lv*l=&L[i];if(l->z<FL-3)continue;double s=(double)(1<<l->z);double x=X*s-l->ox-.5,y=Y*s-l->oy-.5;double e=fmin(fmin(x,y),fmin(l->w-3-x,l->h-3-y))/90;if(e<=0)continue;float w=e>1?1:e;h+=(hs(l,X,Y)-h)*w;}return h;}
typedef struct{double cx,cy,cz,X0,Y0;float fw[3],rt[3],up[3];float foc,px,py;int W,H;float t,flag,ex,cloud,hmax;double fx0,fx1,fy0,fy1;float edge;}Cam; static Cam C; static unsigned char*OUT; static int ROW;static pthread_mutex_t MU=PTHREAD_MUTEX_INITIALIZER;
// how far along its ray a point of the picture meets the ground, 1 = at sea level. Heights change slowly: known on a grid of G pixels, looked up exactly only where a ridge hides something
#define G 6
static float*RG;static int GW,GH;static int ROWG;
static void ray(float sx,float sy,float*d){float a=(sx-C.px)/C.foc,b=(sy-C.py)/C.foc;for(int k=0;k<3;k++)d[k]=C.fw[k]+a*C.rt[k]-b*C.up[k];float n=sqrtf(d[0]*d[0]+d[1]*d[1]+d[2]*d[2]);for(int k=0;k<3;k++)d[k]/=n;}
static float march(float sx,float sy){float d[3];ray(sx,sy,d);if(d[2]>-.012f)return 1;double m2w=1.0/R/CLAT,tb=C.cz/-d[2],ta=(C.cz-C.hmax)/-d[2],t=tb;if(ta<0)ta=0;float foot=tb/C.foc;double hor=sqrt(d[0]*d[0]+d[1]*d[1]);
  if((tb-ta)*hor>foot*1.5){int N=(int)fmin(44,4+(tb-ta)*hor/(foot*2.5));double lo=ta;for(int i=1;i<=N;i++){double q=ta+(tb-ta)*i/N,z=C.cz+d[2]*q;float h=hb(C.X0+(C.cx+d[0]*q)*m2w,C.Y0-(C.cy+d[1]*q)*m2w)*C.ex;if(z<=h){double A=lo,B=q;for(int k=0;k<6;k++){double M=(A+B)/2;float hh=hb(C.X0+(C.cx+d[0]*M)*m2w,C.Y0-(C.cy+d[1]*M)*m2w)*C.ex;if(C.cz+d[2]*M<=hh)B=M;else A=M;}t=B;break;}lo=q;}}
  return t/tb;}
static float reach(float sx,float sy){float x=sx/G,y=sy/G;int i=(int)x,j=(int)y;x-=i;y-=j;const float*p=RG+j*(long)GW+i;float a=p[0],b=p[1],c=p[GW],e=p[GW+1],lo=fminf(fminf(a,b),fminf(c,e)),hi=fmaxf(fmaxf(a,b),fmaxf(c,e));if(hi-lo>.03f)return march(sx,sy);return (a*(1-x)+b*x)*(1-y)+(c*(1-x)+e*x)*y;}
static void shade(float sx,float sy,float*out){
  float d[3];ray(sx,sy,d);
  float sky[3]={150,190,225};if(d[2]>-.012f){float k=sst(-.02f,.25f,d[2]);out[0]=sky[0]*(1-k)+60*k;out[1]=sky[1]*(1-k)+120*k;out[2]=sky[2]*(1-k)+200*k;return;}
  double m2w=1.0/(R*256.0/256.0)/CLAT; // metres -> zoom-0 pixels
  double tb=C.cz/-d[2];float foot=tb/C.foc; // metres per screen pixel
  double t=tb*reach(sx,sy);
  int li=0;for(int i=0;i<NL;i++)if(L[i].mpp>foot*.9f)li=i; 
  double wx=C.cx+d[0]*t,wy=C.cy+d[1]*t,X=C.X0+wx*m2w,Y=C.Y0-wy*m2w;foot=t/C.foc/ (float)fmax(.35,pow(-d[2],.5));
  float lv=log2f(R*CLAT/foot);float c[6]={10,50,90,255,255,1};float o[6];int first=1,i0=0;
  // from coarse to fine, each finer level fades in with its zoom and toward its own border
  for(int i=NL-1;i>0;i--)if(lv>=L[i].z-.1f&&samp(&L[i],X,Y,o)&&o[5]>=1){i0=i;break;}
  for(int i=i0;i<NL;i++){float w=sst(L[i].z-1.f,L[i].z-.1f,lv);if(i==i0)w=1;if(w<=0)continue;if(!samp(&L[i],X,Y,o))continue;if(!first)w*=o[5];for(int k=0;k<5;k++)c[k]=first?o[k]:c[k]+(o[k]-c[k])*w;first=0;}
  float wat=c[3]/255;float V[3]={-d[0],-d[1],-d[2]};
  // land: small shapes the picture is too coarse for
  if(wat<.98f){float amp=sst(11.5f,14.f,lv);if(amp>0){float g=(nz(wx/9,wy/9)-.5f)+.7f*(nz(wx/4.1f+7,wy/4.1f)-.5f);float veg=sst(4,26,c[1]-c[0]);float k=1+amp*g*.30f*veg+amp*g*.16f*(1-veg);for(int q=0;q<3;q++)c[q]=c[q]*(1-(1-wat)*(1-k));}
    if(C.flag>0&&FG&&X>C.fx0&&X<C.fx1&&Y>C.fy0&&Y<C.fy1){float u=(X-C.fx0)/(C.fx1-C.fx0)*(FW-1),v=(Y-C.fy0)/(C.fy1-C.fy0)*(FH-1);int i=(int)u,j=(int)v;if(i>FW-2)i=FW-2;if(j>FH-2)j=FH-2;u-=i;v-=j;const unsigned char*p=FG+4*(j*(long)FW+i),*q=p+4*FW;float F[4];for(int k=0;k<4;k++)F[k]=(p[k]*(1-u)+p[k+4]*u)*(1-v)+(q[k]*(1-u)+q[k+4]*u)*v;float lum=(c[0]*.3f+c[1]*.55f+c[2]*.15f)/88;lum=.62f+.42f*fminf(1.5f,lum);float al=C.flag*(1-wat)*.93f*F[3]/255;for(int k=0;k<3;k++)c[k]+=(F[k]*lum-c[k])*al;}
  }
  if(wat>.02f){ // sea: waves on several scales, sky at a low angle, sun glint, surf
    float T=C.t;float nx=0,ny=0;float lb=log2f(fmaxf(foot*2.4f,3));int k0=(int)ceilf(lb);float fr0=k0-lb;for(int k=0;k<5;k++){float s=exp2f(k0+k);float am=.085f/(1+.25f*k)*(k==0?fr0:k==4?1-fr0:1);float ph=T*(1.1f+.35f*((k0+k)%4))*12/(s+8);float ca=cosf(.5f+(k0+k)*1.3f),sa=sinf(.5f+(k0+k)*1.3f);float ax=(wx*ca+wy*sa)/s,ay=(wy*ca-wx*sa)/(s*1.7f);float o1=(k0+k)*17;float q=nz(ax+ph,ay+o1);nx+=am*(nz(ax+ph+.6f,ay+o1)-q);ny+=am*(nz(ax+ph,ay+o1+.6f)-q);}
    float Nn[3]={nx*2.2f,ny*2.2f,1};float q=sqrtf(Nn[0]*Nn[0]+Nn[1]*Nn[1]+1);for(int k=0;k<3;k++)Nn[k]/=q;float ndv=fmaxf(0,Nn[0]*V[0]+Nn[1]*V[1]+Nn[2]*V[2]);float fr=.02f+.55f*powf(1-ndv,5);
    float S[3]={-.36f,.62f,.70f};float Hh[3]={S[0]+V[0],S[1]+V[1],S[2]+V[2]};q=sqrtf(Hh[0]*Hh[0]+Hh[1]*Hh[1]+Hh[2]*Hh[2]);float sp=fmaxf(0,(Nn[0]*Hh[0]+Nn[1]*Hh[1]+Nn[2]*Hh[2])/q);float gl=powf(sp,260)*1.1f+powf(sp,28)*.10f;float cal=1-.80f*sst(40,500,foot);float far=1-.85f*sst(1.6f,4.5f,(float)(t/(C.cz)));float w1=(nx+ny)*2.1f*cal*far+(nz(wx/2600+3,wy/1500)-.5f)*.22f*sst(400,60,foot);gl*=(.08f+.92f*cal*cal)*far;
    float s[3];for(int k=0;k<3;k++)s[k]=c[k]*(1+w1)*(1-fr)+sky[k]*fr+gl*(k==0?255:k==1?246:225)*.75f;
    float sd=(c[4]-128)/8*L[li].mpp;float amp=sst(10.5f,13,lv);if(amp>0){float e=nz(wx/38+T*.05f,wy/38)*26+nz(wx/11,wy/11)*8;for(int r=0;r<3;r++){float pos=18+34*r+e-14*(.5f+.5f*sinf(T*1.5f+r*2.1f+nz(wx/160,wy/160)*6));float f=expf(-powf((sd-pos)/(5+foot*.8f),2))*(r?.45f:.8f)*(.35f+.9f*nz(wx/7+T*.3f,wy/7));for(int k=0;k<3;k++)s[k]+=(246-s[k])*fminf(1,f*amp);}}
    for(int k=0;k<3;k++)c[k]+=(s[k]-c[k])*wat;}
  // clouds: a thin layer with its own height, and its shadow on the ground
  if(C.cloud>0){for(int pass=0;pass<2;pass++){double hc=9000*(C.cz>250000?2.5:1);double q=pass?(C.cz-hc)/-d[2]:t;if(q<0)continue;double x=C.cx+d[0]*q,y=C.cy+d[1]*q;if(!pass){x-=hc*.8;y+=hc*.6;}x+=C.t*900;float u=x/62000,v=y/62000;{float a1=nz(u*1.7f+3,v*1.7f)-.5f,b1=nz(u*1.7f+40,v*1.7f+9)-.5f;u+=a1*.38f;v+=b1*.38f;}float m=nz(u*.22f+31,v*.22f+9);float f=nz(u,v)*.5f+nz(u*2.1f+5,v*2.1f)*.27f+nz(u*4.3f,v*4.3f+3)*.15f+nz(u*9.3f,v*9.3f)*.09f+nz(u*19,v*19)*.05f;float k=sst(.56f-.10f*sst(.45f,.75f,m),.86f,f)*sst(.40f,.72f,m)*C.cloud;if(!pass)for(int z=0;z<3;z++)c[z]*=1-.42f*k;else{float br=.86f+.3f*(f-.55f);for(int z=0;z<3;z++)c[z]+=((z==2?255:z==1?251:246)*br-c[z])*k*.92f;}}}
  float hz=1-expf(-(float)fmax(0,t-C.cz*1.15)/ (float)(C.cz*5.5+9000));for(int k=0;k<3;k++)out[k]=c[k]+(sky[k]-c[k])*hz*.9f;
}
static void*workg(void*_){(void)_;for(;;){pthread_mutex_lock(&MU);int y=ROWG++;pthread_mutex_unlock(&MU);if(y>=GH)return 0;for(int x=0;x<GW;x++)RG[y*(long)GW+x]=march(x*G,y*G);}}
static void*work(void*_){(void)_;for(;;){pthread_mutex_lock(&MU);int y=ROW++;pthread_mutex_unlock(&MU);if(y>=C.H)return 0;for(int x=0;x<C.W;x++){float o[3];shade(x+.5f,y+.5f,o);unsigned char*p=OUT+3*(y*(long)C.W+x);float v=1-.22f*powf(fabsf(x*2.f/C.W-1),3);for(int k=0;k<3;k++){float q=o[k]*v;p[k]=q<0?0:q>255?255:q;}}}}
static void*map_(const char*dir,const char*name,long want){char n[1024];snprintf(n,sizeof n,"%s/%s",dir,name);int f=open(n,O_RDONLY);struct stat st;if(f<0||fstat(f,&st)||st.st_size<want){fprintf(stderr,"cannot read %s\n",n);exit(2);}void*p=mmap(0,want,PROT_READ,MAP_SHARED,f,0);close(f);if(p==MAP_FAILED)exit(2);return p;}
#define MY(la) ((1-asinh(tan((la)*M_PI/180))/M_PI)/2*256)
int main(int ac,char**av){
  if(ac<5)return 1;int W=atoi(av[1]),H=atoi(av[2]),NTH=atoi(av[4]);if(NTH<1)NTH=1;if(NTH>16)NTH=16;char n[1024],id[64];snprintf(n,sizeof n,"%s/meta.txt",av[3]);FILE*f=fopen(n,"r");if(!f)return 2;Lv l;
  while(NL<64&&fscanf(f,"%63s %d %d %d %d %d",id,&l.z,&l.ox,&l.oy,&l.w,&l.h)==6){long N=(long)l.w*l.h;char q[96];snprintf(q,96,"%s.rgba",id);l.c=map_(av[3],q,4*N);snprintf(q,96,"%s.h",id);l.H=map_(av[3],q,4*N);snprintf(q,96,"%s.d",id);l.d=map_(av[3],q,N);L[NL++]=l;}fclose(f);if(!NL)return 2;
  double b0=0,b1=0,b2=0,b3=0;snprintf(n,sizeof n,"%s/extra.txt",av[3]);f=fopen(n,"r");if(f){if(fscanf(f,"%f",&TOP)!=1)TOP=2300;if(fscanf(f,"%d %d %lf %lf %lf %lf",&FW,&FH,&b0,&b1,&b2,&b3)==6)FG=map_(av[3],"flag.rgba",4L*FW*FH);fclose(f);}
  unsigned s=7;for(int i=0;i<NT*NT;i++){s=s*1664525u+1013904223u;s^=s>>13;NZ[i]=(s>>8&0xffff)/65535.f;}
  OUT=malloc(3L*W*H);GW=W/G+2;GH=H/G+2;RG=malloc(sizeof(float)*GW*GH);C.W=W;C.H=H;double tx,ty,dist,pit,hd,lat;float t,fl,ex,cl;
  while(scanf("%lf %lf %lf %lf %lf %lf %f %f %f %f %f %f %f",&tx,&ty,&lat,&dist,&pit,&hd,&t,&fl,&ex,&cl,&C.foc,&C.px,&C.py)==13){CLAT=cos(lat*M_PI/180);for(int i=0;i<NL;i++)L[i].mpp=R*CLAT/(1<<L[i].z);
    C.X0=tx;C.Y0=ty;C.t=t;C.flag=fl;C.ex=ex;C.cloud=cl;double a=pit*M_PI/180,b=hd*M_PI/180;C.fw[0]=sin(a)*sin(b);C.fw[1]=sin(a)*cos(b);C.fw[2]=-cos(a);C.rt[0]=cos(b);C.rt[1]=-sin(b);C.rt[2]=0;C.up[0]=cos(a)*sin(b);C.up[1]=cos(a)*cos(b);C.up[2]=sin(a);C.cx=-C.fw[0]*dist;C.cy=-C.fw[1]*dist;C.cz=-C.fw[2]*dist;C.hmax=TOP*ex;if(C.hmax>C.cz*.8f)C.hmax=C.cz*.8f;
    C.fx0=(b0+180)/360*256;C.fx1=(b2+180)/360*256;C.fy0=MY(b3);C.fy1=MY(b1);FL=L[0].z;for(int i=0;i<NL;i++)if(L[i].mpp>dist/C.foc*1.1)FL=L[i].z;
    ROW=ROWG=0;pthread_t T[16];for(int i=0;i<NTH;i++)pthread_create(T+i,0,workg,0);for(int i=0;i<NTH;i++)pthread_join(T[i],0);for(int i=0;i<NTH;i++)pthread_create(T+i,0,work,0);for(int i=0;i<NTH;i++)pthread_join(T[i],0);fwrite(OUT,3,(size_t)W*H,stdout);fflush(stdout);}
  return 0;}
