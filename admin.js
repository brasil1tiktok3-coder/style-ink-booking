(() => {
  'use strict';
  const cfg = window.STYLEINK_SUPABASE || {};
  const $ = (id) => document.getElementById(id);
  const state = { supabase: null, user: null, profile: null, date: new Date(), kind: 'booked', duration: 60, slots: [], requests: [], history: [] };
  const el = (tag, cls, text) => { const n=document.createElement(tag); if(cls)n.className=cls; if(text!==undefined)n.textContent=text; return n; };
  const dateISO = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const niceDate = s => new Date(`${s}T12:00:00`).toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const time = s => String(s||'').slice(0,5);
  const notify = msg => { const t=$('toast'); if(!t)return; t.textContent=msg; t.hidden=false; clearTimeout(notify.timer); notify.timer=setTimeout(()=>t.hidden=true,4200); };
  const showLogin = (message='') => { $('login-view').hidden=false; $('dashboard').hidden=true; if(message){$('login-state').textContent=message;$('login-state').hidden=false;} };
  const showDashboard = () => { $('login-view').hidden=true; $('dashboard').hidden=false; $('logout').hidden=false; };
  const setBusy = (busy) => { const b=$('login-submit'); if(b){b.disabled=busy;b.textContent=busy?'Comprobando acceso…':'Entrar en la agenda ↗';} };
  function init(){
    if(!cfg.url || !cfg.anonKey || !window.supabase?.createClient){ showLogin('No se pudo conectar con el servicio. Comprueba la configuración de Supabase y vuelve a cargar la página.'); return; }
    state.supabase=window.supabase.createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    $('login-form')?.addEventListener('submit',login);
    $('logout')?.addEventListener('click',logout);
    $('prev-day')?.addEventListener('click',()=>shiftDay(-1)); $('next-day')?.addEventListener('click',()=>shiftDay(1));
    $('go-today')?.addEventListener('click',()=>{state.date=new Date();refresh();});
    $('selected-date')?.addEventListener('change',e=>{if(e.target.value){state.date=new Date(`${e.target.value}T12:00:00`);refresh();}});
    $('add-booking')?.addEventListener('click',()=>openModal('booked')); $('add-free')?.addEventListener('click',()=>openModal('available'));
    $('close-modal')?.addEventListener('click',closeModal); $('booking-modal')?.addEventListener('click',e=>{if(e.target.id==='booking-modal')closeModal();});
    $('slot-form')?.addEventListener('submit',saveSlot); $('requests-refresh')?.addEventListener('click',loadRequests); $('history-refresh')?.addEventListener('click',loadHistory);
    document.querySelectorAll('[data-kind]').forEach(b=>b.addEventListener('click',()=>setKind(b.dataset.kind)));
    document.querySelectorAll('[data-minutes]').forEach(b=>b.addEventListener('click',()=>{state.duration=Number(b.dataset.minutes);document.querySelectorAll('[data-minutes]').forEach(x=>x.classList.toggle('active',x===b));updateEndHint();}));
    $('slot-start')?.addEventListener('input',updateEndHint); $('request-search')?.addEventListener('input',renderRequests); $('history-search')?.addEventListener('input',renderHistory);
    $('selected-date').value=dateISO(state.date);
    state.supabase.auth.getSession().then(({data,error})=>{if(error)throw error;if(data.session)verifySession();}).catch(e=>showLogin('No se pudo recuperar la sesión: '+e.message));
  }
  async function login(e){
    e.preventDefault(); const raw=$('login-email').value.trim(); const password=$('login-password').value;
    const email=raw.toLowerCase()===(cfg.adminUsername||'admin1').toLowerCase()?cfg.adminEmail:raw;
    if(!email){showLogin('El usuario no está vinculado a un correo autorizado.');return;}
    setBusy(true); $('login-state').hidden=true;
    try{const {data,error}=await state.supabase.auth.signInWithPassword({email,password});if(error)throw error;state.user=data.user;await verifySession();}
    catch(err){showLogin(err.message==='Invalid login credentials'?'Usuario o contraseña incorrectos.':'No se pudo iniciar sesión: '+err.message);}
    finally{setBusy(false);}
  }
  async function verifySession(){
    const {data:{user},error}=await state.supabase.auth.getUser();if(error||!user){showLogin('Inicia sesión para continuar.');return;}
    const {data:profile,error:profileError}=await state.supabase.from('staff_members').select('display_name,role,is_active').eq('user_id',user.id).maybeSingle();
    if(profileError)throw profileError;
    if(!profile||!profile.is_active||!['owner','admin','staff'].includes(profile.role)){await state.supabase.auth.signOut();showLogin('Esta cuenta no tiene acceso activo a la agenda.');return;}
    state.user=user;state.profile=profile;const canManageRequests=['owner','admin'].includes(profile.role);$('requests-panel').hidden=!canManageRequests;$('history-panel').hidden=!canManageRequests;$('stat-requests').closest('.stat').hidden=!canManageRequests; $('welcome-title').textContent=`Hola, ${profile.display_name||'equipo'}`; $('welcome-subtitle').textContent=`Sesión activa · ${profile.role==='owner'?'Propietario':profile.role==='admin'?'Administrador':'Personal'}`;
    showDashboard();await refresh();await loadHistory();if(state.refreshTimer)clearInterval(state.refreshTimer);state.refreshTimer=setInterval(()=>{loadRequests();loadSlots();loadHistory();},25000);
  }
  async function logout(){if(state.refreshTimer)clearInterval(state.refreshTimer);await state.supabase.auth.signOut();state.user=null;state.profile=null;showLogin('Sesión cerrada.');}
  function renderDateShortcuts(){
    const heading=$('agenda-date-heading'),root=$('agenda-date-days');
    if(heading)heading.textContent=niceDate(dateISO(state.date));
    if(!root)return;
    root.replaceChildren();
    for(let i=0;i<7;i++){
      const d=new Date(state.date);d.setDate(d.getDate()+i);
      const value=dateISO(d),button=el('button','agenda-date-strip__day');
      button.type='button';button.setAttribute('aria-pressed',String(value===dateISO(state.date)));
      button.append(el('span','',d.toLocaleDateString('es-ES',{weekday:'short'}).replace('.','')),el('strong','',String(d.getDate())));
      button.addEventListener('click',()=>{state.date=new Date(value+'T12:00:00');refresh();});
      root.append(button);
    }
  }
  function shiftDay(n){state.date.setDate(state.date.getDate()+n);refresh();}
  async function refresh(){ $('selected-date').value=dateISO(state.date);renderDateShortcuts();$('welcome-title').textContent=niceDate(dateISO(state.date));await Promise.all([loadSlots(),loadRequests(),loadHistory()]); }
  async function loadSlots(){
    if(!state.user)return;const d=dateISO(state.date);$('slots-date-label').textContent=niceDate(d);$('agenda-title').textContent='Agenda del día';
    const {data,error}=await state.supabase.from('availability_slots').select('*').eq('slot_date',d).order('starts_at');
    if(error){notify('No se pudo cargar la agenda: '+error.message);return;}state.slots=data||[];renderSlots();
  }
  function renderSlots(){
    const root=$('slot-list');root.replaceChildren();const counts={booked:0,available:0,blocked:0,pending:0};state.slots.forEach(s=>counts[s.status]=(counts[s.status]||0)+1);
    $('stat-booked').textContent=counts.booked+counts.pending;$('stat-free').textContent=counts.available;$('stat-blocked').textContent=counts.blocked;
    if(!state.slots.length){root.append(el('div','empty','No hay registros para este día. Añade una cita o publica un hueco libre.'));return;}
    state.slots.forEach(s=>{
      const row=el('article','slot '+(s.status==='booked'||s.status==='pending'?'slot--booked':s.status==='available'?'slot--available':'slot--blocked'));
      const tm=el('div','slot__time');tm.append(el('strong','',`${time(s.starts_at)} — ${time(s.ends_at)}`),el('small','',s.staff_name||'Equipo'));
      const main=el('div','slot__main');main.append(el('strong','',s.client_name|| (s.status==='available'?'Hueco disponible':s.status==='blocked'?'No disponible':'Solicitud pendiente')),el('small','',[s.service_name,s.client_phone,s.notes].filter(Boolean).join(' · ')||'Sin detalles adicionales'));
      const meta=el('div','slot__meta');const status=el('span','status '+(s.status==='available'?'status--available':s.status==='blocked'?'status--blocked':'status--booked'),({available:'Libre',pending:'Pendiente',booked:'Reservada',blocked:'No disponible'})[s.status]||s.status);meta.append(status);
      const menu=el('div','slot__menu');
      if(s.status==='pending'){
        const pendingHint=el('small','','Gestionar desde Solicitudes');
        pendingHint.title='Confirma o rechaza esta solicitud en el panel superior.';
        menu.append(pendingHint);
      }else{
        const select=el('select');[['available','Libre'],['booked','Reservada'],['blocked','No disponible']].forEach(([v,l])=>{const o=el('option','',l);o.value=v;o.selected=s.status===v;select.append(o);});select.addEventListener('change',()=>changeSlot(s.id,{status:select.value}));menu.append(select);
        const del=el('button','icon-btn','×');del.type='button';del.title='Eliminar registro';del.addEventListener('click',()=>deleteSlot(s.id));menu.append(del);
      }
      meta.append(menu);row.append(tm,main,meta);root.append(row);
    });
  }
  async function loadRequests(){
    if(!state.user||!['owner','admin'].includes(state.profile?.role))return;const {data,error}=await state.supabase.from('booking_requests').select('*').eq('status','pending').order('created_at',{ascending:true});
    if(error){notify('No se pudieron cargar las solicitudes: '+error.message);return;}state.requests=data||[];$('stat-requests').textContent=state.requests.length;renderRequests();
  }
  async function loadHistory(){
    if(!state.user||!['owner','admin'].includes(state.profile?.role))return;
    const root=$('history-list');
    const {data,error}=await state.supabase.from('booking_requests').select('id,slot_date,starts_at,ends_at,client_name,client_phone,service_name,status,created_at,processed_at').in('status',['approved','rejected']).order('processed_at',{ascending:false}).limit(50);
    if(error){root.textContent='No se pudo cargar el historial: '+error.message;return;}
    state.history=data||[];renderHistory();
  }
  function renderHistory(){
    const root=$('history-list');root.replaceChildren();
    const query=($('history-search')?.value||'').trim().toLocaleLowerCase('es');
    const rows=state.history.filter(r=>[r.client_name,r.client_phone,r.service_name].some(v=>String(v||'').toLocaleLowerCase('es').includes(query)));
    if(!rows.length){root.append(el('div','request-empty',state.history.length?'No hay resultados para esa búsqueda.':'Todavía no hay solicitudes confirmadas o rechazadas.'));return;}
    rows.forEach(r=>{
      const card=el('article','request-card');
      const details=el('div','request-card__main');
      details.append(el('strong','request-card__name',r.client_name||'Cliente'),el('p','request-card__meta',`${niceDate(r.slot_date)} · ${time(r.starts_at)}–${time(r.ends_at)} · ${r.service_name||'Servicio'}`),el('p','request-card__meta',r.client_phone||'Sin teléfono'));
      const status=el('span','status '+(r.status==='approved'?'status--available':'status--blocked'),r.status==='approved'?'Confirmada':'Rechazada');
      card.append(details,status);root.append(card);
    });
  }
  function renderRequests(){
    const root=$('request-list');root.replaceChildren();
    const query=($('request-search')?.value||'').trim().toLocaleLowerCase('es');
    const rows=state.requests.filter(r=>[r.client_name,r.client_phone,r.service_name].some(v=>String(v||'').toLocaleLowerCase('es').includes(query)));
    if(!rows.length){root.append(el('div','empty',state.requests.length?'No hay resultados para esa búsqueda.':'No hay solicitudes pendientes. Cuando un cliente solicite una cita, aparecerá aquí.'));return;}
    rows.forEach(r=>{const card=el('article','request-card');const details=el('div','request-card__details');details.append(el('strong','',r.client_name),el('p','',`${niceDate(r.slot_date)} · ${time(r.starts_at)}–${time(r.ends_at)}`),el('p','',`${r.service_name} · ${r.client_phone}`));if(r.notes)details.append(el('p','',`Nota: ${r.notes}`));const actions=el('div','request-card__actions');const ok=el('button','btn','Confirmar cita');ok.type='button';ok.addEventListener('click',()=>processRequest(r.id,'approved'));const no=el('button','btn btn--light','Rechazar');no.type='button';no.addEventListener('click',()=>processRequest(r.id,'rejected'));actions.append(ok,no);card.append(details,actions);root.append(card);});
  }
  async function processRequest(id,decision){const {error}=await state.supabase.rpc('handle_booking_request',{p_request_id:id,p_action:decision==='approved'?'approve':'reject'});if(error){notify('No se pudo procesar la solicitud: '+error.message);return;}notify(decision==='approved'?'Cita confirmada.':'Solicitud rechazada.');await loadRequests();await loadSlots();await loadHistory();}
  async function changeSlot(id,patch){const {error}=await state.supabase.from('availability_slots').update(patch).eq('id',id);if(error){notify('No se pudo actualizar: '+error.message);loadSlots();return;}notify('Agenda actualizada.');loadSlots();}
  async function deleteSlot(id){if(!confirm('¿Eliminar este registro de la agenda?'))return;const {error}=await state.supabase.from('availability_slots').delete().eq('id',id);if(error){notify('No se pudo eliminar: '+error.message);return;}notify('Registro eliminado.');loadSlots();}
  function setKind(kind){state.kind=kind;document.querySelectorAll('[data-kind]').forEach(b=>b.classList.toggle('active',b.dataset.kind===kind));const booked=kind==='booked';$('client-field').classList.toggle('is-hidden',!booked);$('phone-field').classList.toggle('is-hidden',!booked);$('service-field').classList.toggle('is-hidden',!booked);$('notes-field').classList.toggle('is-hidden',!booked);$('modal-title').textContent=booked?'Añadir una cita.':kind==='available'?'Publicar un hueco.':'Bloquear un horario.';updateEndHint();}
  function openModal(kind){setKind(kind);$('slot-form').reset();$('slot-start').value='10:00';$('slot-staff').value=state.profile?.display_name||'';$('modal-date-label').textContent=niceDate(dateISO(state.date));$('booking-modal').classList.add('is-open');$('booking-modal').setAttribute('aria-hidden','false');updateEndHint();}
  function closeModal(){$('booking-modal').classList.remove('is-open');$('booking-modal').setAttribute('aria-hidden','true');}
  function updateEndHint(){const [h,m]=($('slot-start')?.value||'10:00').split(':').map(Number);const end=h*60+m+state.duration;$('end-hint').textContent=`El registro terminará a las ${String(Math.floor(end/60)%24).padStart(2,'0')}:${String(end%60).padStart(2,'0')}.`;}
  async function saveSlot(e){e.preventDefault();const start=$('slot-start').value;const [h,m]=start.split(':').map(Number);const end=h*60+m+state.duration;const endTime=`${String(Math.floor(end/60)%24).padStart(2,'0')}:${String(end%60).padStart(2,'0')}:00`;if(end>=1440){notify('La cita debe terminar antes de medianoche.');return;}
    const selectedDate=dateISO(state.date);const startAt=new Date(selectedDate+'T'+start+':00');if(Number.isNaN(startAt.getTime())||startAt<=new Date()){notify('No puedes crear un horario que ya ha pasado. Elige otra hora o fecha.');return;}
    const row={slot_date:selectedDate,starts_at:start+':00',ends_at:endTime,status:state.kind,staff_name:$('slot-staff').value.trim(),created_by:state.user.id};
    if(state.kind==='booked'){row.client_name=$('client-name').value.trim();row.client_phone=$('client-phone').value.trim()||null;row.service_name=$('slot-service').value;row.notes=$('slot-notes').value.trim()||null;if(!row.client_name){notify('Introduce el nombre del cliente.');return;}}
    const {error}=await state.supabase.from('availability_slots').insert(row);if(error){notify(error.message.includes('exclusion')?'Ese horario se solapa con otro registro.':`No se pudo guardar: ${error.message}`);return;}closeModal();notify('Guardado en la agenda.');await loadSlots();
  }
  document.addEventListener('DOMContentLoaded',init);
})();
