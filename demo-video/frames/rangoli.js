// Rangoli drawn stroke by stroke. rangoli(element, size, startDelaySeconds)
function rangoli(el,size,d0=0){
  const S=[],M='#7A1640',G='#F2A93B';
  const ring=(n,r1,r2,w,col,fill,d,rot=0)=>{for(let i=0;i<n;i++){const a=rot+i*360/n;
    S.push(`<path transform="rotate(${a})" pathLength="1" d="M0 ${-r1}C${w} ${-(r1+(r2-r1)*.35)} ${w} ${-(r1+(r2-r1)*.75)} 0 ${-r2}C${-w} ${-(r1+(r2-r1)*.75)} ${-w} ${-(r1+(r2-r1)*.35)} 0 ${-r1}Z" fill="${fill}" fill-opacity="0" stroke="${col}" stroke-width="4" stroke-dasharray="1" stroke-dashoffset="1" style="animation:draw 1.1s ${d0+d+i*.05}s ease-in-out forwards,rf .8s ${d0+d+.9+i*.05}s forwards"/>`)}};
  const dots=(n,r,s,col,d,rot=0)=>{for(let i=0;i<n;i++){const a=(rot+i*360/n)*Math.PI/180;
    S.push(`<circle cx="${r*Math.sin(a)}" cy="${-r*Math.cos(a)}" r="${s}" fill="${col}" style="transform-box:fill-box;transform-origin:center;animation:pop .5s ${d0+d+i*.04}s both"/>`)}};
  const circ=(r,col,w,d)=>S.push(`<circle r="${r}" pathLength="1" fill="none" stroke="${col}" stroke-width="${w}" stroke-dasharray="1" stroke-dashoffset="1" style="animation:draw 1.2s ${d0+d}s ease-in-out forwards"/>`);
  ring(16,215,330,34,M,M,1.5,11.25);ring(16,200,290,26,G,G,1.2);circ(196,M,5,.9);
  ring(12,95,185,34,M,G,.6);dots(12,150,6,M,1.5,15);ring(8,26,92,22,M,M,.2);circ(94,G,5,.4);dots(1,0,18,G,0);
  dots(32,352,6,G,2.1);circ(374,M,4,2);
  el.innerHTML=`<style>@keyframes rf{to{fill-opacity:.92}}</style><svg width="${size}" height="${size}" viewBox="-385 -385 770 770" style="animation:spin 90s linear infinite">${S.join('')}</svg>`;
}
