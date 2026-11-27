#!/usr/bin/env node
// ============================================================
//  scripts/cambiar-pin.js — cambiar el PIN de un usuario
//
//  Uso:
//    node scripts/cambiar-pin.js listar
//    node scripts/cambiar-pin.js admin 7391
//    node scripts/cambiar-pin.js "Mesero Principal" 5182
//
//  El selector es el rol (`admin` / `mesero`) o el nombre exacto del
//  usuario. Solo se aceptan PIN de 4 dígitos, igual que el login.
// ============================================================
const bcrypt = require('bcryptjs');
const db = require('../src/config/db');
const userModel = require('../src/models/userModel');

const USO = `
Uso: node scripts/cambiar-pin.js <listar | rol | nombre> [pin]

  listar                     muestra los usuarios y su rol
  admin 7391                 cambia el PIN del administrador
  "Mesero Principal" 5182    cambia el PIN de ese mesero

El PIN debe tener 4 dígitos.
`.trim();

function listarUsuarios() {
    const filas = db.prepare('SELECT id, nombre, rol, activo FROM usuarios ORDER BY id').all();
    console.log('\nUsuarios:');
    for (const u of filas) {
        console.log(`  #${u.id}  ${u.nombre}  ·  ${u.rol}${u.activo ? '' : ' (inactivo)'}`);
    }
    console.log('');
}

function buscarUsuarios(selector) {
    const porRol = db.prepare('SELECT * FROM usuarios WHERE rol = ? ORDER BY id').all(selector);
    if (porRol.length) return porRol;
    const uno = userModel.findByNombre(selector);
    return uno ? [uno] : [];
}

function main() {
    const [, , selector, pin] = process.argv;

    if (!selector || selector === 'listar' || selector === '--help' || selector === '-h') {
        listarUsuarios();
        if (!selector) {
            console.log(USO);
            process.exitCode = 1;
        }
        return;
    }

    if (!/^\d{4}$/.test(String(pin ?? ''))) {
        console.error(`\n✖ El PIN debe tener 4 dígitos (recibido: "${pin ?? ''}")\n`);
        process.exitCode = 1;
        return;
    }

    const usuarios = buscarUsuarios(selector);
    if (!usuarios.length) {
        console.error(`\n✖ No hay ningún usuario con rol o nombre "${selector}"\n`);
        listarUsuarios();
        process.exitCode = 1;
        return;
    }

    const hash = bcrypt.hashSync(String(pin), 10);
    for (const u of usuarios) userModel.actualizarPin(u.id, hash);

    console.log(`\n✔ PIN actualizado (${usuarios.length} usuario${usuarios.length === 1 ? '' : 's'}):`);
    for (const u of usuarios) console.log(`   #${u.id} ${u.nombre} · ${u.rol}`);
    console.log('');
}

main();
