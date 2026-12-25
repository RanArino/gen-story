void main(){
  vec2 px=uv*RES, q=px; q.x+=inArea(area_duskGrass,px)*(5.0*sin(t*2.6+px.y*0.02+px.x*0.01)+7.0*(vn(vec2(px.x*0.01-t*1.8,px.y*0.01))-0.5));
  float x=waterEdge(map_duskWater,px,seg(cue_dusk,cue_duskEnd),7.0); vec2 u=clamp(q+swirl(px,x),vec2(2.0),RES-2.0); vec3 A=mix(pic(pic_dusk,u),flow(pic_dusk,u,vec2(1.0,0.03),70.0,0.13),inArea(area_duskSky,px));
  vec2 dir=normalize(pt_riverTo-pt_riverFrom), side=vec2(-dir.y,dir.x), rp=vec2(dot(px,dir),dot(px,side)); float rv=inArea(area_river,px); A=mix(A,flow(pic_dusk,q,dir,46.0,0.75),rv*0.85); vec2 s=vec2(rp.x*0.05-t*3.4,rp.y*0.16); A+=ss(0.70,0.90,vn(s)*0.65+vn(s*2.7+3.0)*0.35)*rv*ss(0.35,0.6,lum(A))*vec3(0.55,0.42,0.22);
  vec2 sd=px-pt_sun; float an=atan(sd.x,-sd.y), ray=vn(vec2(an*7.0+t*0.22,1.0))*0.6+vn(vec2(an*15.0-t*0.3,4.0))*0.4; A*=1.0+inArea(area_duskSky,px)*ss(30.0,-100.0,sd.y)*ss(1.25,0.5,abs(an))*(ray-0.45)*0.62*vec3(1.0,0.82,0.55);
  vec3 c=flood(before(pass_noonSheet,runoff(px,x)),A,picSoft(pic_dusk,u,5.0),picSoft(pic_dusk,u,2.8),px,x); if(t>=cue_dusk+0.25&&t<cue_night+0.4) slip(c,px,vec3(1.0)); o=vec4(c,1.0);
}
