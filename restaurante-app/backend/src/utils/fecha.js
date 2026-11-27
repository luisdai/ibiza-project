// ============================================================
//  utils/fecha.js — fecha y hora en hora LOCAL del servidor
//  Toda la app guarda marcas con SQLite datetime('now','localtime')
//  y los reportes se piden "por día". Si se usa UTC (toISOString o
//  date('now')), después de las ~20:00 locales las ventas del día
//  quedan fechadas "mañana" y el reporte del día sale vacío.
// ============================================================

const dosDigitos = (n) => String(n).padStart(2, '0');

// 'YYYY-MM-DD' en hora local
function fechaLocal(fecha = new Date()) {
    return `${fecha.getFullYear()}-${dosDigitos(fecha.getMonth() + 1)}-${dosDigitos(fecha.getDate())}`;
}

// 'YYYY-MM-DD HH:MM:SS' en hora local (mismo formato que SQLite)
function fechaHoraLocal(fecha = new Date()) {
    return `${fechaLocal(fecha)} ${dosDigitos(fecha.getHours())}:` +
           `${dosDigitos(fecha.getMinutes())}:${dosDigitos(fecha.getSeconds())}`;
}

module.exports = { fechaLocal, fechaHoraLocal };
