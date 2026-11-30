import { page } from '../base.js';

// 🔑 The account card of the private chat, laid out like a settings header: the name with a
// plan badge, then one row per thing that is linked or turned on (a green dot when it is on).
// Only what the person sees in the text card too: no ids, emails or phone numbers beyond the
// masked labels CHTH ID already shows.
// Payload (lib/account.js accountWidget):
// { n: name, b: plan badge text ('' for none), r: rtl 0|1,
//   a: [[label, value, on 0|1], …] }
export default page(
  `[dir=rtl] *{letter-spacing:0!important}
.hd{display:flex;align-items:center;gap:10px;margin-bottom:8px}.av{width:38px;height:38px;border-radius:50%;background:var(--b2);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:17px}
.bg{font-size:11px;font-weight:700;letter-spacing:.04em;border:1px solid var(--g);border-radius:6px;padding:1px 6px}
.rw{display:flex;align-items:center;gap:8px;height:28px}.rw .h{flex:1;min-width:0}.rw b{max-width:55%;font-weight:500}
.dot{width:8px;height:8px;border-radius:50%;background:var(--h);opacity:.5;flex:none}.dot.on{background:var(--um);opacity:1}
.in .rw{animation:rv2 .3s var(--e) backwards}@keyframes rv2{from{opacity:0;transform:translateY(4px)}}
@media(prefers-reduced-motion:reduce){.in .rw{animation:none}}`,
  '<div id=a></div>',
  `var R=go(function(){var d=D,a=d.a||[],h='';
document.documentElement.dir=d.r?'rtl':'ltr';
a.forEach(function(x,i){h+='<div class=rw style="animation-delay:'+i*40+'ms"><span class="dot'+(x[2]?' on':'')+'"></span><span class="h e">'+E(x[0])+'</span><b class=e>'+E(x[1])+'</b></div>'});
$('a').innerHTML='<div class=hd><div class=av>'+E(String(d.n||'?').charAt(0).toUpperCase())+'</div><div class="f t1 e">'+E(d.n)+'</div>'+(d.b?'<span class=bg>'+E(d.b)+'</span>':'')+'</div>'+h});
boot(R)`,
);
