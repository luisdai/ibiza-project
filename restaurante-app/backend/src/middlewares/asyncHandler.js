// ============================================================
//  middlewares/asyncHandler.js — errores de controladores `async`
//
//  Express 4 NO espera la promesa que devuelve un controlador `async`: si
//  ese controlador lanza (o rechaza), el error nunca llega al manejador de
//  errores y la petición se queda COLGADA. En la tablet eso se ve como un
//  botón que gira para siempre (y en el navegador del cliente, como una
//  petición que nunca responde), sin ningún mensaje que explique el motivo.
//
//  Envolver el controlador resuelve el caso:
//
//      router.post('/x', authJWT, asyncHandler(controlador.x));
//
//  El fallo sigue el camino normal (ApiError → 400/404/502 con su mensaje,
//  error inesperado → 500) a través de `middlewares/errorHandler.js`.
// ============================================================
function asyncHandler(fn) {
    return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { asyncHandler };
