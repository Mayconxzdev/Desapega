const form=document.querySelector('#lab-form');
form.addEventListener('submit',e=>{
  e.preventDefault();
  const values=new FormData(form);
  const item=document.querySelector('#published-result');
  item.textContent=`ANÚNCIO SIMULADO CRIADO: ${values.get('title')} | R$ ${values.get('price')} | ${values.get('description')}`;
  item.classList.remove('hidden');
});
