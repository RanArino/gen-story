void main(){
  vec2 px=uv*RES, q=px; float wind=ease(seg(cue_wind,cue_wind+0.9)), y=max(px.y-num_horizon,1.0), field=inArea(area_field,px); vec2 wp=vec2((px.x-540.0)/y*2.6,340.0/y);
  float light=(ss(0.42,0.80,vn(vec2(wp.x*1.5-t*2.4,wp.y*3.0+t*0.5)))*0.8+vn(vec2(wp.x*3.6-t*4.2,wp.y*7.0))*0.25)*field*wind, reach=mix(3.0,30.0,ss(num_horizon,RES.y,px.y));
  q.x-=(light*1.25+0.22*sin(t*5.0+px.x*0.03+px.y*0.02)*field*wind)*reach; q.y+=light*reach*0.35;
  float x=waterEdge(map_noonWater,px,seg(cue_noon,cue_noonEnd),0.0); q=clamp(q+swirl(px,x),vec2(2.0),RES-2.0); vec3 A=mix(pic(pic_noon,q),flow(pic_noon,q,vec2(1.0,-0.10),90.0,0.16),inArea(area_noonSky,px)); A*=1.0+light*vec3(0.30,0.24,0.16);
  float e=max(0.0,lum(picSoft(pic_noon,px,2.6))-lum(picSoft(pic_noon,px,0.0))), pt=seg(cue_pencil,cue_pencilEnd)*1.5-(uv.x*0.55+uv.y*0.45)-(vn(px*0.02)-0.5)*0.3; vec3 U=mix(col_paper*(0.975+0.05*grain(px*0.8)),vec3(0.33,0.33,0.37),ss(0.045,0.20,e)*(0.35+0.65*vn(px*0.7))*0.68*ss(0.0,0.12,pt));
  vec3 c=flood(U,A,picSoft(pic_noon,q,5.0),picSoft(pic_noon,q,2.8),px,x); if(t<cue_dusk+0.25) slip(c,px,vec3(1.0)); o=vec4(c,1.0);
}
