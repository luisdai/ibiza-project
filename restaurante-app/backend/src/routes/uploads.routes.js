// ============================================================
//  routes/uploads.routes.js — fotos de productos (solo admin)
//  Se monta ANTES del parser JSON general (ver app.js) porque las
//  imágenes en base64 superan el límite de 100 kB del resto de la API.
// ============================================================
const { Router } = require('express');
const express = require('express');
const uploadsController = require('../controllers/uploadsController');
const { authJWT, requireRol } = require('../middlewares/authJWT');
const { asyncHandler } = require('../middlewares/asyncHandler');

const router = Router();

// Hasta 8 MB en base64 (~6 MB de imagen real)
router.use(express.json({ limit: '8mb' }));
router.use(authJWT);
router.use(requireRol('admin'));

router.get('/imagenes', uploadsController.listarImagenes);
// Dos rutas equivalentes para subir una foto: `/uploads/imagen` (la que
// usa la app) y `/uploads` a secas. Los dos controladores son `async`:
// sin `asyncHandler` una foto rechazada (muy grande, formato raro, sin
// internet al publicar) dejaría la tablet esperando para siempre en vez de
// mostrar el motivo.
router.post('/', asyncHandler(uploadsController.subirImagen));
router.post('/imagen', asyncHandler(uploadsController.subirImagen));
// Sube al menú del cliente las fotos que sólo estaban en el servidor local.
router.post('/publicar', asyncHandler(uploadsController.publicarPendientes));

module.exports = router;
