/* Existing DJ Arwenn website photo selection. */
const arwennApprovedPhotos = (() => {
  'use strict';
  const labels = [
    ['nastopi','Pod šotorom'],['nastopi','Za DJ-pultom'],['nastopi','Prvi samostojni nastop'],
    ['portreti','Studijski nasmeh'],['nastopi','Nastop z dolgimi rokavi'],['nastopi','Za mešalno mizo'],
    ['portreti','Temni portret'],['portreti','Portret z obeskom'],['portreti','Portret s tatujem'],
    ['portreti','Nagajivi nasmeh'],['portreti','Pogled v kamero'],['portreti','Pogled vstran'],
    ['portreti','Svetlejši portret'],['portreti','Temnejši portret'],['portreti','Polovica v senci'],
    ['utrinki','Utrinek z odra'],['utrinki','Utrinek z odra – druga različica'],
    ['nastopi','Pioneer brez piva'],['nastopi','Pred leseno steno'],
    ['portreti','S prekrižanimi rokami'],['portreti','Originalni portret'],['portreti','Originalni nasmeh'],
    ['nastopi','Pod šotorom – pogled s strani']
  ];
  // Public selection only; the original files stay in the private archive.
  const excluded=new Set([6,11,13,17,18]);
  return labels.map(([cat,name],i)=>({
    cat,name,n:i+1,
    image:'assets/gallery/'+String(i+1).padStart(2,'0')+'.webp',
    thumb:'assets/gallery/'+String(i+1).padStart(2,'0')+'-thumb.webp'
  })).filter(p=>!excluded.has(p.n));
})();
