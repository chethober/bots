import { page } from '../base.js';

// 💰 A pool's balances, laid out like a bank app's spending list: one row per person with a
// bar growing from the middle (green to the right for money they are owed, red to the left for
// money they owe) and the signed amount, then the payments that would settle everything.
// Only first names, amounts and the pool's title: nothing else about a group.
// Payload (lib/views.js balancesWidget):
// { l:[title, owed-to-you line, settle-up heading, all-settled text, currency],
//   r: rtl 0|1, d: decimals, y: index of the viewer in p (or -1),
//   p:[[name, net in minor units], …] biggest first,
//   s:[[from name, to name, amount], …] }
export default page(
  `[dir=rtl] *{letter-spacing:0!important}
.rw{display:flex;align-items:center;gap:8px;height:28px}.nm{width:34%;font-weight:500}.me{font-weight:700}
.bt{position:relative;flex:1;height:8px}.bt:before{content:"";position:absolute;left:50%;top:-3px;bottom:-3px;border-left:1px solid var(--g)}
.bt i{position:absolute;top:0;height:100%;border-radius:2px}.bt .u{background:var(--up);left:50%}.bt .d{background:var(--dn);right:50%}
.am{width:25%;text-align:end;white-space:nowrap}
.st{margin-top:8px;padding-top:8px}.sh{margin-bottom:4px}.pr{display:flex;gap:6px;height:22px;align-items:center}.pr span{min-width:0}.pr b{margin-inline-start:auto;white-space:nowrap}
.ok{text-align:center;padding:10px 0;color:var(--um);font-weight:600}
.in .bt i{animation:gr .4s var(--e) backwards}@keyframes gr{from{transform:scaleX(0)}}
@media(prefers-reduced-motion:reduce){.in .bt i{animation:none}}`,
  '<div id=a></div>',
  `function M(n){var s=String(Math.abs(n)),k=D.d,f='',o='';if(k){while(s.length<=k)s='0'+s;f='.'+s.slice(-k);s=s.slice(0,-k)}while(s.length>3){o=','+s.slice(-3)+o;s=s.slice(0,-3)}return s+o+f}
var R=go(function(){var d=D,l=d.l,p=d.p||[],s=d.s||[],mx=1,h='';
document.documentElement.dir=d.r?'rtl':'ltr';
p.forEach(function(x){mx=Math.max(mx,Math.abs(x[1]))});
p.forEach(function(x,i){var v=x[1],w=(50*Math.abs(v)/mx).toFixed(1),c=v>0?'up':v<0?'dn':'h';
h+='<div class="rw sg" style="animation-delay:'+i*40+'ms"><span class="nm e'+(i==d.y?' me':'')+'">'+E(x[0])+'</span><span class=bt><i class='+(v<0?'d':'u')+' style="width:'+w+'%"></i></span><b class="n am '+c+'">'+(v>0?'+':v<0?'−':'')+M(v)+'</b></div>'});
var q='';
s.forEach(function(x){q+='<div class=pr><span class=e>'+E(x[0])+'</span><span class=h>→</span><span class=e>'+E(x[1])+'</span><b class=n>'+M(x[2])+'</b></div>'});
$('a').innerHTML='<div class=r><span class="f t1 e">'+E(l[0])+'</span><span class="h e">'+E(l[4])+'</span></div>'+(l[1]?'<div class="h e" style="margin:2px 0 6px">'+E(l[1])+'</div>':'<div style="height:6px"></div>')+
(p.length?h:'<div class=ok>'+E(l[3])+'</div>')+(s.length?'<div class="st ln"><div class="h sh">'+E(l[2])+'</div>'+q+'</div>':'')});
boot(R)`,
);
