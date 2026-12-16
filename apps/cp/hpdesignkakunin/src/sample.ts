// 表示の確かめ用の見本（保存しない）。プログラム（スクリプト）と WebGL が動くかを、画面の文字で知らせる。
export const SAMPLE_ID = 'sample';

export const SAMPLE_HTML = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html,body{margin:0;height:100%;background:#050816;color:#fff;font-family:sans-serif}
canvas{position:fixed;inset:0}
.box{position:relative;padding:32px;line-height:1.8}
#js{font-size:1.2rem;font-weight:700;color:#ff8a80}
</style></head>
<body><canvas id="c"></canvas>
<div class="box">
<h1>表示の見本</h1>
<p id="js">動き：止まっています（プログラムが動いていません）</p>
<p id="gl">WebGL：確認できません</p>
<p>この枠の上でマウスを動かすと、星屑が出ます。</p>
</div>
<script>
document.getElementById('js').textContent = '動き：OK（プログラムが動いています）';
document.getElementById('js').style.color = '#8dffb0';
var gl = !!document.createElement('canvas').getContext('webgl');
document.getElementById('gl').textContent = 'WebGL：' + (gl ? 'OK（使えます）' : '使えません');
var c = document.getElementById('c'), x = c.getContext('2d'), W, H, P = [];
function rs(){ W = c.width = innerWidth; H = c.height = innerHeight; }
rs(); addEventListener('resize', rs);
addEventListener('mousemove', function(e){ for (var i = 0; i < 8; i++) P.push({x:e.clientX,y:e.clientY,vx:(Math.random()-.5)*3,vy:(Math.random()-.5)*3,l:60}); });
(function f(){ x.fillStyle='rgba(5,8,22,.3)'; x.fillRect(0,0,W,H); P = P.filter(function(p){ return p.l-- > 0; });
  for (var i = 0; i < P.length; i++){ var p = P[i]; p.x += p.vx; p.y += p.vy; x.fillStyle = '#ffe9a0'; x.fillRect(p.x, p.y, 2, 2); }
  requestAnimationFrame(f); })();
</script></body></html>`;
