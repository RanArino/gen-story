void main(){
  vec2 px=uv*RES, q=px; float S=num_strength, wind=ease(seg(cue_wind,cue_wind+0.9))*S, depth=sat1(px.y/RES.y), edge=ss(0.0,110.0,min(px.x,RES.x-px.x)), sway=inArea(area_sway,px)*wind*edge;
  // Gusts cross leaves and grass; larger near the viewer, still at the sheet's sides.
  float gust=(ss(0.42,0.80,vn(vec2(px.x*0.0045-t*1.5,px.y*0.008+t*0.4)))*0.8+vn(vec2(px.x*0.012-t*2.6,px.y*0.018))*0.25)*sway, reach=mix(5.0,30.0,depth*depth);
  q.x-=(gust*1.25+0.24*sin(t*5.0+px.x*0.03+px.y*0.02)*sway)*reach; q.y+=gust*reach*0.35;
  // What hangs starts to swing when the slip arrives, first next to it.
  float near=length(px-pt_focus), G=max(0.0,t-cue_arrive+0.35-near/2600.0), go=(0.22*wind+ss(0.0,0.25,G)*(0.35+0.65*exp(-max(0.0,G-0.4)*0.7))*S)*inArea(area_swing,px)*edge;
  q.x-=sin(t*7.4+h1(vec2(floor(px.x/62.0),2.0))*6.28)*13.0*mix(0.35,1.0,depth)*go;
  float x=wetEdge(px); vec2 u=clamp(q+swirl(px,x),vec2(2.0),RES-2.0); vec3 A=pic(pic_drawing,u);
  A=mix(A,flow(pic_drawing,u,vec2(1.0,-0.08),70.0*min(S,1.5),0.14),inArea(area_sky,px)*step(0.01,S));
  vec2 dir=normalize(pt_flowTo-pt_flowFrom+vec2(0.001,0.0)), side=vec2(-dir.y,dir.x); float rv=inArea(area_river,px)*step(0.01,S); A=mix(A,flow(pic_drawing,u,dir,44.0*min(S,1.5),0.75),rv*0.85);
  vec2 s=vec2(dot(px,dir)*0.05-t*3.4,dot(px,side)*0.16); A+=ss(0.70,0.90,vn(s)*0.65+vn(s*2.7+3.0)*0.35)*rv*S*ss(0.35,0.6,lum(A))*vec3(0.45,0.38,0.24);
  A*=1.0+gust*vec3(0.30,0.24,0.16);
  // Lamps wait in the dusk of their own glow and light up one after another.
  float dark=0.0, H=0.0, rag=(fbm(px*0.085)-0.5)*0.5; for(int i=0;i<n_lamps;i++){ vec4 l=pts_lamps[i]; float at=cue_lights+(cue_arrive-cue_lights)*pow(l.w,0.9), on=easeOut(seg(at,at+0.34)), r=length(px-l.xy)/max(l.z,12.0)+rag, glow=exp(-r*r*0.5); dark=max(dark,glow*(1.0-on)); H+=glow*(sin(3.1416*on)+on*0.10*sin(t*5.0+l.w*40.0)); }
  A=mix(A,A*vec3(0.34,0.38,0.62),sat1(dark*1.25)); A+=vec3(0.23,0.13,0.044)*H*S;
  float e=max(0.0,lum(picSoft(pic_drawing,px,2.6))-lum(picSoft(pic_drawing,px,0.0))); vec3 sheet=mix(col_paper*(0.975+0.05*grain(px*0.8)),vec3(0.33,0.33,0.37),ss(0.025,0.12,e)*(0.45+0.55*vn(px*0.7))*0.85);
  vec3 c=flood(pic(pic_earlier,px),sheet,A,picSoft(pic_drawing,u,5.0),picSoft(pic_drawing,u,2.8),px,x); slip(c,px);
  // The photo comes up from the focus through the still wet paper. When the film stays drawn
  // it is the same picture, so nothing arrives and the water leaves no rim.
  float R=seg(cue_real,cue_realEnd); float k=R*1.95-near/1400.0-(fbm(px*0.012)-0.5)*0.26-0.13; vec3 real=pic(pic_photo,px); float other=ss(0.0,0.02,length(picSoft(pic_photo,px,6.0)-picSoft(pic_drawing,px,6.0))); c*=1.0-0.20*other*bump(k,0.0,0.03)*(1.0-ss(0.8,1.0,R))*step(0.001,R); c=mix(c,real,ss(0.0,0.20,k)*step(0.001,R));
  o=vec4(clamp(c,0.0,1.0),1.0);
}
