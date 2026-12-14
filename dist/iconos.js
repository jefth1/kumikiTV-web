'use strict';
const paths={
 help:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM9 9.2a3 3 0 1 1 4.4 2.7c-.9.5-1.4 1-1.4 2.1M12 17.4h.1',back:'M15 4 7 12l8 8',
 subs:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM6 12h5M14 12h4M6 16h8M17 16h1',
 back10:'M4 4v5h5M4.5 9A9 9 0 1 1 3 14M9 11.5l1.5-1v6M14.5 10.5q2 0 2 3t-2 3-2-3 2-3Z',fwd10:'M20 4v5h-5M19.5 9A9 9 0 1 0 21 14M8 11.5l1.5-1v6M13.5 10.5q2 0 2 3t-2 3-2-3 2-3Z',
 tele:'M3 6h18q1 0 1 1v11q0 1-1 1H3q-1 0-1-1V7q0-1 1-1ZM8 2l4 4 4-4M8 22h8',
 heart:'M20.8 4.9a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.3a5.5 5.5 0 0 0 0-7.8Z',
 gear:'M10 2h4l.6 2.6 2.2 1.2 2.6-.7 2.1 3.5-1.9 2V13l1.9 2.3-2 3.4-2.8-.7-2.1 1.3L14 22h-4l-.7-2.7-2.2-1.2-2.6.7-2-3.5 1.9-2.1v-2.5L2.5 8.6l2-3.5 2.7.7 2.1-1.2ZM15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0',
 link:'M10 13a5 5 0 0 0 7.6.5l3-3a5 5 0 0 0-7.1-7l-1.8 1.8M14 11a5 5 0 0 0-7.6-.5l-3 3a5 5 0 0 0 7.1 7l1.8-1.8',
 clip:'M9 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3M9 2h6v4H9Z',
 play:'M6 4Q6 2 8 3l13 8q1.5 1 0 2L8 21q-2 1-2-1Z',pause:'M5 4h5v16H5zM14 4h5v16h-5z',
 folder:'M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
 server:'M4 3h16q2 0 2 2v3q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM4 14h16q2 0 2 2v3q0 2-2 2H4q-2 0-2-2v-3q0-2 2-2ZM18 6.5h.1m-3 0h.1m2.8 11h.1m-3 0h.1',
 shield:'M12 2 3 5v6q0 7 9 11 9-4 9-11V5ZM8.5 11.5l2.5 2.6 5-5',
 keyboard:'M3 5h18q2 0 2 2v10q0 2-2 2H3q-2 0-2-2V7q0-2 2-2ZM5 9h.1M8.5 9h.1m3.4 0h.1m3.4 0h.1M19 9h.1M5 12h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1M8 15.5h8',
 list:'M3 5h.1M3 12h.1M3 19h.1M8 5h13M8 12h13M8 19h13',x:'M5 5l14 14M5 19 19 5',
 next:'M5 5l11 7-11 7ZM19 5v14',prev:'M19 5 8 12l11 7ZM5 5v14',
 volume:'M11 4 5 9H2v6h3l6 5ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
 muted:'M11 4 5 9H2v6h3l6 5ZM16 10l6 6m0-6-6 6', full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6'
};
function icon(name){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
 const p=document.createElementNS(svg.namespaceURI,'path');
 p.setAttribute('d',paths[name]); if(['play','pause'].includes(name))p.setAttribute('fill','currentColor');
 svg.append(p);return svg;
}
document.querySelectorAll('[data-icon]').forEach(el=>el.replaceWith(icon(el.dataset.icon)));
