import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getFirestore, collection, addDoc, getDocs, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Configuración de tu proyecto almacen-web-2026 / REPORTE 102020
const firebaseConfig = {
    apiKey: "AIzaSyAX-WKQe_AvWQzNswGC1QIMRzz3RTMZB2o",
    authDomain: "almacen-web-2026.firebaseapp.com",
    projectId: "almacen-web-2026",
    storageBucket: "almacen-web-2026.firebasestorage.app",
    messagingSenderId: "777489188342",
    appId: "1:777489188342:web:992bdeeeaa8bd89409f3d7"
};

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app);

let activeData = [];
let currentlyDisplayedData = [];
let historicalSnapshots = [];
let chartInstance = null;
let currentTimestampStr = '';

// Carga inicial
window.addEventListener('DOMContentLoaded', () => {
    loadLatestData();
    setupFileUploader();
});

// 1. Cargar el último corte de información guardado
window.loadLatestData = async function() {
    try {
        await fetchHistoryList();

        const q = query(collection(db, "historial_cargas"), orderBy("timestamp", "desc"), limit(1));
        const snap = await getDocs(q);

        if (!snap.empty) {
            const latestDoc = snap.docs[0].data();
            renderDataset(latestDoc.records, latestDoc.formattedDate, false);
        } else {
            // Fallback a colección REPORTE directa
            const repSnap = await getDocs(collection(db, "REPORTE"));
            const docs = [];
            repSnap.forEach(d => docs.push({ id: d.id, ...d.data() }));
            
            const now = new Date().toLocaleString();
            renderDataset(formatRawDocs(docs), now, false);
        }
    } catch (err) {
        console.error("Error al cargar último corte:", err);
    }
};

// 2. Obtener lista del historial de cortes
async function fetchHistoryList() {
    try {
        const q = query(collection(db, "historial_cargas"), orderBy("timestamp", "desc"));
        const snap = await getDocs(q);
        
        historicalSnapshots = [];
        const historySelect = document.getElementById('historySelect');
        historySelect.innerHTML = '';

        if (snap.empty) {
            historySelect.innerHTML = `<option value="latest">Sin archivos cargados</option>`;
            return;
        }

        snap.forEach((d, idx) => {
            const data = d.data();
            historicalSnapshots.push({ id: d.id, ...data });

            const option = document.createElement('option');
            option.value = d.id;
            option.innerText = (idx === 0) ? `Última actualización (${data.formattedDate})` : `${data.formattedDate} (${data.records.length} items)`;
            historySelect.appendChild(option);
        });
    } catch (err) {
        console.error("Error al obtener historial:", err);
    }
}

// 3. Manejar cambio en el selector de historial
window.onHistoryChange = function(selectedId) {
    const selected = historicalSnapshots.find(item => item.id === selectedId);
    if (!selected) return;

    const isLatest = historicalSnapshots[0] && historicalSnapshots[0].id === selectedId;
    renderDataset(selected.records, selected.formattedDate, !isLatest);
};

// 4. Mapeo de formato uniforme
function formatRawDocs(docs) {
    return docs.map(row => ({
        serial: row['Serial'] || row['Serial Number'] || row.id || 'N/A',
        status: String(row['Status'] || row['Current Status'] || row['Fail Reason'] || 'SIN ESTATUS').trim().toUpperCase(),
        slotUser: String(row['Slot User'] || row['Current Slot'] || row['To'] || 'Desconocido').trim(),
        model: String(row['Model'] || 'N/A').trim(),
        phase: String(row['Phase'] || 'N/A').trim(),
        receivedFull: `${row['Date Received'] || row['Date'] || ''} ${row['Time Received'] || row['Time'] || ''}`.trim() || 'N/A'
    }));
}

