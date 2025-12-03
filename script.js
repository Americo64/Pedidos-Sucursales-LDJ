document.addEventListener('DOMContentLoaded', () => {

    // --- 0. SEGURIDAD ---
    const APP_PIN = "1234"; 
    
    const loginModal = document.getElementById('login-modal');
    const loginForm = document.getElementById('login-form');
    const loginInput = document.getElementById('login-pin');
    const loginError = document.getElementById('login-error');
    const mainBody = document.getElementById('main-body');

    loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (loginInput.value === APP_PIN) {
            loginModal.classList.add('hidden');
            mainBody.classList.remove('overflow-hidden');
            showToast('Acceso Concedido', 'success');
        } else {
            loginError.classList.remove('hidden');
            loginInput.value = ''; loginInput.focus();
            showToast('PIN Incorrecto', 'error');
        }
    });

    // --- 1. CONFIGURACIÓN Y ESTADO ---
    const DEMAND_MULTIPLIER = 1.5; 
    
    let branchInventories = {};
    try { branchInventories = JSON.parse(localStorage.getItem('pedidosBranchInventories')) || {}; } catch (e) { branchInventories = {}; }

    let branches = JSON.parse(localStorage.getItem('appBranches')) || ['Villa 1', 'Villa 2', 'Manchay'];
    let masterProductList = []; 
    let currentBranch = 'Villa 1';
    let currentSearchTerm = '';
    let currentCategoryFilter = '';
    
    let expandedCategories = new Set();

    // --- 2. FUNCIONES AUXILIARES ---
    function showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        if (!container) return;
        // COLORES SOBRIOS PARA NOTIFICACIONES
        const colors = { 
            success: 'bg-emerald-100 border-emerald-400 text-emerald-800', 
            error: 'bg-red-100 border-red-400 text-red-800', 
            warning: 'bg-amber-100 border-amber-400 text-amber-800', 
            info: 'bg-gray-100 border-gray-400 text-gray-800' 
        };
        const icons = { success: '<i class="fa-solid fa-check"></i>', error: '<i class="fa-solid fa-triangle-exclamation"></i>', warning: '<i class="fa-solid fa-fire"></i>', info: '<i class="fa-solid fa-info"></i>' };
        
        const toast = document.createElement('div');
        toast.className = `flex items-center w-full p-4 mb-4 rounded-lg shadow-lg border-l-4 transition-all duration-300 transform translate-x-full ${colors[type] || colors.info}`;
        toast.innerHTML = `<div class="w-8 h-8 flex-shrink-0 flex items-center justify-center text-lg">${icons[type]}</div><div class="ml-3 text-sm font-medium">${message}</div>`;
        container.appendChild(toast);
        requestAnimationFrame(() => toast.classList.remove('translate-x-full'));
        setTimeout(() => { toast.classList.add('opacity-0', 'translate-y-[-20px]'); setTimeout(() => toast.remove(), 300); }, 3000);
    }

    function saveBranches() { localStorage.setItem('appBranches', JSON.stringify(branches)); populateBranchSelects(); }
    function saveInventories() { localStorage.setItem('pedidosBranchInventories', JSON.stringify(branchInventories)); }
    function saveMasterList() { localStorage.setItem('masterProductList', JSON.stringify(masterProductList)); }

    function populateBranchSelects() {
        const select = document.getElementById('branch-selector');
        if (!select) return;
        const current = select.value || currentBranch;
        select.innerHTML = '';
        branches.forEach(b => select.innerHTML += `<option value="${b}">${b}</option>`);
        
        if (branches.includes(current)) {
            select.value = current;
            currentBranch = current;
        } else if (branches.length > 0) {
            select.value = branches[0];
            currentBranch = branches[0];
        }
    }

    function isWeekendSelected() {
        const input = document.getElementById('order-date');
        if (!input || !input.value) return false;
        const date = new Date(input.value + "T00:00:00");
        const day = date.getDay();
        return (day === 0 || day === 5 || day === 6);
    }

    function getSelectedDateString() {
        const input = document.getElementById('order-date');
        if (!input || !input.value) return new Date().toLocaleDateString('es-ES');
        const [year, month, day] = input.value.split('-');
        return `${day}/${month}/${year}`;
    }

    // --- 3. LÓGICA PRINCIPAL ---
    function initPedidosApp(baseProducts) {
        const storedMaster = localStorage.getItem('masterProductList');
        if (!storedMaster) {
            const oldCustom = JSON.parse(localStorage.getItem('customProducts')) || [];
            masterProductList = [...baseProducts, ...oldCustom];
            masterProductList = masterProductList.map((p, idx) => ({
                ...p,
                id: p.id || `gen_${Date.now()}_${idx}`
            }));
            saveMasterList();
        } else {
            masterProductList = JSON.parse(storedMaster);
        }

        const highDemandToggle = document.getElementById('high-demand-toggle');
        const dateInput = document.getElementById('order-date');

        if (dateInput && !dateInput.value) { dateInput.valueAsDate = new Date(); }

        function getSyncedInventory(branchName) {
            let savedInventory = branchInventories[branchName] || [];
            if (savedInventory.length === 0) {
                return masterProductList.map(p => ({
                    ...p,
                    min_stock: (p.min_stocks && p.min_stocks[branchName]) || 0,
                    safety_stock: Math.ceil(((p.min_stocks && p.min_stocks[branchName]) || 0) * 0.25),
                    stock_actual: 0
                }));
            }
            return masterProductList.map(masterItem => {
                const savedItem = savedInventory.find(s => s.id === masterItem.id);
                const currentMin = (masterItem.min_stocks && masterItem.min_stocks[branchName]) || 0;
                return {
                    ...masterItem,
                    min_stock: currentMin,
                    safety_stock: Math.ceil(currentMin * 0.25),
                    stock_actual: savedItem ? savedItem.stock_actual : 0
                };
            });
        }

        function loadBranchData() {
            if (!currentBranch) return;
            const inventory = getSyncedInventory(currentBranch);
            branchInventories[currentBranch] = inventory;
            const filtered = inventory.filter(p => 
                p.name.toLowerCase().includes(currentSearchTerm.toLowerCase()) &&
                (currentCategoryFilter === '' || p.category === currentCategoryFilter)
            );
            renderInventory(filtered);
        }

        function renderInventory(data) {
            const container = document.getElementById('inventory-container');
            container.innerHTML = '';

            if (data.length === 0) { 
                container.innerHTML = '<div class="text-center p-10 italic text-gray-500">No hay productos coincidentes.</div>'; 
                return; 
            }

            const highDemand = highDemandToggle.checked; 
            let totalPedido = 0;

            const groupedData = {};
            data.forEach(p => {
                if (!groupedData[p.category]) groupedData[p.category] = [];
                groupedData[p.category].push(p);
            });

            const sortedCategories = Object.keys(groupedData).sort();

            sortedCategories.forEach(category => {
                const products = groupedData[category];
                // Sin ordenamiento por nombre para respetar orden manual

                const section = document.createElement('div');
                section.className = 'mb-3 bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden';

                // CABECERA ACORDEÓN: GRIS PROFESIONAL
                const header = document.createElement('div');
                header.className = 'flex justify-between items-center p-4 bg-gray-100 cursor-pointer hover:bg-gray-200 transition-colors select-none border-b border-gray-100';
                header.innerHTML = `
                    <div class="flex items-center gap-3">
                        <h3 class="text-lg font-bold text-gray-800 uppercase">${category}</h3>
                        <span class="px-2 py-0.5 text-xs font-semibold text-gray-600 bg-gray-300 rounded-full">${products.length}</span>
                    </div>
                    <i class="fa-solid fa-chevron-down text-gray-500 transition-transform duration-300"></i>
                `;

                const content = document.createElement('div');
                const isExpanded = expandedCategories.has(category) || currentSearchTerm !== '' || currentCategoryFilter !== '';
                
                content.className = isExpanded 
                    ? 'p-2 space-y-2 bg-white' 
                    : 'hidden p-2 space-y-2 bg-white';

                if(isExpanded) {
                    header.querySelector('i').style.transform = 'rotate(180deg)';
                }

                header.addEventListener('click', () => {
                    const wasHidden = content.classList.contains('hidden');
                    content.classList.toggle('hidden');
                    const icon = header.querySelector('i');
                    if (wasHidden) { expandedCategories.add(category); icon.style.transform = 'rotate(180deg)'; } 
                    else { expandedCategories.delete(category); icon.style.transform = 'rotate(0deg)'; }
                });

                products.forEach(product => {
                    const baseMin = product.min_stock || 0;
                    const effectiveMin = highDemand ? Math.ceil(baseMin * DEMAND_MULTIPLIER) : baseMin;
                    const stock = product.stock_actual || 0;
                    const pedido = Math.max(0, effectiveMin - stock);
                    totalPedido += pedido;
                    const needsOrder = pedido > 0;

                    let lastUpdateStr = '';
                    if (product.last_updated) {
                        const d = new Date(product.last_updated);
                        if(!isNaN(d.getTime())) lastUpdateStr = `Act: ${d.getDate()}/${d.getMonth()+1} ${d.getHours()}:${d.getMinutes().toString().padStart(2,'0')}`;
                    }

                    // ALERTA VISUAL: ÁMBAR EN LUGAR DE NARANJA CHILLÓN
                    const minDisplay = (highDemand && effectiveMin > baseMin) 
                        ? `<span class="text-amber-700 font-bold" title="Original: ${baseMin}">${effectiveMin} 🔥</span>` : baseMin;

                    const card = document.createElement('div');
                    card.className = `p-3 border rounded-lg grid grid-cols-12 gap-x-2 items-center transition-colors duration-200 ${needsOrder ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'} hover:bg-gray-50`;
                    card.innerHTML = `
                        <div class="col-span-12 sm:col-span-6 truncate flex justify-between items-center">
                            <div class="truncate">
                                <p class="font-semibold text-gray-800 truncate" title="${product.name}">${product.name}</p>
                                <div class="flex justify-between items-center pr-2">
                                    <p class="text-xs text-gray-500">U.Med: ${product.u_med} | Mín: ${minDisplay}</p>
                                    <p class="text-[10px] text-gray-400 font-mono">${lastUpdateStr}</p>
                                </div>
                            </div>
                            <div class="flex gap-2 ml-2 flex-shrink-0">
                                <button onclick="window.editProduct('${product.id}')" class="text-gray-400 hover:text-gray-700 p-1" title="Editar"><i class="fa-solid fa-pencil"></i></button>
                                <button onclick="window.deleteProduct('${product.id}')" class="text-red-300 hover:text-red-600 p-1" title="Eliminar"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                        <div class="col-span-4 sm:col-span-2 text-center"><p class="text-xs text-gray-500 mb-1">Stock Seg.</p><p class="text-base font-bold text-gray-600">${product.safety_stock || 0}</p></div>
                        <div class="col-span-4 sm:col-span-2 text-center"><p class="text-xs text-gray-500 mb-1">Actual</p>
                            <input type="number" min="0" data-id="${product.id}" value="${stock}" class="stock-input w-full text-center p-1.5 border rounded-md font-semibold focus:ring-gray-500 focus:border-gray-500 transition duration-150" onfocus="this.select()" />
                        </div>
                        <div class="col-span-4 sm:col-span-2 text-center"><p class="text-xs text-gray-500 mb-1">Pedido</p><p class="text-xl font-extrabold ${needsOrder ? 'text-amber-600 animate-pulse' : 'text-emerald-600'}">${pedido}</p></div>
                    `;
                    content.appendChild(card);
                });

                section.appendChild(header);
                section.appendChild(content);
                container.appendChild(section);
            });

            document.getElementById('total-pedido').textContent = totalPedido;
            renderOrderSummary(data, highDemand);
        }

        function renderOrderSummary(data, highDemand) {
            const container = document.getElementById('order-summary-content');
            const toOrder = data.filter(p => {
                const effectiveMin = highDemand ? Math.ceil((p.min_stock||0)*DEMAND_MULTIPLIER) : (p.min_stock||0);
                return Math.max(0, effectiveMin - (p.stock_actual||0)) > 0;
            }).sort((a,b) => a.category.localeCompare(b.category));

            if (toOrder.length === 0) {
                container.innerHTML = '<p class="text-gray-500 text-center italic">¡Inventario completo! No se requiere pedido.</p>';
                return;
            }

            let html = highDemand ? '<p class="text-xs text-amber-700 font-bold text-center mb-2">🔥 Alta Demanda (+50%) Activa</p>' : '';
            let cat = '';
            toOrder.forEach(p => {
                if (p.category !== cat) { cat = p.category; html += `<p class="font-bold text-md mt-4 text-gray-800 uppercase border-b border-gray-200">${cat}</p>`; }
                const min = highDemand ? Math.ceil((p.min_stock||0)*DEMAND_MULTIPLIER) : (p.min_stock||0);
                html += `<div class="flex justify-between items-center text-sm ml-2 mt-1"><span>${p.name}</span> <span class="font-bold text-gray-900">${min - (p.stock_actual||0)} ${p.u_med}</span></div>`;
            });
            container.innerHTML = html;
        }

        // --- FUNCIONES CRUD ---
        window.deleteProduct = function(id) {
            if(confirm('¿Eliminar producto permanentemente?')) {
                masterProductList = masterProductList.filter(p => p.id !== id);
                saveMasterList();
                for (let b in branchInventories) { if (branchInventories[b]) branchInventories[b] = branchInventories[b].filter(p => p.id !== id); }
                saveInventories(); loadBranchData(); showToast('Producto eliminado', 'success');
            }
        };

        window.editProduct = function(id) {
            const product = masterProductList.find(p => p.id === id);
            if (!product) return;
            document.getElementById('product-modal-title').innerText = 'Editar Producto';
            document.getElementById('edit-product-id').value = product.id;
            document.getElementById('new-product-name').value = product.name;
            document.getElementById('new-product-category').value = product.category;
            document.getElementById('new-product-umed').value = product.u_med;
            const container = document.getElementById('new-product-min-stocks');
            container.innerHTML = '';
            branches.forEach(b => {
                const val = (product.min_stocks && product.min_stocks[b]) || 0;
                container.innerHTML += `<div><label class="text-xs">${b}</label><input type="number" data-b="${b}" class="w-full border p-1" value="${val}"></div>`;
            });
            document.getElementById('add-product-modal').classList.remove('hidden');
        };

        // --- LISTENERS ---
        dateInput.addEventListener('change', () => {
            const isWeekend = isWeekendSelected();
            const wasChecked = highDemandToggle.checked;
            if (isWeekend && !wasChecked) { highDemandToggle.checked = true; showToast('Alta Demanda activada por fecha', 'warning'); }
            else if (!isWeekend && wasChecked) { highDemandToggle.checked = false; showToast('Alta Demanda desactivada', 'info'); }
            updateDayHeader(); loadBranchData();
        });

        highDemandToggle.addEventListener('change', () => {
            loadBranchData(); showToast(highDemandToggle.checked ? 'Modo Alta Demanda ACTIVADO' : 'Modo Alta Demanda Desactivado', 'info');
        });

        function updateDayHeader() {
            const header = document.getElementById('day-header');
            if (isWeekendSelected()) header.innerHTML = '<span class="text-xl font-bold text-amber-300">¡ES FIN DE SEMANA!</span>';
            else header.innerHTML = `<span class="text-lg text-gray-300">Fecha: ${getSelectedDateString()}</span>`;
        }

        function updateStock(id, val) {
            const p = branchInventories[currentBranch].find(x => x.id === id);
            if (p) { p.stock_actual = val; p.last_updated = new Date().toISOString(); saveInventories(); loadBranchData(); }
        }

        populateBranchSelects();
        
        const catSelect = document.getElementById('category-filter');
        catSelect.innerHTML = '<option value="">Todas las categorías</option>';
        const uniqueCats = [...new Set(masterProductList.map(p=>p.category))].sort();
        uniqueCats.forEach(c => catSelect.innerHTML += `<option value="${c}">${c}</option>`);

        if (isWeekendSelected()) { highDemandToggle.checked = true; updateDayHeader(); }

        loadBranchData();

        document.getElementById('branch-selector').addEventListener('change', (e) => { currentBranch = e.target.value; loadBranchData(); });
        document.getElementById('search-input').addEventListener('input', (e) => { currentSearchTerm = e.target.value; loadBranchData(); });
        document.getElementById('category-filter').addEventListener('change', (e) => { currentCategoryFilter = e.target.value; loadBranchData(); });
        document.getElementById('inventory-container').addEventListener('change', (e) => {
            if (e.target.classList.contains('stock-input')) {
                const val = parseInt(e.target.value);
                if (val >= 0) updateStock(e.target.dataset.id, val); else e.target.value = 0;
            }
        });
        
        // --- BOTONES EXPORTACIÓN ---
        document.getElementById('whatsapp-btn').addEventListener('click', () => {
            const hd = highDemandToggle.checked; const mult = hd ? DEMAND_MULTIPLIER : 1;
            const data = branchInventories[currentBranch].filter(p => (Math.ceil((p.min_stock||0)*mult) - p.stock_actual) > 0).sort((a,b) => a.category.localeCompare(b.category));
            if (data.length === 0) return showToast('Nada que pedir', 'error');
            let message = `*PEDIDO ${currentBranch.toUpperCase()} - ${getSelectedDateString()}*${hd ? ' (ALTA)' : ''}%0A`;
            let cat = '';
            data.forEach(p => {
                if(p.category !== cat) { cat = p.category; message += `%0A*--- ${cat} ---*%0A`; }
                const min = Math.ceil((p.min_stock||0)*mult); message += `- ${p.name}: ${min - p.stock_actual} ${p.u_med}%0A`;
            });
            window.open(`https://wa.me/?text=${message}`, '_blank');
        });

        document.getElementById('excel-btn').addEventListener('click', () => {
            const hd = highDemandToggle.checked; const mult = hd ? DEMAND_MULTIPLIER : 1;
            const data = branchInventories[currentBranch].filter(p => (Math.ceil((p.min_stock||0)*mult) - p.stock_actual) > 0).sort((a,b) => a.category.localeCompare(b.category));
            if (data.length === 0) return showToast('Nada que exportar', 'error');
            let csvContent = "\uFEFFCategoria;Producto;Unidad;Stock Actual;Stock Minimo;Pedido\n";
            data.forEach(p => {
                const min = Math.ceil((p.min_stock||0)*mult); const pedido = min - p.stock_actual; const cleanName = p.name.replace(/(\r\n|\n|\r)/gm, " ").trim();
                csvContent += `"${p.category}";"${cleanName}";"${p.u_med}";${p.stock_actual};${min};${pedido}\n`;
            });
            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }); const link = document.createElement("a"); const url = URL.createObjectURL(blob); link.setAttribute("href", url); link.setAttribute("download", `Pedido_${currentBranch}_${getSelectedDateString().replace(/\//g,'-')}.csv`); document.body.appendChild(link); link.click(); document.body.removeChild(link);
        });

        const pdfBtn = document.getElementById('pdf-dropdown-btn'); const pdfMenu = document.getElementById('pdf-options');
        pdfBtn.onclick = () => { let html=`<a href="#" class="block px-4 py-2 hover:bg-gray-100" onclick="window.genPDF('all')">Completo</a>`; uniqueCats.forEach(c=>html+=`<a href="#" class="block px-4 py-2 hover:bg-gray-100" onclick="window.genPDF('${c}')">${c}</a>`); pdfMenu.querySelector('div').innerHTML=html; pdfMenu.classList.toggle('hidden'); };
        const jpgBtn = document.getElementById('jpg-dropdown-btn'); const jpgMenu = document.getElementById('jpg-options');
        jpgBtn.onclick = () => { let html=''; uniqueCats.forEach(c => html += `<a href="#" class="block px-4 py-2 hover:bg-gray-100" onclick="window.genJPG('${c}')">${c}</a>`); jpgMenu.querySelector('div').innerHTML = html; jpgMenu.classList.toggle('hidden'); };

        // --- PDF CON COLOR GRIS OSCURO ---
        window.genPDF = function(cat) {
            const { jsPDF } = window.jspdf; const doc = new jsPDF(); const hd = highDemandToggle.checked; const mult = hd ? DEMAND_MULTIPLIER : 1; const dateStr = getSelectedDateString();
            const allItems = branchInventories[currentBranch].filter(p => (Math.ceil((p.min_stock||0)*mult) - p.stock_actual) > 0);
            if(allItems.length===0) return showToast('Nada','error');
            let cats = (cat==='all') ? [...new Set(allItems.map(p=>p.category))].sort() : [cat];
            cats = cats.filter(c => allItems.some(p=>p.category===c));
            if(cats.length===0) return showToast('Nada','error');
            cats.forEach((category, i) => {
                if(i>0) doc.addPage();
                const data = allItems.filter(p=>p.category===category).map(p=>[p.name, p.u_med, String(p.stock_actual), String(Math.ceil((p.min_stock||0)*mult)-p.stock_actual)]);
                doc.setFontSize(14); doc.setFont("helvetica","bold"); doc.setTextColor(33, 33, 33); // GRIS CASI NEGRO
                doc.text(`PEDIDO ${currentBranch.toUpperCase()} - ${dateStr}${hd?' (ALTA)':''}`,14,15);
                doc.setFontSize(12); doc.setTextColor(100); doc.text(category,14,23);
                // HEADER GRIS OSCURO #1F2937 (RGB 31, 41, 55)
                doc.autoTable({head:[['Producto','U.Med','Stock','Pedido']], body:data, startY:28, theme:'grid', styles:{fontSize:10, cellPadding:3, valign:'middle', lineColor:[200,200,200]}, headStyles:{fillColor:[31, 41, 55], textColor:255, fontStyle:'bold', halign:'center'}, columnStyles:{0:{halign:'left'}, 1:{halign:'center'}, 2:{halign:'center'}, 3:{halign:'center', fontStyle:'bold'}}, margin:{bottom:20}});
            });
            const pCount=doc.internal.getNumberOfPages(); const pW=doc.internal.pageSize.width; const pH=doc.internal.pageSize.height;
            for(let i=1; i<=pCount; i++){ doc.setPage(i); doc.setFontSize(9); doc.setTextColor(100); doc.text(`Página ${i} de ${pCount}`, pW-14, pH-10, {align:'right'}); }
            doc.save(`Pedido_${currentBranch.replace(/ /g,'_')}_${dateStr.replace(/\//g,'_')}.pdf`); pdfMenu.classList.add('hidden');
        };

        // --- JPG CON COLOR GRIS OSCURO ---
        window.genJPG = async function(cat) {
            const hd = highDemandToggle.checked; const mult = hd ? DEMAND_MULTIPLIER : 1;
            const data = branchInventories[currentBranch].filter(p => (Math.ceil((p.min_stock||0)*mult) - p.stock_actual) > 0 && p.category === cat);
            if(data.length === 0) return showToast('Nada que pedir','error');
            const div = document.createElement('div');
            div.style.cssText = `position:absolute; left:-9999px; top:0; width:800px; padding:40px; background:white; font-family:'Inter',sans-serif; box-sizing:border-box;`;
            const dateStr = getSelectedDateString();
            // HEADER GRIS OSCURO #1F2937
            let html = `<h2 style="text-align:center; margin-bottom:25px; color:#1F2937; font-size:24px; font-weight:800; text-transform:uppercase;">PEDIDO ${currentBranch.toUpperCase()} - ${cat} - ${dateStr}</h2>
                <table style="width:100%; border-collapse:collapse; background:white; border:1px solid #e5e7eb;"><thead><tr style="background:#1F2937; color:white;"><th style="padding:15px; text-align:left; border:1px solid #e5e7eb; width:40%;">Producto</th><th style="padding:15px; text-align:center; border:1px solid #e5e7eb; width:20%;">U.Med</th><th style="padding:15px; text-align:center; border:1px solid #e5e7eb; width:20%;">Stock</th><th style="padding:15px; text-align:center; border:1px solid #e5e7eb; width:20%;">Pedido</th></tr></thead><tbody>`;
            data.forEach(p => {
                const min = Math.ceil((p.min_stock||0)*mult); const pedido = min - p.stock_actual;
                html += `<tr><td style="padding:12px 15px; border:1px solid #e5e7eb; color:#333;">${p.name}</td><td style="padding:12px 15px; text-align:center; border:1px solid #e5e7eb; color:#6b7280;">${p.u_med}</td><td style="padding:12px 15px; text-align:center; border:1px solid #e5e7eb; color:#6b7280;">${p.stock_actual}</td><td style="padding:12px 15px; text-align:center; border:1px solid #e5e7eb; font-weight:bold; font-size:1.1em; color:#1F2937;">${pedido}</td></tr>`;
            });
            html += `</tbody></table><div style="margin-top:20px; text-align:right; color:#9ca3af; font-size:12px;">Generado por Sistema Lo de Juan</div>`;
            div.innerHTML = html; document.body.appendChild(div);
            try { const canvas = await html2canvas(div, { scale:2, backgroundColor:"#ffffff" }); const link = document.createElement('a'); link.href = canvas.toDataURL('image/jpeg', 0.95); link.download = `Pedido_${currentBranch.replace(/\s+/g,'_')}_${cat}_${dateStr.replace(/\//g,'-')}.jpg`; link.click(); } catch(e){}
            document.body.removeChild(div); jpgMenu.classList.add('hidden');
        };

        // Modales CRUD
        document.getElementById('add-branch-btn').onclick = () => { document.getElementById('manage-branch-form').reset(); document.getElementById('branch-modal-title').innerText = 'Añadir Sucursal'; document.getElementById('original-branch-name').value = ''; document.getElementById('manage-branch-modal').classList.remove('hidden'); };
        document.getElementById('edit-branch-btn').onclick = () => { const c = document.getElementById('branch-selector').value; if(!c) return showToast('Error', 'error'); document.getElementById('branch-modal-title').innerText = 'Editar Sucursal'; document.getElementById('original-branch-name').value = c; document.getElementById('branch-name-input').value = c; document.getElementById('manage-branch-modal').classList.remove('hidden'); };
        document.getElementById('delete-branch-btn').onclick = () => { const c = document.getElementById('branch-selector').value; if(!c) return showToast('Error', 'error'); if(confirm('¿Eliminar sucursal?')) { branches = branches.filter(b => b !== c); if (branchInventories[c]) delete branchInventories[c]; masterProductList.forEach(p => { if (p.min_stocks && p.min_stocks[c]) delete p.min_stocks[c]; }); saveBranches(); saveInventories(); saveMasterList(); currentBranch = branches.length > 0 ? branches[0] : ''; showToast('Eliminado', 'success'); location.reload(); } };
        document.getElementById('manage-branch-form').onsubmit = (e) => { e.preventDefault(); const n = document.getElementById('branch-name-input').value.trim(); const o = document.getElementById('original-branch-name').value; if(!n) return; if(o) { if(n !== o) { if(branches.includes(n)) return showToast('Existe', 'error'); const i = branches.indexOf(o); if(i !== -1) branches[i] = n; if(branchInventories[o]) { branchInventories[n] = branchInventories[o]; delete branchInventories[o]; } masterProductList.forEach(p => { if(p.min_stocks && p.min_stocks[o] !== undefined) { p.min_stocks[n] = p.min_stocks[o]; delete p.min_stocks[o]; } }); currentBranch = n; } } else { if(branches.includes(n)) return showToast('Existe', 'error'); branches.push(n); currentBranch = n; } saveBranches(); saveInventories(); saveMasterList(); location.reload(); };
        document.getElementById('close-branch-modal').onclick = () => document.getElementById('manage-branch-modal').classList.add('hidden');
        
        // Modal Producto
        const pModal = document.getElementById('add-product-modal');
        document.getElementById('add-product-btn').onclick=()=>{ document.getElementById('add-product-form').reset(); document.getElementById('product-modal-title').innerText = 'Añadir Nuevo Producto'; document.getElementById('edit-product-id').value = ''; const c=document.getElementById('new-product-min-stocks'); c.innerHTML=''; branches.forEach(b=>c.innerHTML+=`<div><label class="text-xs text-gray-600">${b}</label><input type="number" data-b="${b}" class="w-full border border-gray-300 p-1 rounded" value="0"></div>`); pModal.classList.remove('hidden'); };
        document.getElementById('add-product-form').onsubmit=(e)=>{ e.preventDefault(); const eid = document.getElementById('edit-product-id').value; const n = document.getElementById('new-product-name').value; const c = document.getElementById('new-product-category').value.toUpperCase(); const u = document.getElementById('new-product-umed').value.toUpperCase(); const ms = {}; document.querySelectorAll('#new-product-min-stocks input').forEach(i => ms[i.dataset.b] = parseInt(i.value)||0); if(eid) { masterProductList = masterProductList.map(p => { if(p.id === eid) return { ...p, name:n, category:c, u_med:u, min_stocks:ms }; return p; }); showToast('Actualizado', 'success'); } else { masterProductList.push({ id: 'cust'+Date.now(), category:c, name:n, u_med:u, min_stocks:ms }); showToast('Creado', 'success'); } saveMasterList(); location.reload(); };
        document.getElementById('close-add-product-modal').onclick=()=>{ pModal.classList.add('hidden'); };
        
        // Otros
        document.getElementById('view-stats-btn').addEventListener('click', () => { const h = JSON.parse(localStorage.getItem('pedidosHistory')) || []; if(h.length === 0) return showToast('Sin historial', 'info'); const pc = {}; h.forEach(o => o.items.forEach(i => { if(!pc[i.name]) pc[i.name]=0; pc[i.name]+=i.qty; })); const sp = Object.entries(pc).sort((a,b) => b[1] - a[1]).slice(0, 10); const ctx = document.getElementById('stats-chart').getContext('2d'); if(window.myChart) window.myChart.destroy(); window.myChart = new Chart(ctx, { type: 'bar', data: { labels: sp.map(p=>p[0]), datasets: [{ label: 'Total', data: sp.map(p=>p[1]), backgroundColor: '#1F2937' }] }, options: { responsive: true, maintainAspectRatio: false } }); document.getElementById('stats-modal').classList.remove('hidden'); });
        document.getElementById('close-stats-modal').onclick = () => document.getElementById('stats-modal').classList.add('hidden');
        document.getElementById('archive-order-btn').addEventListener('click', () => { if(confirm('¿Archivar?')) saveToHistory(); });
        document.getElementById('view-history-btn').addEventListener('click', () => { const h = JSON.parse(localStorage.getItem('pedidosHistory')) || []; const l = document.getElementById('history-list'); l.innerHTML = ''; if(h.length===0) l.innerHTML = '<p class="text-center italic py-10 text-gray-500">Vacío</p>'; else h.forEach(x => { l.innerHTML += `<div class="bg-gray-50 p-3 rounded mb-2 border border-gray-200 text-gray-700"><b>${x.branch} - ${x.dateStr}</b> <span class="text-xs text-gray-500">${x.items.length} items</span></div>`; }); document.getElementById('history-modal').classList.remove('hidden'); });
        document.getElementById('close-history-modal').onclick = () => document.getElementById('history-modal').classList.add('hidden');
        document.getElementById('reset-stock-btn').addEventListener('click', () => { if(confirm('¿Reiniciar?')) { branchInventories[currentBranch].forEach(p=>p.stock_actual=0); saveInventories(); loadBranchData(); } });
        document.getElementById('copy-order-btn').addEventListener('click', async () => { try { await navigator.clipboard.writeText(document.getElementById('order-summary-content').innerText); showToast('Copiado'); } catch(e){} });
        document.getElementById('order-summary-toggle').addEventListener('click', () => document.getElementById('order-summary-content').classList.toggle('hidden'));
    }

    if (typeof baseProducts !== 'undefined') { initPedidosApp(baseProducts); }
});