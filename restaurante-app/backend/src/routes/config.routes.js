const { Router } = require('express');
const configController = require('../controllers/configController');
const { authJWT, requireRol } = require('../middlewares/authJWT');
const { asyncHandler } = require('../middlewares/asyncHandler');

const router = Router();

// Público: la tablet lo consulta para armar el enlace de los QR del menú
// (y el menú del cliente podría usarlo para saber dónde está su API).
router.get('/menu', configController.menu);

// Cambiar la URL pública del menú es una decisión de operación: sólo admin.
router.put('/menu', authJWT, requireRol('admin'), configController.guardarMenu);
router.get('/estado', authJWT, requireRol('admin'), configController.estado);

// Menú del cliente en Cloud Firestore: ver estado, publicar todo el
// catálogo y comprobar que las reglas de Firestore dejan escribir.
// (El backend ya publica cada cambio; esto es para la primera vez y para
// recuperarse de un periodo sin internet.)
router.get('/firestore', authJWT, requireRol('admin'), configController.firestoreEstado);
// Los tres son `async` (hablan con Google): con `asyncHandler` un fallo
// responde con el motivo en vez de dejar el botón de la tablet girando
// para siempre.
router.post('/firestore/publicar', authJWT, requireRol('admin'), asyncHandler(configController.publicarFirestore));
router.post('/firestore/probar', authJWT, requireRol('admin'), asyncHandler(configController.probarFirestore));
// Consigue (o crea) la cuenta de escritura del menú público y la guarda en
// el .env del servidor. Es lo que arregla «Missing or insufficient
// permissions» sin tocar el .exe ni la consola de Firebase.
router.post('/firestore/conectar', authJWT, requireRol('admin'), asyncHandler(configController.conectarFirestore));

module.exports = router;