// 5. Renderizar datos en pantalla ajustando leyendas de hora de carga
function renderDataset(data, timestampText, isHistorical) {
    activeData = data;
    currentlyDisplayedData = data;
    currentTimestampStr = timestampText;

    document.getElementById('lastUpdatedText').innerText = timestampText;
    document.getElementById('activeRecordBanner').innerText = isHistorical 
        ? `Mostrando corte histórico del: ${timestampText}` 
        : `Datos actualizados por última vez el ${timestampText}`;

    const warningBox = document.getElementById('historicalWarning');
    if (isHistorical) {
        warningBox.classList.remove('hidden');
        document.getElementById('historicalWarningText').innerText = `Viendo estado de los datos al corte de fecha/hora: ${timestampText}`;
    } else {
        warningBox.classList.add('hidden');
    }

    processAndRender(activeData);
}

// 6. Procesar métricas
function processAndRender(data) {
    let countRun = 0;
    let countPass = 0;
    let countFail = 0;

    const statusCounts = {};
    const locationCounts = {};

    data.forEach(row => {
        const st = row.status;
        
        if (st.includes('RUN') || st.includes('TEST') || st.includes('CORRIENDO')) {
            countRun++;
        } else if (st.includes('PASS') || st.includes('ÉXITO') || st.includes('EXITO')) {
            countPass++;
        } else {
            countFail++;
        }

        statusCounts[st] = (statusCounts[st] || 0) + 1;

        const loc = parseSlot(row.slotUser);
        locationCounts[loc] = (locationCounts[loc] || 0) + 1;
    });

    document.getElementById('countRunning').innerText = countRun;
    document.getElementById('countPassed').innerText = countPass;
    document.getElementById('countFailed').innerText = countFail;

    renderTable(data);
    renderChart(statusCounts);
    renderLocations(locationCounts);
}

function parseSlot(slotStr) {
    if (!slotStr || slotStr === 'Desconocido') return 'Desconocido';
    let str = String(slotStr);
    let modulo = 'Otro';
    if (str.includes('M6') || str.startsWith('6')) modulo = 'Módulo 6';
    if (str.includes('M7') || str.startsWith('7')) modulo = 'Módulo 7';
    return `${modulo} (${str})`;
}

// 7. Filtro por clic en las tarjetas
window.filterByStatusCard = function(category) {
    const filtered = activeData.filter(row => {
        const st = row.status;
        if (category === 'RUNNING') return st.includes('RUN') || st.includes('TEST') || st.includes('CORRIENDO');
        if (category === 'PASS') return st.includes('PASS') || st.includes('ÉXITO') || st.includes('EXITO');
        if (category === 'FAIL') return !st.includes('RUN') && !st.includes('TEST') && !st.includes('CORRIENDO') && !st.includes('PASS') && !st.includes('ÉXITO') && !st.includes('EXITO');
        return true;
    });

    currentlyDisplayedData = filtered;
    document.getElementById('clearFilterBtn').classList.remove('hidden');
    document.getElementById('exportFilteredBtn').classList.remove('hidden');
    document.getElementById('tableFilterLabel').innerText = `Filtrado por tipo: ${category}`;
    renderTable(filtered);
};

window.clearStatusFilter = function() {
    currentlyDisplayedData = activeData;
    document.getElementById('clearFilterBtn').classList.add('hidden');
    document.getElementById('exportFilteredBtn').classList.add('hidden');
    document.getElementById('tableFilterLabel').innerText = `Mostrando todas las series del corte actual`;
    renderTable(activeData);
};

