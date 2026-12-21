'use strict';
if(matchMedia('(max-width:950px)').matches)document.querySelector('.toc details').open=false;
document.getElementById('print-manual').addEventListener('click',()=>window.print());
