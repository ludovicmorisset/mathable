(function(){
  'use strict';
  const style=document.createElement('style');
  style.textContent=`
    .mathable-fireworks-canvas{position:fixed;inset:0;width:100%;height:100%;z-index:1000;pointer-events:none}
    .mathable-fireworks-announcement{position:fixed;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
    @media(prefers-reduced-motion:reduce){.mathable-fireworks-canvas{display:none}}
  `;
  document.head.append(style);
  const canvas=document.createElement('canvas');
  canvas.className='mathable-fireworks-canvas';
  canvas.setAttribute('aria-hidden','true');
  document.body.append(canvas);
  const context=canvas.getContext('2d');
  if(!context)return;
  const announcement=document.createElement('div');
  announcement.className='mathable-fireworks-announcement';
  announcement.setAttribute('aria-live','polite');
  announcement.setAttribute('aria-atomic','true');
  document.body.append(announcement);
  const colors=['#ffca28','#ff7043','#ec407a','#7e57c2','#29b6f6','#66bb6a','#ffffff'];
  let particles=[];
  let frame=0;
  let width=0,height=0;
  function resize(){
    const ratio=Math.min(window.devicePixelRatio||1,2);
    width=window.innerWidth;height=window.innerHeight;
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
    context.setTransform(ratio,0,0,ratio,0,0);
  }
  function burst(x,y,power){
    const amount=power>=3?100:64;
    for(let index=0;index<amount;index++){
      const angle=Math.PI*2*index/amount+Math.random()*.08;
      const speed=(2+Math.random()*4)*(power>=3?1.2:1);
      particles.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:45+Math.random()*28,age:0,size:2+Math.random()*2,color:colors[Math.floor(Math.random()*colors.length)]});
    }
  }
  function animate(){
    context.clearRect(0,0,width,height);
    particles=particles.filter(particle=>particle.age<particle.life);
    for(const particle of particles){
      particle.age++;particle.x+=particle.vx;particle.y+=particle.vy;particle.vy+=.045;particle.vx*=.99;
      const alpha=Math.max(0,1-particle.age/particle.life);
      context.globalAlpha=alpha;context.fillStyle=particle.color;context.shadowColor=particle.color;context.shadowBlur=10;
      context.beginPath();context.arc(particle.x,particle.y,particle.size,0,Math.PI*2);context.fill();
    }
    context.globalAlpha=1;context.shadowBlur=0;
    if(particles.length)frame=requestAnimationFrame(animate);else{frame=0;context.clearRect(0,0,width,height)}
  }
  function trigger(streak=1,player=''){
    const count=Math.max(1,Math.min(5,Number(streak)||1));
    const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    announcement.textContent=count>=3?`Super série : ${count} tours consécutifs avec toutes les tuiles jouées${player?`, ${player}`:''} !`:`Toutes les tuiles jouées${player?`, ${player}`:''} !`;
    if(reduced)return;
    resize();
    const centers=count>=3?[[.22,.35],[.5,.25],[.78,.35]]:[[.5,.33]];
    centers.forEach(([x,y],index)=>burst(width*x+Math.random()*60-30,height*y+Math.random()*45-22,count>=3?3:1));
    if(count>=5){burst(width*.12,height*.5,3);burst(width*.88,height*.5,3)}
    if(!frame)frame=requestAnimationFrame(animate);
  }
  window.addEventListener('resize',resize,{passive:true});
  window.MathableFireworks={trigger};
})();