function renderTable(dataList) {
    const tableBody = document.getElementById('tableBody');
    tableBody.innerHTML = '';
    document.getElementById('tableCount').innerText = `${dataList.length} filas`;

    dataList.forEach(row => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50 transition';

        const st = row.status;
        let badgeStyle = 'bg-red-100 text-red-800';
        if (st.includes('RUN') || st.includes('TEST') || st.includes('CORRIENDO')) badgeStyle = 'bg-blue-100 text-blue-800';
        if (st.includes('PASS') || st.includes('ÉXITO') || st.includes('EXITO')) badgeStyle = 'bg-emerald-100 text-emerald-800';

        tr.innerHTML = `
            <td class="p-3 font-mono font-bold text-slate-800">${row.serial}</td>
            <td class="p-3"><span class="px-2.5 py-1 rounded-full text-xs font-semibold ${badgeStyle}">${row.status}</span></td>
            <td class="p-3 text-slate-600">${parseSlot(row.slotUser)}</td>
            <td class="p-3 text-slate-500">${row.model} / ${row.phase}</td>
            <td class="p-3 text-slate-500">${row.receivedFull}</td>
        `;
        tableBody.appendChild(tr);
    });
}

function renderChart(statusCounts) {
    const ctx = document.getElementById('statusChart').getContext('2d');
    if (chartInstance) chartInstance.destroy();

    chartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: Object.keys(statusCounts),
            datasets: [{
                data: Object.values(statusCounts),
                backgroundColor: ['#3B82F6', '#10B981', '#EF4444', '#F59E0B', '#8B5CF6']
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom' } }
        }
    });
}

function renderLocations(locationCounts) {
    const container = document.getElementById('locationSummary');
    container.innerHTML = '';
    
    Object.entries(locationCounts).forEach(([loc, count]) => {
        const card = document.createElement('div');
        card.className = 'p-3 bg-slate-50 border border-slate-200 rounded-lg text-center';
        card.innerHTML = `
            <div class="text-xs text-slate-500 font-medium truncate" title="${loc}">${loc}</div>
            <div class="text-lg font-bold text-slate-800 mt-1">${count}</div>
        `;
        container.appendChild(card);
    });
}

// 8. Exportar datos a Excel
window.exportToExcel = function(onlyFiltered = false) {
    const exportData = onlyFiltered ? currentlyDisplayedData : activeData;

    if (!exportData || exportData.length === 0) {
        alert("No hay registros para exportar.");
        return;
    }

    const formattedForExcel = exportData.map(item => ({
        "Serial Number": item.serial,
        "Status": item.status,
        "Slot User": item.slotUser,
        "Model": item.model,
        "Phase": item.phase,
        "Fecha y Hora de Carga": item.receivedFull
    }));

    const worksheet = XLSX.utils.json_to_sheet(formattedForExcel);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Reporte 102020");

    const dateClean = (currentTimestampStr || "corte").replace(/[\/\\:*?"<>| ]/g, "_");
    const suffix = onlyFiltered ? "filtrado" : "completo";
    const fileName = `Reporte_102020_${suffix}_${dateClean}.xlsx`;

    XLSX.writeFile(workbook, fileName);
};

// 9. Registro de Nuevo Archivo
function setupFileUploader() {
    document.getElementById('fileUploader').addEventListener('change', function(e) {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async function(evt) {
            const data = new Uint8Array(evt.target.result);
            const workbook = XLSX.read(data, {type: 'array'});
            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const json = XLSX.utils.sheet_to_json(firstSheet, {raw: false});

            const parsedRecords = formatRawDocs(json);
            const now = new Date();
            const formattedDate = `${now.toLocaleDateString()} ${now.toLocaleTimeString()}`;

            // Guardar snapshot con el timestamp de la carga del archivo
            try {
                await addDoc(collection(db, "historial_cargas"), {
                    timestamp: now.getTime(),
                    formattedDate: formattedDate,
                    records: parsedRecords
                });

                // Actualizar vista
                renderDataset(parsedRecords, formattedDate, false);
                await fetchHistoryList();
                alert(`Archivo procesado. Nuevo corte registrado a las ${formattedDate}.`);
            } catch (err) {
                console.error("Error al guardar snapshot:", err);
                alert("Error guardando el corte en Firestore.");
            }
        };
        reader.readAsArrayBuffer(file);
    });
}