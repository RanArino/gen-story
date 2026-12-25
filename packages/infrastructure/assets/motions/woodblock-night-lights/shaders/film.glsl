void main(){
  float tap=thud(cue_gold-0.12)+thud(cue_red-0.12)+thud(cue_green-0.12)+thud(cue_night-0.12);
  float dive=ease(seg(cue_nightEnd,cue_lights+0.6)), look=ease(seg(cue_look,cue_look+1.4))*(1.0-ease(seg(cue_landTwo-0.35,cue_real+1.25)));
  float z=(0.80+0.012*seg(0.0,cue_nightEnd))*(1.0-dive)+dive+look*0.36-tap*0.012; vec2 mid=mix(0.5*RES,pt_lookAt,look); mid.y+=(1.0-easeOut(seg(0.0,0.5)))*-260.0; if(dive>=1.0) mid=clamp(mid,0.5*RES/z,RES-0.5*RES/z);
  vec2 p=rot((1.0-dive)*-0.012+tap*0.004)*((uv*RES-0.5*RES)/z)+mid;
  float gr=fbm(vec2(p.x*0.0035,p.y*0.05)+vec2(fbm(p*0.004)*2.0,0.0)); vec3 col=mix(vec3(0.115,0.070,0.048),vec3(0.205,0.128,0.085),gr); col*=0.75+0.35*ss(1500.0,0.0,length(p-vec2(200.0,100.0)));
  vec2 lo=vec2(-66.0,-78.0), hi=RES+vec2(66.0,82.0), e=max(lo-p,p-hi); float edge=max(e.x,e.y)+(fbm(p*0.02)-0.5)*9.0+(vn(p*0.21)-0.5)*1.6; float shd=max(max(lo.x-p.x+14.0,p.x-hi.x-14.0),max(lo.y-p.y+18.0,p.y-hi.y-22.0)); col*=1.0-0.55*ss(46.0,-10.0,shd);
  vec3 pc=col_paper*(0.965+0.05*grain(p*1.1)+0.03*(fbm(p*vec2(0.02,0.16))-0.5)), c=pc; float artM=ss(-2.0,2.0,min(min(p.x,RES.x-p.x),min(p.y,RES.y-p.y))+(vn(p*0.09)-0.5)*3.0); if(dive>=1.0) artM=1.0;
  if(artM>0.0){
    float done=seg(cue_nightEnd-0.05,cue_nightEnd+0.5), live=ease(seg(cue_lights+0.15,cue_lights+1.45)), sway=ease(seg(cue_lights+0.45,cue_lights+1.65)), water=inArea(area_water,p), deep=sat1((p.y-num_waterline)/600.0), l1=0.0, l2=0.0, br=inArea(area_branch,p);
    vec2 q=p; q.x+=sway*br*(7.0*sin(t*1.7+p.y*0.012)+8.0*(vn(p*0.02+vec2(t*1.3,0.0))-0.5)); q.y+=sway*br*6.0*sin(t*1.35+p.x*0.013);
    float row=floor(p.y/5.0)*5.0, h=ring(p,pt_dropOne,t-cue_landOne,l1)+ring(p,pt_dropTwo,t-cue_landTwo,l2); q.x+=water*((sin(row*0.085-t*2.3)*2.2+sin(row*0.31+t*3.4)*1.3)*(0.35+1.5*deep)*live+h*20.0*sin(row*0.35)); q.y+=water*h*9.0; q=clamp(q,vec2(1.0),RES-1.0);
    vec3 A=pic(pic_night,q), pr=pc;
    if(done<1.0) for(int k=0;k<4;k++){ float f=float(k); vec2 off=vec2(k==0?1.5:k==1?-1.5:k==2?1.0:0.0,k==1?1.5:0.0)*(1.0-done); vec4 w=blocks(q+off); float wk=k==0?w.x:k==1?w.y:k==2?w.z:w.w; vec2 pu=k%2==0?p:vec2(RES.x-p.x,p.y); float x=pressed(k)*1.16-(k<2?spread(map_padOne,pu):spread(map_padTwo,pu))-(vn(p*0.045+f*9.0)-0.5)*0.022-0.04; float a=ss(0.0,0.012,x), speck=ss(0.40,0.62,vn(p*0.42+f*17.0)*0.6+vn(p*0.11+f*5.0)*0.4); a*=mix(0.62+0.30*speck,1.0,ss(0.02,0.30,x)); vec3 ink=(k==0?GOLD:k==1?RED:k==2?GREEN:NIGHT)*(k==3?0.92+0.16*fbm(p*vec2(0.012,0.09)):0.90+0.10*fbm(p*0.05)+0.05*grain(p)); ink*=1.0-0.13*bump(x,0.012,0.02); pr=mix(pr,ink,wk*a); }
    c=mix(pr,A*(0.97+0.05*grain(p)),done);
    float warm=ss(0.22,0.42,lum(A)), L=awake(q), flicker=1.0+0.09*(vn(vec2(t*2.6,floor(q.y/60.0)+floor(q.x/90.0)*7.0))-0.5)*live; vec3 dim=c*vec3(0.36,0.40,0.62)+vec3(0.0,0.01,0.03), lite=c*(1.03+0.38*bump(L,0.55,0.30))*flicker; c=mix(c,mix(dim,lite,L),warm*done*ss(cue_lights-0.67,cue_lights-0.55,t));
    vec2 mq=q-pt_moon; mq.x+=sin(floor(p.y/7.0)*1.9+t*2.8)*3.5*live; float moon=ss(1.5,-1.5,length(mq*vec2(1.0,1.12))-num_moonSize)*ease(seg(cue_moonRise,cue_moonRise+0.7)), gap=step(0.24,fract(p.y/15.0+0.12*sin(p.y*0.09+t*1.2))+0.55*ss(26.0,-22.0,mq.y)); c=mix(c,vec3(0.985,0.905,0.690)*(0.96+0.06*grain(p)),moon*gap*(1.0-warm*0.8));
    float ry=p.y/33.0, rid=floor(ry), len=vn(vec2(p.x*0.012+t*0.35*(h1(vec2(rid,1.0))-0.5)*4.0,rid*5.3)); float ln=ss(0.055,0.02,abs(fract(ry)-0.5+0.10*(vn(vec2(p.x*0.02,rid))-0.5)))*ss(0.70,0.76,len)*water*live*(0.25+0.75*deep); c=mix(c,vec3(0.93,0.74,0.42),ln*0.62); c=mix(c,LINE,max(l1,l2)*water*0.92);
    // Two leaves land on the water, the others drift past.
    for(int i=0;i<n_leaves;i++){ vec4 s=pts_leaves[i]; float f=float(i), w=f*1.7; if(i<2){ vec2 land=i==0?pt_dropOne:pt_dropTwo; float end=i==0?cue_landOne:cue_landTwo, u=seg(end-1.8,end), fl=max(0.0,t-end); if(t<end-1.8) continue; vec2 at=vec2(mix(s.x,land.x,u)+sin(u*7.0+w)*60.0*(1.0-u)+fl*5.0,s.y+(land.y-s.y)*(u*0.55+u*u*0.45)+sin(fl*3.0)*2.0*exp(-fl)); leafAt(c,p,at,41.0,u>=1.0?0.46:1.0,w+u*6.0+fl*0.1,f); } else { float u=(t-cue_lights-s.z)/3.1; if(u<=0.0||u>=1.1) continue; leafAt(c,p,vec2(s.x+300.0*u+sin(u*8.0+w)*48.0,s.y+1500.0*(u*0.5+u*u*0.6)),24.0+9.0*h1(vec2(f,2.0)),1.0,w+u*9.0,f); } }
    float R0=seg(cue_real,cue_realEnd); if(R0>0.0){ float k=R0*1.12-length((p-pt_dropTwo)*vec2(1.0,1.18))/1560.0-(fbm(p*0.006)-0.5)*0.022; c=mix(c,pic(pic_real,p),ss(0.0,0.006,k)); c=mix(c,LINE,(ss(0.006,0.002,abs(k))+0.6*ss(0.004,0.001,abs(k-0.03)))*(1.0-ss(0.8,0.97,R0))); }
  }
  o=vec4(mix(col,mix(pc,c,artM),ss(1.0,-1.0,edge)),1.0);
}
